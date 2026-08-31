/**
 * ENet 1.3 client (subset) + WASM trampoline imports.
 *
 * Speaks the same datagrams as libenet 1.3.17 so native D2DF servers
 * (NET_PROTOCOL_VER 188) accept the web client. UDP goes through RelayDatagramSocket.
 */
import { RelayDatagramSocket, delayMs, parseIPv4 } from "./udp-relay";

const CMD = {
  NONE: 0,
  ACK: 1,
  CONNECT: 2,
  VERIFY_CONNECT: 3,
  DISCONNECT: 4,
  PING: 5,
  SEND_RELIABLE: 6,
  SEND_UNRELIABLE: 7,
  SEND_FRAGMENT: 8,
  SEND_UNSEQUENCED: 9,
  BANDWIDTH_LIMIT: 10,
  THROTTLE_CONFIGURE: 11,
  SEND_UNRELIABLE_FRAGMENT: 12,
} as const;

const CMD_SIZE = [0, 8, 48, 44, 8, 4, 6, 8, 24, 8, 12, 16, 24];
const FLAG_ACK = 0x80;
const HDR_SENT_TIME = 0x8000;
const HDR_COMPRESSED = 0x4000;
const SESSION_MASK = 0x3000;
const SESSION_SHIFT = 12;
const PEER_ID_MASK = 0x0fff;
const MAX_PEER_ID = 0xfff;

const STATE = {
  DISCONNECTED: 0,
  CONNECTING: 1,
  ACK_CONNECT: 2,
  PENDING: 3,
  SUCCEEDED: 4,
  CONNECTED: 5,
  DISC_LATER: 6,
  DISCONNECTING: 7,
  ACK_DISCONNECT: 8,
  ZOMBIE: 9,
} as const;

const EV_NONE = 0;
const EV_CONNECT = 1;
const EV_DISCONNECT = 2;
const EV_RECEIVE = 3;

const DEFAULT_MTU = 1400;
const DEFAULT_WINDOW = 32768;
const PING_INTERVAL = 500;
const TIMEOUT_MIN = 5000;
const TIMEOUT_MAX = 30000;
const PACKET_RELIABLE = 1;
const PACKET_UNSEQUENCED = 2;
/** D2DF NET_CHANNELS = 12; channel 11 is map download. Never shrink below this. */
const MIN_GAME_CHANNELS = 12;

type OutCmd = {
  command: number;
  channel: number;
  reliableSeq: number;
  payload: Uint8Array;
  sentTime: number;
  sendAttempts: number;
  acked: boolean;
  userData?: Uint8Array;
  eventChannel?: number;
  flags?: number;
};

type InEvent =
  | { kind: typeof EV_CONNECT; peer: number; data: number }
  | { kind: typeof EV_DISCONNECT; peer: number; data: number }
  | { kind: typeof EV_RECEIVE; peer: number; channel: number; data: Uint8Array };

type Channel = {
  outReliable: number;
  outUnreliable: number;
  inReliable: number;
  incoming: Map<number, { payload: Uint8Array; channel: number }>;
};

type FragmentBuf = {
  total: number;
  count: number;
  received: number;
  chunks: (Uint8Array | null)[];
  channel: number;
};

type Peer = {
  index: number;
  state: number;
  addressHost: number;
  addressPort: number;
  outgoingPeerID: number;
  incomingPeerID: number;
  incomingSession: number;
  outgoingSession: number;
  connectID: number;
  channelCount: number;
  channels: Channel[];
  mtu: number;
  windowSize: number;
  outgoingReliable: number;
  nextTimeout: number;
  lastRecv: number;
  lastSend: number;
  lastPing: number;
  rtt: number;
  timeoutMin: number;
  timeoutMax: number;
  eventData: number;
  outgoing: OutCmd[];
  sentReliable: OutCmd[];
  fragments: Map<number, FragmentBuf>;
};

type Host = {
  ptr: number;
  peers: Peer[];
  sock: RelayDatagramSocket;
  events: InEvent[];
  lastPacket: Uint8Array | null;
  channelLimit: number;
  time: number;
};

function now(): number {
  return Date.now() & 0xffffffff;
}

function rand32(): number {
  return (Math.random() * 0xffffffff) >>> 0 || 1;
}

function makeChannels(n: number): Channel[] {
  const out: Channel[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ outReliable: 0, outUnreliable: 0, inReliable: 0, incoming: new Map() });
  }
  return out;
}

function ensureChannel(peer: Peer, chId: number): Channel | null {
  if (chId < 0 || chId > 255 || chId === 0xff) return null;
  while (peer.channels.length <= chId) {
    peer.channels.push({ outReliable: 0, outUnreliable: 0, inReliable: 0, incoming: new Map() });
  }
  if (peer.channelCount <= chId) peer.channelCount = chId + 1;
  return peer.channels[chId]!;
}

function advanceReliable(peer: Peer, chId: number, relSeq: number) {
  const ch = ensureChannel(peer, chId);
  if (!ch) return;
  const expected = (ch.inReliable + 1) & 0xffff;
  if (relSeq === expected) {
    ch.inReliable = relSeq;
  } else {
    // Fragments occupy consecutive seqs; DONE/next reliable after a burst
    // must see inReliable at the last fragment. Jumping is how map
    // download finds NTF_SERVER_DONE after 8 KB chunks.
    const ahead = (relSeq - ch.inReliable) & 0xffff;
    if (ahead > 0 && ahead < 4096) ch.inReliable = relSeq;
  }
}

