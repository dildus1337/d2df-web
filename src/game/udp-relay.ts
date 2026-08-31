/** Browser side of the HTTP ↔ UDP datagram relay.
 *
 * Blocking Pascal loops (connect / map download) hold the JS thread, so
 * WebSocket onmessage cannot run. Those paths pass timeout>0 into recv()
 * and use synchronous HTTP long-poll.
 *
 * The live game loop returns to rAF every frame: recv(0) only drains the
 * WebSocket queue and never does sync XHR (which froze startup/preview).
 *
 * host_create must NOT open a session. g_Net_Slist_Pulse creates and
 * destroys an ENet host every tick when the master list is empty; a sync
 * POST /net/open there freezes Play through the preview proxy.
 *
 * After join, the engine sends player pos every tick. Sync POST /net/send
 * on that path freezes the in-game frame through the preview proxy.
 * WS now attaches to the same UDP session (`?id=`), so in-game send is WS.
 * HTTP send remains the fallback until the socket is OPEN (first CONNECT).
 */

const MAGIC = 0xdf;
const VER = 0x01;
const OP_SEND = 0x01;
const OP_CLOSE = 0x02;
const OP_RECV = 0x03;

/** Official D2DF masters — skip DNS if the relay resolve is blocked. */
const WELL_KNOWN: Record<string, number> = {
  "dfms.doom2d.org": ((46 << 24) | (30 << 16) | (41 << 8) | 71) >>> 0,
  "dfms2.doom2d.org": ((45 << 24) | (151 << 16) | (30 << 8) | 91) >>> 0,
};

export type Datagram = { host: number; port: number; data: Uint8Array };

function relayOrigin(): string {
  const env = (import.meta as { env?: Record<string, string> }).env;
  const configured = env?.VITE_UDP_RELAY;
  if (configured) return configured.replace(/\/$/, "");
  if (typeof window === "undefined") return "";
  return window.location.origin;
}

function wsUrl(sessionId = 0): string {
  const origin = relayOrigin();
  let base: string;
  if (origin.startsWith("https:")) base = origin.replace(/^https:/, "wss:") + "/net/udp";
  else if (origin.startsWith("http:")) base = origin.replace(/^http:/, "ws:") + "/net/udp";
  else if (typeof window !== "undefined" && window.location.protocol === "https:") {
    base = `wss://${window.location.host}/net/udp`;
  } else {
    base = `ws://${typeof window !== "undefined" ? window.location.host : "localhost:8080"}/net/udp`;
  }
  return sessionId ? `${base}?id=${sessionId}` : base;
}

function encodeSend(host: number, port: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(11 + payload.length);
  out[0] = MAGIC;
  out[1] = VER;
  out[2] = OP_SEND;
  const v = new DataView(out.buffer);
  v.setUint32(3, host >>> 0);
  v.setUint16(7, port & 0xffff);
  v.setUint16(9, payload.length & 0xffff);
  out.set(payload, 11);
  return out;
}

function decodeFrames(buf: Uint8Array): Datagram[] {
  const out: Datagram[] = [];
  let i = 0;
  while (i + 11 <= buf.length) {
    if (buf[i] !== MAGIC || buf[i + 1] !== VER || buf[i + 2] !== OP_RECV) break;
    const v = new DataView(buf.buffer, buf.byteOffset + i, buf.length - i);
    const host = v.getUint32(3);
    const port = v.getUint16(7);
    const len = v.getUint16(9);
    if (i + 11 + len > buf.length) break;
    out.push({ host, port, data: buf.slice(i + 11, i + 11 + len) });
    i += 11 + len;
  }
  return out;
}

/** Sync XHR body as bytes. responseType=arraybuffer is illegal on sync XHR. */
function xhrBytes(xhr: XMLHttpRequest): Uint8Array {
  const t = xhr.responseText || "";
  const out = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) out[i] = t.charCodeAt(i) & 0xff;
  return out;
}

function syncXHR(method: string, url: string, body?: Uint8Array | null, _timeoutMs = 0): Uint8Array {
  const xhr = new XMLHttpRequest();
  xhr.open(method, url, false);
  xhr.overrideMimeType("text/plain; charset=x-user-defined");
  // Do NOT set xhr.timeout: sync XHR in a document throws InvalidAccessError
  // and recv(wait>0) returned empty — master list always failed.
  if (body && body.length) {
    xhr.setRequestHeader("content-type", "application/octet-stream");
    const copy = body.slice();
    xhr.send(copy.buffer);
  } else {
    xhr.send(null);
  }
  if (xhr.status === 204) return new Uint8Array(0);
  if (xhr.status < 200 || xhr.status >= 300) {
    throw new Error(`relay ${method} ${url} → ${xhr.status}`);
  }
  return xhrBytes(xhr);
}

function syncJSON(method: string, url: string): unknown {
  const xhr = new XMLHttpRequest();
  xhr.open(method, url, false);
  xhr.send(null);
  if (xhr.status < 200 || xhr.status >= 300) {
    throw new Error(`relay ${method} ${url} → ${xhr.status}`);
  }
  return JSON.parse(xhr.responseText || "{}");
}

export class RelayDatagramSocket {
  id = 0;
  private ws: WebSocket | null = null;
  private incoming: Datagram[] = [];
  private origin: string;
  allowWsSend = false;
  stats = {
    sent: 0,
    recv: 0,
    poll: 0,
    ws: false,
    open: false,
    lastError: "",
    wsSent: 0,
    httpSent: 0,
  };

