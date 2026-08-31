#!/usr/bin/env node
/**
 * WebSocket / HTTP ↔ UDP datagram relay for the Doom2D Forever web client.
 *
 * One session = one UDP socket. The native D2DF server sees real ENet datagrams
 * sourced from this process. Browsers cannot send UDP, so the WASM ENet stack
 * talks to this mediator instead.
 *
 * Protocol (binary, both HTTP body and WS frames after the optional hello):
 *   SEND  [0xDF][0x01][0x01][host u32 BE][port u16 BE][payload]
 *   RECV  [0xDF][0x01][0x03][host u32 BE][port u16 BE][payload]
 *   CLOSE [0xDF][0x01][0x02]
 *
 * HTTP:
 *   POST /net/open              → {"id":N}
 *   POST /net/send/:id          body = SEND frame (or host+port+payload without magic)
 *   GET  /net/recv/:id?wait=ms  → concatenated RECV frames
 *   POST /net/close/:id
 *   GET  /net/resolve?host=     → {"ip":"a.b.c.d","bytes":[a,b,c,d]}
 *   WS   /net/udp               first text {"v":1} then binary frames
 *
 * Standalone: `node tools/udp-relay.mjs` (PORT=8088 by default).
 * Dev: Vite plugin in scripts/udp-relay-plugin.mjs mounts this on :8080.
 */
import dgram from "node:dgram";
import dns from "node:dns/promises";
import http from "node:http";
import { Buffer } from "node:buffer";

export const MAGIC = 0xdf;
export const VER = 0x01;
export const OP_SEND = 0x01;
export const OP_CLOSE = 0x02;
export const OP_RECV = 0x03;

const MAX_SESSIONS = 64;
const MAX_QUEUE = 256;
const MAX_PAYLOAD = 65535;
const DEFAULT_PORT = Number(process.env.UDP_RELAY_PORT || 8088);

/**
 * @typedef {{
 *   id: number,
 *   sock: import("node:dgram").Socket,
 *   queue: { host: number, port: number, data: Buffer }[],
 *   waiters: ((ok: boolean) => void)[],
 *   lastUse: number,
 *   httpPolls: number,
 * }} Session
 */