function makePeer(index: number): Peer {
  return {
    index,
    state: STATE.DISCONNECTED,
    addressHost: 0,
    addressPort: 0,
    outgoingPeerID: MAX_PEER_ID,
    incomingPeerID: index,
    incomingSession: 0xff,
    outgoingSession: 0xff,
    connectID: 0,
    channelCount: 0,
    channels: [],
    mtu: DEFAULT_MTU,
    windowSize: DEFAULT_WINDOW,
    outgoingReliable: 0,
    nextTimeout: 0,
    lastRecv: 0,
    lastSend: 0,
    lastPing: 0,
    rtt: 500,
    timeoutMin: TIMEOUT_MIN,
    timeoutMax: TIMEOUT_MAX,
    eventData: 0,
    outgoing: [],
    sentReliable: [],
    fragments: new Map(),
  };
}

function cmdType(command: number): number {
  return command & 0x0f;
}

const MAX_PACKET = 4 * 1024 * 1024;
const MAX_FRAGS = 2048;

function safeBytes(view: DataView, start: number, len: number): Uint8Array | null {
  if (!Number.isFinite(len) || len < 0 || start < 0) return null;
  if (start + len > view.byteLength) return null;
  try {
    return new Uint8Array(view.buffer, view.byteOffset + start, len);
  } catch {
    return null;
  }
}

function writeCmdHeader(v: DataView, off: number, command: number, channel: number, seq: number): number {
  v.setUint8(off, command);
  v.setUint8(off + 1, channel);
  v.setUint16(off + 2, seq);
  return off + 4;
}

function queue(peer: Peer, cmd: OutCmd) {
  peer.outgoing.push(cmd);
}

export class ENetBridge {
  private mem!: () => WebAssembly.Memory;
  private hosts = new Map<number, Host>();
  private sockets = new Map<number, RelayDatagramSocket>();
  private nextSock = 1;
  private lastPacket: Uint8Array | null = null;
  stats = { hosts: 0, events: 0, datagrams: 0, lastSendCh: -1, lastSendOk: 1, channelCount: 0 };

  snapshot() {
    const socks: Record<string, string | number | boolean>[] = [];
    for (const h of this.hosts.values()) socks.push({ ...h.sock.stats });
    for (const s of this.sockets.values()) socks.push({ ...s.stats });
    let channelCount = 0;
    for (const h of this.hosts.values()) {
      for (const p of h.peers) {
        if (p.state === STATE.CONNECTED) channelCount = Math.max(channelCount, p.channelCount);
      }
    }
    return {
      hosts: this.hosts.size,
      events: this.stats.events,
      datagrams: this.stats.datagrams,
      socks,
      channelCount,
      lastSendCh: this.stats.lastSendCh,
      lastSendOk: this.stats.lastSendOk,
    };
  }

  constructor(mem: () => WebAssembly.Memory) {
    this.mem = mem;
  }

  attach(mem: () => WebAssembly.Memory) {
    this.mem = mem;
  }

  private heap(): Uint8Array {
    return new Uint8Array(this.mem().buffer);
  }

  private view(): DataView {
    return new DataView(this.mem().buffer);
  }

  private readCString(ptr: number): string {
    if (!ptr) return "";
    const h = this.heap();
    let i = ptr >>> 0;
    const parts: number[] = [];
    while (i < h.length && h[i] !== 0 && parts.length < 256) {
      parts.push(h[i]);
      i++;
    }
    return new TextDecoder("latin1").decode(Uint8Array.from(parts));
  }

  private writeI32(ptr: number, v: number) {
    if (!ptr) return;
    this.view().setInt32(ptr >>> 0, v | 0, true);
  }

  private writeU32(ptr: number, v: number) {
    if (!ptr) return;
    this.view().setUint32(ptr >>> 0, v >>> 0, true);
  }

  private readU16(ptr: number): number {
    return this.view().getUint16(ptr >>> 0, true);
  }

  private writeAddress(ptr: number, host: number, port: number) {
    if (!ptr) return;
    const view = this.view();
    // ENetAddress.host is network-order IPv4; wasm32 is LE so store as bytes a.b.c.d
    view.setUint32(ptr >>> 0, host >>> 0, false);
    view.setUint16((ptr >>> 0) + 4, port & 0xffff, true);
  }

  private readAddress(ptr: number): { host: number; port: number } {
    const v = this.view();
    const host = v.getUint32(ptr >>> 0, false);
    const port = v.getUint16((ptr >>> 0) + 4, true);
    return { host, port };
  }

  private getHost(hostPtr: number): Host | undefined {
    return this.hosts.get(hostPtr >>> 0);
  }

  private sendDatagram(host: Host, destHost: number, destPort: number, bytes: Uint8Array) {
    host.sock.send(destHost, destPort, bytes);
    this.stats.datagrams++;
  }

  private buildPacket(peer: Peer, includeTime: boolean, cmds: OutCmd[], time: number): Uint8Array {
    let headerFlags = peer.outgoingPeerID & PEER_ID_MASK;
    if (peer.outgoingSession !== 0xff) headerFlags |= (peer.outgoingSession & 3) << SESSION_SHIFT;
    if (includeTime) headerFlags |= HDR_SENT_TIME;
    let size = includeTime ? 4 : 2;
    for (const c of cmds) size += c.payload.length;
    const buf = new Uint8Array(size);
    const v = new DataView(buf.buffer);
    v.setUint16(0, headerFlags);
    let off = 2;
    if (includeTime) {
      v.setUint16(2, time & 0xffff);
      off = 4;
    }
    for (const c of cmds) {
      buf.set(c.payload, off);
      off += c.payload.length;
    }
    return buf;
  }