  constructor() {
    this.origin = relayOrigin();
  }

  /** Open a relay session. Call only from send / blocking recv — never from host_create. */
  open(): boolean {
    if (this.id) return true;
    try {
      const r = syncJSON("POST", `${this.origin}/net/open`) as { id?: number };
      if (!r?.id) return false;
      this.id = r.id | 0;
      this.stats.open = true;
      return true;
    } catch (err) {
      this.stats.lastError = String(err);
      console.warn("[udp-relay] open failed", err);
      return false;
    }
  }

  private attachWs() {
    try {
      const ws = new WebSocket(wsUrl(this.id));
      ws.binaryType = "arraybuffer";
      ws.onopen = () => {
        this.stats.ws = true;
        try {
          ws.send(JSON.stringify({ v: 1, id: this.id }));
        } catch {
          /* ignore */
        }
      };
      ws.onmessage = (ev) => {
        try {
          let bytes: Uint8Array;
          if (ev.data instanceof ArrayBuffer) bytes = new Uint8Array(ev.data);
          else if (ev.data instanceof Blob) return;
          else return;
          for (const f of decodeFrames(bytes)) this.incoming.push(f);
        } catch {
          /* ignore */
        }
      };
      ws.onclose = () => {
        this.stats.ws = false;
        this.ws = null;
      };
      ws.onerror = () => {
        this.stats.ws = false;
      };
      this.ws = ws;
    } catch (err) {
      console.warn("[udp-relay] ws failed, HTTP only", err);
    }
  }

  enableWs() {
    if (!this.ws && this.id) this.attachWs();
  }

  close() {
    const ws = this.ws;
    this.ws = null;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        const out = new Uint8Array(3);
        out[0] = MAGIC;
        out[1] = VER;
        out[2] = OP_CLOSE;
        ws.send(out);
        ws.close();
      } catch {
        /* ignore */
      }
    }
    const id = this.id;
    this.id = 0;
    this.stats.open = false;
    this.incoming.length = 0;
    if (!id) return;
    // Teardown must not block rAF / Play. Pulse used to close every other tick.
    try {
      void fetch(`${this.origin}/net/close/${id}`, { method: "POST", keepalive: true }).catch(() => {});
    } catch {
      /* ignore */
    }
  }

  send(host: number, port: number, payload: Uint8Array): number {
    if (!this.id && !this.open()) return -1;
    if (this.allowWsSend) this.enableWs();
    const frame = encodeSend(host >>> 0, port & 0xffff, payload);
    const ws = this.ws;
    // WS.send is not flushed while sync XHR holds the JS thread (connect /
    // Wait_MapInfo / map download). Only the rAF game loop may use WS
    // (allowWsSend, set from host_service(0)). Blocking paths stay HTTP so
    // POST completes before the matching GET.
    if (this.allowWsSend && this.stats.ws && ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(frame);
        this.stats.sent++;
        this.stats.wsSent++;
        return payload.length;
      } catch (err) {
        this.stats.lastError = String(err);
      }
    }
    try {
      syncXHR("POST", `${this.origin}/net/send/${this.id}`, frame);
      this.stats.sent++;
      this.stats.httpSent++;
      return payload.length;
    } catch (err) {
      this.stats.lastError = String(err);
      console.warn("[udp-relay] send", err);
      return -1;
    }
  }

  recv(waitMs = 0): Datagram | null {
    if (this.incoming.length) {
      this.stats.recv++;
      return this.incoming.shift()!;
    }
    if (waitMs <= 0) return null;
    if (!this.id && !this.open()) return null;
    // Preview proxy RTT is often >300ms; a short wait returns empty before
    // the UDP reply is forwarded and Wait_MapInfo thinks the wad is missing.
    const wait =
      waitMs >= 200
        ? Math.max(1500, Math.min(2500, waitMs | 0))
        : Math.max(1, Math.min(1000, waitMs | 0));
    try {
      this.stats.poll++;
      const raw = syncXHR("GET", `${this.origin}/net/recv/${this.id}?wait=${wait}`, null, wait);
      for (const f of decodeFrames(raw)) this.incoming.push(f);
    } catch (err) {
      this.stats.lastError = String(err);
    }
    if (this.incoming.length) {
      this.stats.recv++;
      return this.incoming.shift()!;
    }
    return null;
  }

  resolve(hostname: string): number {
    const dotted = parseIPv4(hostname);
    if (dotted !== null) return dotted;
    const known = WELL_KNOWN[hostname.trim().toLowerCase()];
    if (known) return known >>> 0;
    try {
      const r = syncJSON("GET", `${this.origin}/net/resolve?host=${encodeURIComponent(hostname)}`) as {
        bytes?: number[];
      };
      if (r?.bytes && r.bytes.length === 4) {
        return (
          ((r.bytes[0] & 0xff) << 24) |
          ((r.bytes[1] & 0xff) << 16) |
          ((r.bytes[2] & 0xff) << 8) |
          (r.bytes[3] & 0xff)
        ) >>> 0;
      }
    } catch (err) {
      this.stats.lastError = String(err);
      console.warn("[udp-relay] resolve", hostname, err);
    }
    return 0;
  }
}

export function parseIPv4(host: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host.trim());
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  const c = Number(m[3]);
  const d = Number(m[4]);
  if ([a, b, c, d].some((x) => x > 255)) return null;
  return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
}

export function delayMs(_ms: number, _pump?: () => void) {
  /* no-op: busy-waiting here froze Play (ProcessLoading x hundreds). */
}