export function createRelay() {
  /** @type {Map<number, Session>} */
  const sessions = new Map();
  let nextId = 1;

  function cors(res) {
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
    res.setHeader("access-control-allow-headers", "content-type");
    res.setHeader("cache-control", "no-store");
  }

  function parseIPv4(host) {
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host.trim());
    if (!m) return null;
    const bytes = m.slice(1).map((x) => Number(x));
    if (bytes.some((b) => b > 255)) return null;
    return { ip: bytes.join("."), bytes };
  }

  async function resolveHost(host) {
    const dotted = parseIPv4(host);
    if (dotted) return dotted;
    const list = await dns.lookup(host, { family: 4, all: true });
    if (!list.length) throw new Error("nxdomain");
    return parseIPv4(list[0].address);
  }

  function hostToDotted(hostU32) {
    return [
      (hostU32 >>> 24) & 0xff,
      (hostU32 >>> 16) & 0xff,
      (hostU32 >>> 8) & 0xff,
      hostU32 & 0xff,
    ].join(".");
  }

  function enqueue(sess, host, port, data) {
    const ws = sess.ws;
    if (ws && ws.readyState === 1 && sess.httpPolls === 0) {
      try {
        ws.send(encodeRecv(host, port, data), { binary: true });
        return;
      } catch {
        sess.ws = null;
      }
    }
    if (sess.queue.length >= MAX_QUEUE) sess.queue.shift();
    sess.queue.push({ host, port, data });
    const w = sess.waiters.shift();
    if (w) w(true);
  }

  function createSession() {
    if (sessions.size >= MAX_SESSIONS) return null;
    const id = nextId++;
    const sock = dgram.createSocket("udp4");
    /** @type {Session} */
    const sess = { id, sock, queue: [], waiters: [], lastUse: Date.now(), httpPolls: 0, ws: null };
    sock.on("message", (msg, rinfo) => {
      const parts = rinfo.address.split(".").map((x) => Number(x));
      const host =
        ((parts[0] & 0xff) << 24) |
        ((parts[1] & 0xff) << 16) |
        ((parts[2] & 0xff) << 8) |
        (parts[3] & 0xff);
      enqueue(sess, host >>> 0, rinfo.port, Buffer.from(msg));
    });
    sock.on("error", (err) => {
      console.warn("[udp-relay] session", id, err.message);
    });
    sock.bind(0);
    sessions.set(id, sess);
    return sess;
  }

  function closeSession(id) {
    const sess = sessions.get(id);
    if (!sess) return;
    sessions.delete(id);
    for (const w of sess.waiters) w(false);
    sess.waiters.length = 0;
    try {
      sess.sock.close();
    } catch {
      /* ignore */
    }
  }

  /**
   * @param {Session} sess
   * @param {number} host
   * @param {number} port
   * @param {Buffer} payload
   */
  function sendTo(sess, host, port, payload) {
    if (payload.length > MAX_PAYLOAD) return false;
    sess.lastUse = Date.now();
    const ip = hostToDotted(host);
    sess.sock.send(payload, port, ip, (err) => {
      if (err) console.warn("[udp-relay] send", ip, port, err.message);
    });
    return true;
  }

  function decodeFrame(buf) {
    if (buf.length < 3) return null;
    if (buf[0] === MAGIC && buf[1] === VER) {
      const op = buf[2];
      if (op === OP_CLOSE) return { op };
      if ((op === OP_SEND || op === OP_RECV) && buf.length >= 11) {
        const host = buf.readUInt32BE(3);
        const port = buf.readUInt16BE(7);
        const len = buf.readUInt16BE(9);
        if (11 + len > buf.length) return null;
        return { op, host, port, payload: buf.subarray(11, 11 + len), bytes: 11 + len };
      }
      return { op };
    }
    if (buf.length >= 6) {
      const host = buf.readUInt32BE(0);
      const port = buf.readUInt16BE(4);
      return { op: OP_SEND, host, port, payload: buf.subarray(6), bytes: buf.length };
    }
    return null;
  }

  function encodeRecv(host, port, payload) {
    const out = Buffer.alloc(11 + payload.length);
    out[0] = MAGIC;
    out[1] = VER;
    out[2] = OP_RECV;
    out.writeUInt32BE(host >>> 0, 3);
    out.writeUInt16BE(port & 0xffff, 7);
    out.writeUInt16BE(payload.length & 0xffff, 9);
    payload.copy(out, 11);
    return out;
  }

  /**
   * @param {Session} sess
   * @param {number} waitMs
   */
  function waitRecv(sess, waitMs) {
    if (sess.queue.length) return Promise.resolve(true);
    if (waitMs <= 0) return Promise.resolve(false);
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        const i = sess.waiters.indexOf(fn);
        if (i >= 0) sess.waiters.splice(i, 1);
        resolve(false);
      }, waitMs);
      const fn = () => {
        clearTimeout(t);
        resolve(true);
      };
      sess.waiters.push(fn);
    });
  }

  function drainQueue(sess, max = 32) {
    const chunks = [];
    let n = 0;
    while (sess.queue.length && n < max) {
      const p = sess.queue.shift();
      chunks.push(encodeRecv(p.host, p.port, p.data));
      n++;
    }
    return Buffer.concat(chunks);
  }

  async function handleHttp(req, res) {
    cors(res);
    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return true;
    }
    const url = new URL(req.url || "/", "http://relay.local");
    const path = url.pathname;

    if (req.method === "GET" && path === "/net/health") {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ ok: true, sessions: sessions.size }));
      return true;
    }

    if (req.method === "GET" && path === "/net/resolve") {
      const host = url.searchParams.get("host") || "";
      try {
        const r = await resolveHost(host);
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ ip: r.ip, bytes: r.bytes }));
      } catch (e) {
        res.statusCode = 404;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ error: String(e && e.message ? e.message : e) }));
      }
      return true;
    }

    if (req.method === "POST" && path === "/net/open") {
      const sess = createSession();
      if (!sess) {
        res.statusCode = 503;
        res.end(JSON.stringify({ error: "too many sessions" }));
        return true;
      }
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ id: sess.id }));
      return true;
    }

    const sendM = /^\/net\/send\/(\d+)$/.exec(path);
    if (req.method === "POST" && sendM) {
      const sess = sessions.get(Number(sendM[1]));
      if (!sess) {
        res.statusCode = 404;
        res.end("no session");
        return true;
      }
      const body = await readBody(req);
      const frame = decodeFrame(body);
      if (!frame || frame.op !== OP_SEND) {
        res.statusCode = 400;
        res.end("bad frame");
        return true;
      }
      sendTo(sess, frame.host, frame.port, Buffer.from(frame.payload));
      res.statusCode = 204;
      res.end();
      return true;
    }

    const recvM = /^\/net\/recv\/(\d+)$/.exec(path);
    if (req.method === "GET" && recvM) {
      const sess = sessions.get(Number(recvM[1]));
      if (!sess) {
        res.statusCode = 404;
        res.end("no session");
        return true;
      }
      const wait = Math.max(0, Math.min(1000, Number(url.searchParams.get("wait") || 0)));
      sess.httpPolls++;
      try {
        await waitRecv(sess, wait);
        const buf = drainQueue(sess);
        res.setHeader("content-type", "application/octet-stream");
        res.end(buf);
      } finally {
        sess.httpPolls--;
      }
      return true;
    }

    const closeM = /^\/net\/close\/(\d+)$/.exec(path);
    if ((req.method === "POST" || req.method === "DELETE") && closeM) {
      closeSession(Number(closeM[1]));
      res.statusCode = 204;
      res.end();
      return true;
    }

    return false;
  }

  /**
   * Attach a browser WebSocket to an existing HTTP session (`?id=` or hello
   * `{v:1,id}`). Never create a second UDP socket — that split CONNECT/GET
   * across source ports and the master never answered the list query.
   *
   * WS close detaches only; HTTP owns session lifetime.
   *
   * @param {import("ws").WebSocket} ws
   * @param {string} [reqUrl]
   */
  function onWs(ws, reqUrl) {
    let sess = null;
    try {
      const u = new URL(reqUrl || "/net/udp", "http://relay.local");
      const id = Number(u.searchParams.get("id") || 0);
      if (id) sess = sessions.get(id) || null;
    } catch {
      /* ignore */
    }
    if (sess) sess.ws = ws;

    function attach(id) {
      const found = sessions.get(Number(id));
      if (!found) return null;
      found.ws = ws;
      return found;
    }

    ws.on("message", (data, isBinary) => {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
      if (!isBinary) {
        try {
          const hello = JSON.parse(buf.toString("utf8"));
          if (hello && hello.id) sess = attach(hello.id) || sess;
        } catch {
          /* ignore */
        }
        return;
      }
      if (!sess) return;
      const frame = decodeFrame(buf);
      if (!frame) return;
      if (frame.op === OP_CLOSE) {
        closeSession(sess.id);
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        return;
      }
      if (frame.op === OP_SEND) sendTo(sess, frame.host, frame.port, Buffer.from(frame.payload));
    });
    ws.on("close", () => {
      if (sess && sess.ws === ws) sess.ws = null;
    });
    ws.on("error", () => {
      if (sess && sess.ws === ws) sess.ws = null;
    });
  }

  // idle reap
  const reap = setInterval(() => {
    const now = Date.now();
    for (const [id, s] of sessions) {
      if (now - s.lastUse > 10 * 60 * 1000) closeSession(id);
    }
  }, 30_000);
  if (typeof reap.unref === "function") reap.unref();

  return {
    handleHttp,
    onWs,
    createSession,
    closeSession,
    sessions,
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

export function attachHttpServer(server, relay = createRelay()) {
  server.on("request", async (req, res) => {
    try {
      const url = req.url || "";
      if (!url.startsWith("/net")) return;
      const handled = await relay.handleHttp(req, res);
      if (!handled && !res.headersSent) {
        res.statusCode = 404;
        res.end("not found");
      }
    } catch (err) {
      console.error("[udp-relay]", err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.end("relay error");
      }
    }
  });
  return relay;
}

async function main() {
  const { WebSocketServer } = await import("ws");
  const relay = createRelay();
  const server = http.createServer(async (req, res) => {
    try {
      const handled = await relay.handleHttp(req, res);
      if (!handled && !res.headersSent) {
        res.statusCode = 404;
        res.end("not found");
      }
    } catch (err) {
      console.error(err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.end("error");
      }
    }
  });
  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    const path = (req.url || "").split("?")[0];
    if (path !== "/net/udp") {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => relay.onWs(ws));
  });
  const port = DEFAULT_PORT;
  const host = process.env.UDP_RELAY_HOST || "0.0.0.0";
  server.listen(port, host, () => {
    console.log(`[udp-relay] http://${host}:${port}/net  ws://${host}:${port}/net/udp`);
  });
}

const isDirect = import.meta.url === `file://${process.argv[1]}`;
if (isDirect) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