  private encodeConnect(peer: Peer, data: number): Uint8Array {
    const buf = new Uint8Array(48);
    const v = new DataView(buf.buffer);
    let off = writeCmdHeader(v, 0, CMD.CONNECT | FLAG_ACK, 0xff, peer.outgoingReliable);
    v.setUint16(off, peer.incomingPeerID);
    off += 2;
    v.setUint8(off, 0xff);
    v.setUint8(off + 1, 0xff);
    off += 2;
    v.setUint32(off, peer.mtu); off += 4;
    v.setUint32(off, peer.windowSize); off += 4;
    v.setUint32(off, peer.channelCount); off += 4;
    v.setUint32(off, 0); off += 4;
    v.setUint32(off, 0); off += 4;
    v.setUint32(off, 5000); off += 4;
    v.setUint32(off, 2); off += 4;
    v.setUint32(off, 2); off += 4;
    v.setUint32(off, peer.connectID); off += 4;
    v.setUint32(off, data >>> 0);
    return buf;
  }

  private encodeAck(channel: number, relSeq: number, sentTime: number): Uint8Array {
    const buf = new Uint8Array(8);
    const v = new DataView(buf.buffer);
    writeCmdHeader(v, 0, CMD.ACK, channel, 0);
    v.setUint16(4, relSeq);
    v.setUint16(6, sentTime);
    return buf;
  }

  private encodePing(peer: Peer): Uint8Array {
    const buf = new Uint8Array(4);
    const v = new DataView(buf.buffer);
    writeCmdHeader(v, 0, CMD.PING | FLAG_ACK, 0xff, ++peer.outgoingReliable);
    return buf;
  }

  private encodeDisconnect(peer: Peer, data: number, withAck: boolean): Uint8Array {
    const buf = new Uint8Array(8);
    const v = new DataView(buf.buffer);
    const cmd = withAck ? CMD.DISCONNECT | FLAG_ACK : CMD.DISCONNECT | 0x40;
    writeCmdHeader(v, 0, cmd, 0xff, withAck ? ++peer.outgoingReliable : 0);
    v.setUint32(4, data >>> 0);
    return buf;
  }

  private encodeSendReliable(channel: number, seq: number, data: Uint8Array): Uint8Array {
    const buf = new Uint8Array(6 + data.length);
    const v = new DataView(buf.buffer);
    writeCmdHeader(v, 0, CMD.SEND_RELIABLE | FLAG_ACK, channel, seq);
    v.setUint16(4, data.length);
    buf.set(data, 6);
    return buf;
  }

  private encodeSendUnreliable(channel: number, relSeq: number, unrelSeq: number, data: Uint8Array): Uint8Array {
    const buf = new Uint8Array(8 + data.length);
    const v = new DataView(buf.buffer);
    writeCmdHeader(v, 0, CMD.SEND_UNRELIABLE, channel, relSeq);
    v.setUint16(4, unrelSeq);
    v.setUint16(6, data.length);
    buf.set(data, 8);
    return buf;
  }

  private encodeFragment(
    channel: number,
    relSeq: number,
    startSeq: number,
    fragNum: number,
    fragCount: number,
    total: number,
    offset: number,
    slice: Uint8Array,
  ): Uint8Array {
    const buf = new Uint8Array(24 + slice.length);
    const v = new DataView(buf.buffer);
    writeCmdHeader(v, 0, CMD.SEND_FRAGMENT | FLAG_ACK, channel, relSeq);
    v.setUint16(4, startSeq);
    v.setUint16(6, slice.length);
    v.setUint32(8, fragCount);
    v.setUint32(12, fragNum);
    v.setUint32(16, total);
    v.setUint32(20, offset);
    buf.set(slice, 24);
    return buf;
  }

  private flushPeer(host: Host, peer: Peer) {
    if (peer.state === STATE.DISCONNECTED || peer.state === STATE.ZOMBIE) return;
    const t = host.time;
    // ENet CONNECT packets are sent without the optional header timestamp.
    // The D2DF master rejects CONNECT when this flag is present; regular
    // connected traffic keeps the timestamp for RTT/ACK processing.
    const useTime = peer.state !== STATE.CONNECTING;
    const batch: OutCmd[] = [];
    let size = 4;
    const mtu = peer.mtu || DEFAULT_MTU;

    const take = (cmd: OutCmd) => {
      if (size + cmd.payload.length > mtu && batch.length) {
        this.sendDatagram(host, peer.addressHost, peer.addressPort, this.buildPacket(peer, useTime, batch, t));
        batch.length = 0;
        size = 4;
      }
      batch.push(cmd);
      size += cmd.payload.length;
      cmd.sentTime = t;
      cmd.sendAttempts++;
      peer.lastSend = t;
    };

    for (const cmd of peer.outgoing) take(cmd);
    peer.outgoing = [];

    const rto = Math.max(peer.rtt * 2, 100);
    for (const cmd of peer.sentReliable) {
      if (cmd.acked) continue;
      if (cmd.sendAttempts === 0 || t - cmd.sentTime >= rto) take(cmd);
    }
    peer.sentReliable = peer.sentReliable.filter((c) => !c.acked);
    for (const cmd of batch) {
      if (cmd.command & FLAG_ACK) {
        if (!peer.sentReliable.includes(cmd)) peer.sentReliable.push(cmd);
      }
    }

    if (
      peer.state === STATE.CONNECTED &&
      t - peer.lastPing >= PING_INTERVAL &&
      batch.length === 0 &&
      peer.outgoing.length === 0
    ) {
      const payload = this.encodePing(peer);
      const cmd: OutCmd = {
        command: CMD.PING | FLAG_ACK,
        channel: 0xff,
        reliableSeq: peer.outgoingReliable,
        payload,
        sentTime: t,
        sendAttempts: 0,
        acked: false,
      };
      take(cmd);
      if (!peer.sentReliable.includes(cmd)) peer.sentReliable.push(cmd);
      peer.lastPing = t;
    }

    if (batch.length) {
      this.sendDatagram(host, peer.addressHost, peer.addressPort, this.buildPacket(peer, useTime, batch, t));
    }
  }

  private ackCommand(peer: Peer, relSeq: number, sentTime: number, time: number) {
    for (const cmd of peer.sentReliable) {
      if (!cmd.acked && cmd.reliableSeq === relSeq) {
        cmd.acked = true;
        const rtt = (time - sentTime) & 0xffff;
        if (rtt > 0 && rtt < 4000) peer.rtt = Math.round(peer.rtt * 0.7 + rtt * 0.3);
        break;
      }
    }
    peer.sentReliable = peer.sentReliable.filter((c) => !c.acked);
  }

  private queueAck(peer: Peer, channel: number, relSeq: number, sentTime: number) {
    queue(peer, {
      command: CMD.ACK,
      channel,
      reliableSeq: 0,
      payload: this.encodeAck(channel, relSeq, sentTime),
      sentTime: 0,
      sendAttempts: 0,
      acked: false,
    });
  }

  private deliver(host: Host, peer: Peer, channel: number, payload: Uint8Array) {
    if (!payload.length) return;
    host.events.push({ kind: EV_RECEIVE, peer: peer.index, channel, data: payload });
  }

  private drainIncoming(host: Host, peer: Peer, chId: number) {
    const ch = ensureChannel(peer, chId);
    if (!ch) return;
    while (ch.incoming.has((ch.inReliable + 1) & 0xffff)) {
      ch.inReliable = (ch.inReliable + 1) & 0xffff;
      const held = ch.incoming.get(ch.inReliable)!;
      ch.incoming.delete(ch.inReliable);
      this.deliver(host, peer, held.channel, held.payload);
    }
  }

  private handleFragment(
    host: Host,
    peer: Peer,
    channel: number,
    startSeq: number,
    fragNum: number,
    fragCount: number,
    total: number,
    offset: number,
    slice: Uint8Array,
  ) {
    if (total <= 0 || total > MAX_PACKET) return;
    if (fragCount <= 0 || fragCount > MAX_FRAGS) return;
    if (fragNum >= fragCount) return;
    let buf = peer.fragments.get(startSeq);
    if (!buf) {
      buf = { total, count: fragCount, received: 0, chunks: Array(fragCount).fill(null), channel };
      peer.fragments.set(startSeq, buf);
    }
    if (buf.total !== total || buf.count !== fragCount) return;
    if (!buf.chunks[fragNum]) {
      buf.chunks[fragNum] = slice;
      buf.received++;
    }
    if (buf.received < buf.count) return;
    for (let i = 0; i < buf.count; i++) {
      if (!buf.chunks[i]) return;
    }
    // Concatenate in fragment-index order. Clamp so sum>total cannot
    // RangeError (that used to kill the joined map's rAF).
    const assembled = new Uint8Array(buf.total);
    let o = 0;
    for (let i = 0; i < buf.count; i++) {
      const c = buf.chunks[i]!;
      const n = Math.min(c.length, assembled.length - o);
      if (n <= 0) break;
      assembled.set(c.subarray(0, n), o);
      o += n;
    }
    peer.fragments.delete(startSeq);
    this.deliver(host, peer, channel, assembled.subarray(0, Math.max(o, 1)).slice());
  }

  private handleCommand(
    host: Host,
    peer: Peer,
    hdr: { command: number; channel: number; relSeq: number },
    body: DataView,
    bodyOff: number,
    sentTime: number,
  ): number {
    const type = cmdType(hdr.command);
    const size = CMD_SIZE[type] || 0;
    if (size <= 0) return 0;
    const needsAck = (hdr.command & FLAG_ACK) !== 0;

    if (type === CMD.ACK) {
      const recSeq = body.getUint16(bodyOff + 4);
      const recTime = body.getUint16(bodyOff + 6);
      this.ackCommand(peer, recSeq, recTime, host.time);
      return size;
    }

    if (type === CMD.VERIFY_CONNECT) {
      const outgoingPeerID = body.getUint16(bodyOff + 4);
      const inSess = body.getUint8(bodyOff + 6);
      const outSess = body.getUint8(bodyOff + 7);
      const mtu = body.getUint32(bodyOff + 8);
      const windowSize = body.getUint32(bodyOff + 12);
      const channelCount = body.getUint32(bodyOff + 16);
      const connectID = body.getUint32(bodyOff + 40);
      if (peer.state !== STATE.CONNECTING && peer.state !== STATE.ACK_CONNECT) return size;
      if (connectID && peer.connectID && connectID !== peer.connectID) return size;
      peer.outgoingPeerID = outgoingPeerID;
      peer.incomingSession = inSess === 0xff ? 0 : inSess;
      peer.outgoingSession = outSess === 0xff ? 0 : outSess;
      if (mtu >= 576 && mtu <= 4096) peer.mtu = mtu;
      if (windowSize) peer.windowSize = windowSize;
      if (channelCount >= 1 && channelCount <= 255) {
        // Never shrink: D2DF needs 12 channels (download = 11). A parse
        // glitch or a smaller VERIFY would make peer_send(ch 11) return -1
        // and join dies with "Your WAD is different from server's!".
        const ch = Math.max(channelCount, peer.channelCount, MIN_GAME_CHANNELS);
        peer.channelCount = ch;
        if (peer.channels.length < ch) {
          peer.channels = peer.channels.concat(makeChannels(ch - peer.channels.length));
        }
      }
      peer.state = STATE.CONNECTED;
      peer.lastRecv = host.time;
      peer.lastPing = host.time;
      if (needsAck) this.queueAck(peer, hdr.channel, hdr.relSeq, sentTime);
      host.events.push({ kind: EV_CONNECT, peer: peer.index, data: peer.eventData });
      return size;
    }

    if (type === CMD.DISCONNECT) {
      const data = body.getUint32(bodyOff + 4);
      if (needsAck) this.queueAck(peer, hdr.channel, hdr.relSeq, sentTime);
      peer.eventData = data;
      peer.state = STATE.ZOMBIE;
      host.events.push({ kind: EV_DISCONNECT, peer: peer.index, data });
      return size;
    }

    if (type === CMD.PING) {
      if (needsAck) this.queueAck(peer, hdr.channel, hdr.relSeq, sentTime);
      peer.lastRecv = host.time;
      return size;
    }

    if (type === CMD.BANDWIDTH_LIMIT || type === CMD.THROTTLE_CONFIGURE) {
      if (needsAck) this.queueAck(peer, hdr.channel, hdr.relSeq, sentTime);
      return size;
    }

    if (type === CMD.SEND_RELIABLE) {
      if (bodyOff + 6 > body.byteLength) return 0;
      const dataLen = body.getUint16(bodyOff + 4);
      const payload = safeBytes(body, bodyOff + 6, dataLen);
      if (!payload) return 0;
      if (needsAck) this.queueAck(peer, hdr.channel, hdr.relSeq, sentTime);
      const ch = ensureChannel(peer, hdr.channel);
      if (!ch) return size + dataLen;
      const expected = (ch.inReliable + 1) & 0xffff;
      if (hdr.relSeq === expected) {
        ch.inReliable = hdr.relSeq;
        this.deliver(host, peer, hdr.channel, payload.slice());
        this.drainIncoming(host, peer, hdr.channel);
      } else {
        const ahead = (hdr.relSeq - expected) & 0xffff;
        if (ahead > 0 && ahead < 1024) {
          ch.incoming.set(hdr.relSeq, { payload: payload.slice(), channel: hdr.channel });
        }
      }
      return size + dataLen;
    }

    if (type === CMD.SEND_UNRELIABLE) {
      if (bodyOff + 8 > body.byteLength) return 0;
      const dataLen = body.getUint16(bodyOff + 6);
      const payload = safeBytes(body, bodyOff + 8, dataLen);
      if (!payload) return 0;
      this.deliver(host, peer, hdr.channel, payload.slice());
      return size + dataLen;
    }

    if (type === CMD.SEND_UNSEQUENCED) {
      if (bodyOff + 8 > body.byteLength) return 0;
      const dataLen = body.getUint16(bodyOff + 6);
      const payload = safeBytes(body, bodyOff + 8, dataLen);
      if (!payload) return 0;
      this.deliver(host, peer, hdr.channel, payload.slice());
      return size + dataLen;
    }

    if (type === CMD.SEND_FRAGMENT || type === CMD.SEND_UNRELIABLE_FRAGMENT) {
      if (bodyOff + 24 > body.byteLength) return 0;
      const startSeq = body.getUint16(bodyOff + 4);
      const dataLen = body.getUint16(bodyOff + 6);
      const fragCount = body.getUint32(bodyOff + 8);
      const fragNum = body.getUint32(bodyOff + 12);
      const total = body.getUint32(bodyOff + 16);
      const offset = body.getUint32(bodyOff + 20);
      const slice = safeBytes(body, bodyOff + 24, dataLen);
      if (!slice) return 0;
      if (needsAck) this.queueAck(peer, hdr.channel, hdr.relSeq, sentTime);
      advanceReliable(peer, hdr.channel, hdr.relSeq);
      this.handleFragment(host, peer, hdr.channel, startSeq, fragNum, fragCount, total, offset, slice.slice());
      this.drainIncoming(host, peer, hdr.channel);
      return size + dataLen;
    }

    return size;
  }

  private handleDatagram(host: Host, fromHost: number, fromPort: number, data: Uint8Array) {
    try {
      this.handleDatagramInner(host, fromHost, fromPort, data);
    } catch (err) {
      console.warn("[enet] datagram", err);
    }
  }

  private handleDatagramInner(host: Host, fromHost: number, fromPort: number, data: Uint8Array) {
    if (data.length < 2) return;
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const peerIDField = v.getUint16(0);
    if (peerIDField & HDR_COMPRESSED) {
      console.warn("[enet] compressed datagram (no range coder) len", data.length);
      return;
    }
    const hasTime = (peerIDField & HDR_SENT_TIME) !== 0;
    let off = hasTime ? 4 : 2;
    const sentTime = hasTime ? v.getUint16(2) : 0;
    const incomingPeerID = peerIDField & PEER_ID_MASK;

    let peer: Peer | undefined;
    if (incomingPeerID === MAX_PEER_ID) {
      peer = host.peers.find(
        (p) =>
          p.state !== STATE.DISCONNECTED &&
          p.addressHost === fromHost &&
          p.addressPort === fromPort,
      );
      if (!peer) peer = host.peers.find((p) => p.state === STATE.CONNECTING);
    } else {
      peer = host.peers[incomingPeerID];
    }
    if (!peer) return;
    peer.lastRecv = host.time;
    peer.addressHost = fromHost;
    peer.addressPort = fromPort;

    while (off + 4 <= data.length) {
      const command = data[off];
      const channel = data[off + 1];
      const relSeq = v.getUint16(off + 2);
      const type = cmdType(command);
      const consumed = this.handleCommand(
        host,
        peer,
        { command, channel, relSeq },
        v,
        off,
        sentTime,
      );
      if (consumed <= 0) break;
      off += consumed;
    }
  }

  private pumpIncoming(host: Host, waitMs: number) {
    const deadline = Date.now() + Math.max(0, waitMs);
    for (;;) {
      const wait = Math.max(0, deadline - Date.now());
      const dg = host.sock.recv(wait);
      if (!dg) break;
      this.handleDatagram(host, dg.host, dg.port, dg.data);
      if (waitMs <= 0) {
        // drain already-queued only
        while (true) {
          const extra = host.sock.recv(0);
          if (!extra) break;
          this.handleDatagram(host, extra.host, extra.port, extra.data);
        }
        break;
      }
      if (host.events.length) break;
      if (Date.now() >= deadline) break;
    }
  }

  private serviceOnce(host: Host, timeout: number): InEvent | null {
    host.time = now();
    for (const peer of host.peers) {
      if (peer.state === STATE.DISCONNECTED || peer.state === STATE.ZOMBIE) continue;
      if (peer.state === STATE.CONNECTED || peer.state === STATE.CONNECTING) {
        if (peer.lastRecv && host.time - peer.lastRecv > peer.timeoutMax) {
          peer.state = STATE.ZOMBIE;
          host.events.push({ kind: EV_DISCONNECT, peer: peer.index, data: 0 });
        }
      }
      this.flushPeer(host, peer);
    }
    this.pumpIncoming(host, timeout);
    host.time = now();
    for (const peer of host.peers) this.flushPeer(host, peer);
    return host.events.shift() ?? null;
  }

  imports(): WebAssembly.ModuleImports {
    return {
      initialize: (): number => 0,
      deinitialize: (): void => {
        for (const h of this.hosts.values()) h.sock.close();
        this.hosts.clear();
        for (const s of this.sockets.values()) s.close();
        this.sockets.clear();
      },
      linked_version: (): number => (1 << 16) | (3 << 8) | 17,
      time_get: (): number => now(),
      time_set: (_t: number) => {},
      delay: (ms: number) => {
        delayMs(ms);
      },

      host_create: (
        hostPtr: number,
        peerCount: number,
        channelLimit: number,
        _inBw: number,
        _outBw: number,
      ): number => {
        // Do not sock.open() here. Pulse creates/destroys a host every tick
        // in single player; opening a relay session is a sync POST that
        // freezes Play through the preview proxy. send()/recv(wait>0) open.
        const sock = new RelayDatagramSocket();
        const n = Math.max(1, peerCount | 0);
        const peers: Peer[] = [];
        for (let i = 0; i < n; i++) peers.push(makePeer(i));
        const host: Host = {
          ptr: hostPtr >>> 0,
          peers,
          sock,
          events: [],
          lastPacket: null,
          channelLimit: channelLimit | 0 || 255,
          time: now(),
        };
        this.hosts.set(host.ptr, host);
        this.stats.hosts = this.hosts.size;
        return 1;
      },

      host_destroy: (hostPtr: number) => {
        const h = this.hosts.get(hostPtr >>> 0);
        if (!h) return;
        h.sock.close();
        this.hosts.delete(hostPtr >>> 0);
        this.stats.hosts = this.hosts.size;
      },

      host_connect: (hostPtr: number, addrPtr: number, channelCount: number, data: number): number => {
        const h = this.getHost(hostPtr);
        if (!h) return -1;
        const peer = h.peers.find((p) => p.state === STATE.DISCONNECTED);
        if (!peer) return -1;
        const addr = this.readAddress(addrPtr);
        const ch = Math.max(1, Math.min(255, channelCount | 0));
        peer.state = STATE.CONNECTING;
        peer.addressHost = addr.host;
        peer.addressPort = addr.port;
        peer.channelCount = ch;
        peer.channels = makeChannels(ch);
        peer.connectID = rand32();
        peer.outgoingReliable = 1;
        peer.eventData = data >>> 0;
        peer.lastRecv = h.time;
        peer.lastPing = h.time;
        const payload = this.encodeConnect(peer, data >>> 0);
        queue(peer, {
          command: CMD.CONNECT | FLAG_ACK,
          channel: 0xff,
          reliableSeq: 1,
          payload,
          sentTime: 0,
          sendAttempts: 0,
          acked: false,
        });
        this.flushPeer(h, peer);
        return peer.index;
      },

      host_service: (
        hostPtr: number,
        timeout: number,
        kindOut: number,
        peerIdxOut: number,
        channelOut: number,
        dataOut: number,
        pktLenOut: number,
      ): number => {
        const h = this.getHost(hostPtr);
        if (!h) return 0;
        // timeout=0 is the rAF game loop — WS send is safe.
        // timeout>0 is a blocking Pascal poll — HTTP only (WS won't flush).
        h.sock.allowWsSend = (timeout >>> 0) === 0;
        if (h.sock.allowWsSend) h.sock.enableWs();
        const ev = this.serviceOnce(h, timeout >>> 0);
        if (!ev) {
          this.writeI32(kindOut, EV_NONE);
          this.writeI32(pktLenOut, 0);
          return 0;
        }
        this.stats.events++;
        this.writeI32(kindOut, ev.kind);
        this.writeI32(peerIdxOut, ev.peer);
        if (ev.kind === EV_RECEIVE) {
          this.writeI32(channelOut, ev.channel);
          this.writeU32(dataOut, 0);
          this.lastPacket = ev.data;
          h.lastPacket = ev.data;
          this.writeI32(pktLenOut, ev.data.length);
        } else {
          this.writeI32(channelOut, 0);
          this.writeU32(dataOut, ev.data);
          this.lastPacket = null;
          this.writeI32(pktLenOut, 0);
        }
        return 1;
      },

      take_packet: (destPtr: number, len: number): number => {
        const pkt = this.lastPacket;
        if (!pkt || !destPtr) return 0;
        const n = Math.min(len | 0, pkt.length);
        this.heap().set(pkt.subarray(0, n), destPtr >>> 0);
        this.lastPacket = null;
        return n;
      },

      host_flush: (hostPtr: number) => {
        const h = this.getHost(hostPtr);
        if (!h) return;
        h.time = now();
        for (const p of h.peers) this.flushPeer(h, p);
      },

      peer_send: (
        hostPtr: number,
        peerIdx: number,
        channel: number,
        dataPtr: number,
        dataLen: number,
        flags: number,
      ): number => {
        const h = this.getHost(hostPtr);
        if (!h) return -1;
        const peer = h.peers[peerIdx | 0];
        if (!peer || peer.state !== STATE.CONNECTED) return -1;
        const chId = channel & 0xff;
        const ch = ensureChannel(peer, chId);
        this.stats.lastSendCh = chId;
        if (!ch) {
          this.stats.lastSendOk = 0;
          console.warn("[enet] peer_send missing channel", chId, "count", peer.channelCount);
          return -1;
        }
        this.stats.lastSendOk = 1;
        const n = Math.min(dataLen >>> 0, MAX_PACKET);
        const payload = this.heap().slice(dataPtr >>> 0, (dataPtr >>> 0) + n);
        const reliable = (flags & PACKET_RELIABLE) !== 0;
        const mtuPayload = Math.max(64, peer.mtu - 32);

        if (payload.length > mtuPayload) {
          const startSeq = (ch.outReliable + 1) & 0xffff;
          const count = Math.ceil(payload.length / mtuPayload);
          for (let i = 0; i < count; i++) {
            const off = i * mtuPayload;
            const slice = payload.subarray(off, Math.min(payload.length, off + mtuPayload));
            ch.outReliable = (ch.outReliable + 1) & 0xffff;
            const encoded = this.encodeFragment(chId, ch.outReliable, startSeq, i, count, payload.length, off, slice);
            queue(peer, {
              command: CMD.SEND_FRAGMENT | FLAG_ACK,
              channel: chId,
              reliableSeq: ch.outReliable,
              payload: encoded,
              sentTime: 0,
              sendAttempts: 0,
              acked: false,
            });
          }
        } else if (reliable) {
          ch.outReliable = (ch.outReliable + 1) & 0xffff;
          const encoded = this.encodeSendReliable(chId, ch.outReliable, payload);
          queue(peer, {
            command: CMD.SEND_RELIABLE | FLAG_ACK,
            channel: chId,
            reliableSeq: ch.outReliable,
            payload: encoded,
            sentTime: 0,
            sendAttempts: 0,
            acked: false,
          });
        } else {
          ch.outUnreliable = (ch.outUnreliable + 1) & 0xffff;
          const encoded = this.encodeSendUnreliable(chId, ch.outReliable, ch.outUnreliable, payload);
          queue(peer, {
            command: CMD.SEND_UNRELIABLE,
            channel: chId,
            reliableSeq: ch.outReliable,
            payload: encoded,
            sentTime: 0,
            sendAttempts: 0,
            acked: false,
          });
        }
        this.flushPeer(h, peer);
        return 0;
      },

      peer_disconnect: (hostPtr: number, peerIdx: number, data: number, mode: number) => {
        const h = this.getHost(hostPtr);
        if (!h) return;
        const peer = h.peers[peerIdx | 0];
        if (!peer) return;
        if (mode === 1) {
          // now
          const payload = this.encodeDisconnect(peer, data >>> 0, false);
          this.sendDatagram(h, peer.addressHost, peer.addressPort, this.buildPacket(peer, false, [{
            command: CMD.DISCONNECT,
            channel: 0xff,
            reliableSeq: 0,
            payload,
            sentTime: 0,
            sendAttempts: 1,
            acked: false,
          }], h.time));
          peer.state = STATE.DISCONNECTED;
          return;
        }
        const payload = this.encodeDisconnect(peer, data >>> 0, true);
        peer.state = STATE.DISCONNECTING;
        queue(peer, {
          command: CMD.DISCONNECT | FLAG_ACK,
          channel: 0xff,
          reliableSeq: peer.outgoingReliable,
          payload,
          sentTime: 0,
          sendAttempts: 0,
          acked: false,
        });
        this.flushPeer(h, peer);
      },

      peer_reset: (hostPtr: number, peerIdx: number) => {
        const h = this.getHost(hostPtr);
        if (!h) return;
        const peer = h.peers[peerIdx | 0];
        if (!peer) return;
        const idx = peer.index;
        h.peers[idx] = makePeer(idx);
      },

      peer_timeout: (hostPtr: number, peerIdx: number, _limit: number, min: number, max: number) => {
        const h = this.getHost(hostPtr);
        if (!h) return;
        const peer = h.peers[peerIdx | 0];
        if (!peer) return;
        if (min) peer.timeoutMin = min >>> 0;
        if (max) peer.timeoutMax = max >>> 0;
      },

      peer_ping: (hostPtr: number, peerIdx: number) => {
        const h = this.getHost(hostPtr);
        if (!h) return;
        const peer = h.peers[peerIdx | 0];
        if (!peer || peer.state !== STATE.CONNECTED) return;
        const payload = this.encodePing(peer);
        queue(peer, {
          command: CMD.PING | FLAG_ACK,
          channel: 0xff,
          reliableSeq: peer.outgoingReliable,
          payload,
          sentTime: 0,
          sendAttempts: 0,
          acked: false,
        });
        this.flushPeer(h, peer);
      },

      address_set_host: (addrPtr: number, namePtr: number): number => {
        const name = this.readCString(namePtr);
        if (!name) return -1;
        let host = parseIPv4(name);
        if (host === null) {
          const sock = new RelayDatagramSocket();
          host = sock.resolve(name);
        }
        if (!host) return -1;
        const port = this.readU16((addrPtr >>> 0) + 4);
        this.writeAddress(addrPtr, host, port);
        return 0;
      },

      address_set_host_ip: (addrPtr: number, namePtr: number): number => {
        const name = this.readCString(namePtr);
        const host = parseIPv4(name);
        if (host === null) return -1;
        const port = this.readU16((addrPtr >>> 0) + 4);
        this.writeAddress(addrPtr, host, port);
        return 0;
      },

      address_get_host_ip: (addrPtr: number, bufPtr: number, nameLen: number): number => {
        const addr = this.readAddress(addrPtr);
        const a = (addr.host >>> 24) & 0xff;
        const b = (addr.host >>> 16) & 0xff;
        const c = (addr.host >>> 8) & 0xff;
        const d = addr.host & 0xff;
        const s = `${a}.${b}.${c}.${d}`;
        const bytes = new TextEncoder().encode(s + "\0");
        const n = Math.min(nameLen | 0, bytes.length);
        this.heap().set(bytes.subarray(0, n), bufPtr >>> 0);
        return 0;
      },

      socket_create: (): number => {
        const sock = new RelayDatagramSocket();
        const id = this.nextSock++;
        this.sockets.set(id, sock);
        return id;
      },
      socket_bind: (_s: number, _addr: number): number => 0,
      socket_get_address: (): number => -1,
      socket_listen: (): number => -1,
      socket_accept: (): number => -1,
      socket_connect: (): number => -1,
      socket_send: (sockId: number, addrPtr: number, bufsPtr: number, bufCount: number): number => {
        const sock = this.sockets.get(sockId | 0);
        if (!sock) return -1;
        const addr = this.readAddress(addrPtr);
        const v = this.view();
        const chunks: Uint8Array[] = [];
        let total = 0;
        for (let i = 0; i < (bufCount | 0); i++) {
          const base = (bufsPtr >>> 0) + i * 8;
          const dataPtr = v.getUint32(base, true);
          const dataLen = v.getUint32(base + 4, true);
          chunks.push(this.heap().slice(dataPtr, dataPtr + dataLen));
          total += dataLen;
        }
        const payload = new Uint8Array(total);
        let o = 0;
        for (const c of chunks) {
          payload.set(c, o);
          o += c.length;
        }
        return sock.send(addr.host, addr.port, payload);
      },
      socket_receive: (sockId: number, addrPtr: number, bufsPtr: number, bufCount: number): number => {
        const sock = this.sockets.get(sockId | 0);
        if (!sock) return -1;
        const dg = sock.recv(20);
        if (!dg) return 0;
        if (addrPtr) this.writeAddress(addrPtr, dg.host, dg.port);
        const v = this.view();
        const cap = bufCount | 0;
        if (cap < 1) return dg.data.length;
        const dataPtr = v.getUint32(bufsPtr >>> 0, true);
        const dataLen = v.getUint32((bufsPtr >>> 0) + 4, true);
        const n = Math.min(dataLen, dg.data.length);
        this.heap().set(dg.data.subarray(0, n), dataPtr);
        return n;
      },
      socket_wait: (): number => 0,
      socket_set_option: (): number => 0,
      socket_get_option: (): number => -1,
      socket_shutdown: (): number => 0,
      socket_destroy: (sockId: number) => {
        const s = this.sockets.get(sockId | 0);
        if (s) {
          s.close();
          this.sockets.delete(sockId | 0);
        }
      },
      socketset_select: (): number => 0,
    };
  }
}
