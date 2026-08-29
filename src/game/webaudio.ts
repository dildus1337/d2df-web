/**
 * Web Audio host for Doom2D Forever's USE_WEBSOUND driver.
 * WASM imports live in module `snd` (see e_sound_web.inc).
 *
 * WAV  — sync PCM parse (almost all SFX)
 * OGG  — decodeAudioData (ROUNDMUS + flamethrower)
 * XM   — jsxm FastTracker player (menu + map music)
 */

import { ensureXMPlayer, getXMPlayer, type XMPlayerApi } from "./xm-player";

type Kind = "wav" | "ogg" | "xm" | "unknown";

type Sample = {
  bytes: Uint8Array;
  kind: Kind;
  loop: boolean;
  isMusic: boolean;
  buffer: AudioBuffer | null;
  decoding: boolean;
};

type Chan = {
  id: number;
  soundId: number;
  kind: Kind;
  source: AudioBufferSourceNode | null;
  gain: GainNode | null;
  panner: StereoPannerNode | null;
  startedAt: number;
  offsetSec: number;
  paused: boolean;
  pausePos: number;
  volume: number;
  pan: number;
  muted: boolean;
  loop: boolean;
  ended: boolean;
};

type QueuedPlay = {
  soundId: number;
  pan: number;
  volume: number;
  posMs: number;
  loop: number;
  chan: Chan;
};

function ascii(bytes: Uint8Array, start: number, n: number): string {
  let s = "";
  const end = Math.min(bytes.length, start + n);
  for (let i = start; i < end; i++) s += String.fromCharCode(bytes[i]);
  return s;
}

function detectKind(bytes: Uint8Array): Kind {
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WAVE") return "wav";
  if (bytes.length >= 4 && ascii(bytes, 0, 4) === "OggS") return "ogg";
  if (bytes.length >= 17 && ascii(bytes, 0, 17) === "Extended Module: ") return "xm";
  if (bytes.length >= 4 && ascii(bytes, 0, 4) === "MThd") return "unknown";
  // ID3 / MPEG frame — decodeAudioData handles MP3
  if (bytes.length >= 3 && ascii(bytes, 0, 3) === "ID3") return "ogg";
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return "ogg";
  return "unknown";
}

function decodeWav(ctx: AudioContext, bytes: Uint8Array): AudioBuffer | null {
  if (bytes.length < 44) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 12;
  let fmt = 0;
  let ch = 1;
  let rate = 11025;
  let bits = 8;
  let dataOff = -1;
  let dataLen = 0;
  while (off + 8 <= bytes.length) {
    const id = ascii(bytes, off, 4);
    const sz = dv.getUint32(off + 4, true);
    const body = off + 8;
    if (id === "fmt " && sz >= 16) {
      fmt = dv.getUint16(body, true);
      ch = dv.getUint16(body + 2, true);
      rate = dv.getUint32(body + 4, true);
      bits = dv.getUint16(body + 14, true);
    } else if (id === "data") {
      dataOff = body;
      dataLen = sz;
      break;
    }
    off = body + ((sz + 1) & ~1);
  }
  if (fmt !== 1 || dataOff < 0 || ch < 1 || rate < 1) return null;
  const bytesPer = Math.max(1, (bits / 8) | 0);
  const frames = Math.floor(dataLen / (bytesPer * ch));
  if (frames <= 0) return null;
  let buf: AudioBuffer;
  try {
    buf = ctx.createBuffer(ch, frames, rate);
  } catch {
    return null;
  }
  for (let c = 0; c < ch; c++) {
    const dest = buf.getChannelData(c);
    if (bits === 8) {
      for (let i = 0; i < frames; i++) {
        dest[i] = (bytes[dataOff + i * ch + c] - 128) / 128;
      }
    } else if (bits === 16) {
      for (let i = 0; i < frames; i++) {
        dest[i] = dv.getInt16(dataOff + (i * ch + c) * 2, true) / 32768;
      }
    } else {
      return null;
    }
  }
  return buf;
}

export class WebAudio {
  private mem: () => WebAssembly.Memory = () => {
    throw new Error("snd: memory not attached");
  };
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private mutedAll = false;
  private samples = new Map<number, Sample>();
  private chans = new Map<number, Chan>();
  private queue: QueuedPlay[] = [];
  private nextChan = 1;
  private xmChan = 0;
  private loads = 0;
  private plays = 0;
  private logs: string[] = [];

  attach(mem: () => WebAssembly.Memory) {
    this.mem = mem;
  }

  get stats() {
    let wav = 0;
    let ogg = 0;
    let xm = 0;
    let unk = 0;
    let ready = 0;
    for (const s of this.samples.values()) {
      if (s.kind === "wav") wav += 1;
      else if (s.kind === "ogg") ogg += 1;
      else if (s.kind === "xm") xm += 1;
      else unk += 1;
      if (s.buffer || s.kind === "xm") ready += 1;
    }
    return {
      loads: this.loads,
      plays: this.plays,
      chans: this.chans.size,
      wav,
      ogg,
      xm,
      unk,
      ready,
      logs: this.logs.slice(),
    };
  }

  private log(msg: string) {
    this.logs.push(msg);
    if (this.logs.length > 40) this.logs.shift();
    console.info("[snd]", msg);
  }

  async unlock(): Promise<void> {
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 1;
      this.master.connect(this.ctx.destination);
      this.log(`AudioContext ${this.ctx.sampleRate} Hz`);
    }
    if (this.ctx.state !== "running") {
      try {
        await this.ctx.resume();
      } catch (e) {
        this.log("resume failed: " + (e instanceof Error ? e.message : String(e)));
      }
    }
    const xm = await ensureXMPlayer();
    if (xm && this.ctx) {
      xm.audioctx = this.ctx;
      xm.destination = this.master ?? this.ctx.destination;
      try {
        xm.init();
      } catch (e) {
        this.log("xm init: " + (e instanceof Error ? e.message : String(e)));
      }
    } else {
      this.log("xm player not loaded — map music will be silent");
    }
  }

  imports(): Record<string, Function> {
    return {
      init: () => 1,
      load: (id: number, ptr: number, len: number, isMusic: number, loop: number) => this.load(id, ptr, len, isMusic, loop),
      delete: (id: number) => this.delete(id),
      play: (id: number, pan: number, volume: number, posMs: number, loop: number) => this.play(id, pan, volume, posMs, loop),
      stop: (chan: number) => this.stop(chan),
      pause: (chan: number, enable: number) => this.pause(chan, enable),
      is_playing: (chan: number) => (this.isPlaying(chan) ? 1 : 0),
      is_paused: (chan: number) => (this.isPaused(chan) ? 1 : 0),
      set_volume: (chan: number, volume: number) => this.setVolume(chan, volume),
      set_pan: (chan: number, pan: number) => this.setPan(chan, pan),
      mute: (chan: number, enable: number) => this.mute(chan, enable),
      get_position: (chan: number) => this.getPosition(chan),
      set_position: (chan: number, posMs: number) => this.setPosition(chan, posMs),
      nrefs: (id: number) => this.nrefs(id),
      modify_volumes: (soundMod: number, setMode: number) => this.modifyVolumes(soundMod, setMode),
      mute_all: (enable: number) => this.muteAll(enable),
      stop_all: () => this.stopAll(),
      update: () => this.update(),
    };
  }

  private load(id: number, ptr: number, len: number, isMusic: number, loop: number): number {
    if (len <= 0 || ptr < 0) return 0;
    const mem = this.mem();
    const bytes = new Uint8Array(mem.buffer, ptr, len).slice();
    const kind = detectKind(bytes);
    const sample: Sample = {
      bytes,
      kind,
      loop: loop !== 0,
      isMusic: isMusic !== 0,
      buffer: null,
      decoding: false,
    };
    this.samples.set(id | 0, sample);
    this.loads += 1;
    if (kind === "wav" && this.ctx) {
      sample.buffer = decodeWav(this.ctx, bytes);
    } else if (kind === "ogg") {
      this.decodeOgg(id | 0, sample);
    } else if (kind === "unknown") {
      this.log(`unsupported audio id=${id} magic=${ascii(bytes, 0, 8)}`);
    }
    return 1;
  }

  private decodeOgg(id: number, sample: Sample) {
    if (!this.ctx || sample.decoding) return;
    sample.decoding = true;
    const copy = sample.bytes.slice();
    void this.ctx
      .decodeAudioData(copy.buffer)
      .then((buf) => {
        sample.buffer = buf;
        sample.decoding = false;
        this.flushQueue(id);
      })
      .catch((e: unknown) => {
        sample.decoding = false;
        this.log("ogg decode id=" + id + " " + (e instanceof Error ? e.message : String(e)));
      });
  }

  private delete(id: number) {
    for (const ch of [...this.chans.values()]) {
      if (ch.soundId === (id | 0)) this.stop(ch.id);
    }
    this.samples.delete(id | 0);
    this.queue = this.queue.filter((q) => q.soundId !== (id | 0));
  }

  private play(id: number, pan: number, volume: number, posMs: number, loop: number): number {
    const sample = this.samples.get(id | 0);
    if (!sample) return 0;
    if (!this.ctx || !this.master) return 0;

    const chanId = this.nextChan++;
    const ch: Chan = {
      id: chanId,
      soundId: id | 0,
      kind: sample.kind,
      source: null,
      gain: null,
      panner: null,
      startedAt: this.ctx.currentTime,
      offsetSec: Math.max(0, posMs) / 1000,
      paused: false,
      pausePos: Math.max(0, posMs) / 1000,
      volume,
      pan,
      muted: this.mutedAll,
      loop: loop !== 0 || sample.loop,
      ended: false,
    };
    this.chans.set(chanId, ch);
    this.plays += 1;

    if (sample.kind === "xm") {
      if (!this.startXm(ch, sample)) {
        this.chans.delete(chanId);
        return 0;
      }
      return chanId;
    }

    if (sample.kind === "ogg" && !sample.buffer) {
      this.decodeOgg(id | 0, sample);
      this.queue.push({ soundId: id | 0, pan, volume, posMs, loop, chan: ch });
      return chanId;
    }

    if (sample.kind === "wav" && !sample.buffer) {
      sample.buffer = decodeWav(this.ctx, sample.bytes);
    }

    if (!sample.buffer) {
      ch.ended = true;
      return chanId;
    }

    this.startBuffer(ch, sample.buffer);
    return chanId;
  }

  private flushQueue(id: number) {
    const sample = this.samples.get(id);
    if (!sample?.buffer) return;
    const pending = this.queue.filter((q) => q.soundId === id);
    this.queue = this.queue.filter((q) => q.soundId !== id);
    for (const q of pending) {
      if (q.chan.ended) continue;
      this.startBuffer(q.chan, sample.buffer);
    }
  }

  private startBuffer(ch: Chan, buffer: AudioBuffer) {
    if (!this.ctx || !this.master) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = ch.loop;
    const gain = this.ctx.createGain();
    gain.gain.value = ch.muted ? 0 : ch.volume;
    let panner: StereoPannerNode | null = null;
    try {
      panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, ch.pan));
    } catch {
      panner = null;
    }
    src.connect(gain);
    if (panner) {
      gain.connect(panner);
      panner.connect(this.master);
    } else {
      gain.connect(this.master);
    }
    src.onended = () => {
      if (!ch.paused) ch.ended = true;
    };
    const offset = Math.min(ch.offsetSec, Math.max(0, buffer.duration - 0.001));
    try {
      src.start(0, offset);
    } catch {
      src.start(0);
    }
    ch.source = src;
    ch.gain = gain;
    ch.panner = panner;
    ch.startedAt = this.ctx.currentTime;
  }

  private startXm(ch: Chan, sample: Sample): boolean {
    const xm = getXMPlayer();
    if (!xm || !this.ctx || !this.master) {
      this.log("xm play skipped (player=" + (xm ? "yes" : "no") + ")");
      return false;
    }
    if (this.xmChan && this.xmChan !== ch.id) {
      const prev = this.chans.get(this.xmChan);
      if (prev) {
        prev.ended = true;
        prev.paused = false;
      }
    }
    try {
      xm.stop();
    } catch {
      /* first play */
    }
    xm.audioctx = this.ctx;
    xm.destination = this.master;
    xm.init();
    const packed = sample.bytes.slice();
    let ok = false;
    try {
      ok = xm.load(packed.buffer as ArrayBuffer);
    } catch (e) {
      this.log("xm load: " + (e instanceof Error ? e.message : String(e)));
      return false;
    }
    if (!ok) return false;
    xm.setVolume?.(ch.muted ? 0 : Math.max(0, Math.min(1, ch.volume)));
    xm.play();
    this.xmChan = ch.id;
    ch.kind = "xm";
    this.log(`xm play "${ascii(sample.bytes, 17, 20).replace(/\0/g, "").trim()}"`);
    return true;
  }

  private xm(): XMPlayerApi | null {
    return getXMPlayer();
  }

  private stop(chan: number) {
    const ch = this.chans.get(chan);
    if (!ch) return;
    ch.ended = true;
    ch.paused = false;
    if (ch.kind === "xm" && this.xmChan === chan) {
      try {
        this.xm()?.stop();
      } catch {
        /* ignore */
      }
      this.xmChan = 0;
    }
    if (ch.source) {
      try {
        ch.source.onended = null;
        ch.source.stop();
      } catch {
        /* already stopped */
      }
      try {
        ch.source.disconnect();
      } catch {
        /* ignore */
      }
      ch.source = null;
    }
    try {
      ch.gain?.disconnect();
    } catch {
      /* ignore */
    }
    try {
      ch.panner?.disconnect();
    } catch {
      /* ignore */
    }
  }

  private pause(chan: number, enable: number) {
    const ch = this.chans.get(chan);
    if (!ch || ch.ended) return;
    if (ch.kind === "xm" && this.xmChan === chan) {
      const xm = this.xm();
      if (!xm) return;
      if (enable) {
        if (xm.playing) xm.pause();
        ch.paused = true;
      } else {
        if (!xm.playing) xm.play();
        ch.paused = false;
      }
      return;
    }
    if (enable) {
      if (ch.paused) return;
      ch.pausePos = this.currentPos(ch);
      ch.paused = true;
      if (ch.source) {
        try {
          ch.source.onended = null;
          ch.source.stop();
        } catch {
          /* ignore */
        }
        ch.source = null;
      }
    } else {
      if (!ch.paused) return;
      ch.paused = false;
      ch.offsetSec = ch.pausePos;
      const sample = this.samples.get(ch.soundId);
      if (sample?.buffer) this.startBuffer(ch, sample.buffer);
    }
  }

  private isPlaying(chan: number): boolean {
    const ch = this.chans.get(chan);
    if (!ch || ch.ended) return false;
    if (ch.paused) return false;
    if (ch.kind === "xm") {
      return this.xmChan === chan && !!this.xm()?.playing;
    }
    return ch.source !== null;
  }

  private isPaused(chan: number): boolean {
    const ch = this.chans.get(chan);
    return !!ch && ch.paused && !ch.ended;
  }

  private setVolume(chan: number, volume: number) {
    const ch = this.chans.get(chan);
    if (!ch) return;
    ch.volume = volume;
    if (ch.kind === "xm" && this.xmChan === chan) {
      this.xm()?.setVolume?.(ch.muted ? 0 : volume);
      return;
    }
    if (ch.gain) ch.gain.gain.value = ch.muted ? 0 : volume;
  }

  private setPan(chan: number, pan: number) {
    const ch = this.chans.get(chan);
    if (!ch) return;
    ch.pan = pan;
    if (ch.panner) ch.panner.pan.value = Math.max(-1, Math.min(1, pan));
  }

  private mute(chan: number, enable: number) {
    const ch = this.chans.get(chan);
    if (!ch) return;
    ch.muted = enable !== 0;
    this.setVolume(chan, ch.volume);
  }

  private currentPos(ch: Chan): number {
    if (!this.ctx) return ch.offsetSec;
    if (ch.paused) return ch.pausePos;
    if (ch.kind === "xm") return ch.offsetSec;
    return ch.offsetSec + Math.max(0, this.ctx.currentTime - ch.startedAt);
  }

  private getPosition(chan: number): number {
    const ch = this.chans.get(chan);
    if (!ch) return 0;
    return Math.max(0, this.currentPos(ch) * 1000) | 0;
  }

  private setPosition(chan: number, posMs: number) {
    const ch = this.chans.get(chan);
    if (!ch || ch.ended) return;
    ch.offsetSec = Math.max(0, posMs) / 1000;
    if (ch.kind === "xm") return;
    if (ch.paused) {
      ch.pausePos = ch.offsetSec;
      return;
    }
    const sample = this.samples.get(ch.soundId);
    if (!sample?.buffer) return;
    if (ch.source) {
      try {
        ch.source.onended = null;
        ch.source.stop();
      } catch {
        /* ignore */
      }
      ch.source = null;
    }
    this.startBuffer(ch, sample.buffer);
  }

  private nrefs(id: number): number {
    let n = 0;
    for (const ch of this.chans.values()) {
      if (ch.soundId === (id | 0) && !ch.ended) n += 1;
    }
    return n;
  }

  private modifyVolumes(soundMod: number, setMode: number) {
    for (const ch of this.chans.values()) {
      if (ch.ended) continue;
      const next = setMode ? soundMod : ch.volume * soundMod;
      this.setVolume(ch.id, next);
    }
  }

  private muteAll(enable: number) {
    this.mutedAll = enable !== 0;
    if (this.master) this.master.gain.value = this.mutedAll ? 0 : 1;
  }

  private stopAll() {
    for (const id of [...this.chans.keys()]) this.stop(id);
    this.queue = [];
  }

  private update() {
    for (const [id, ch] of this.chans) {
      if (ch.kind === "xm" && this.xmChan === id) {
        const xm = this.xm();
        if (xm && !xm.playing && !ch.paused) ch.ended = true;
      }
      if (ch.ended) this.chans.delete(id);
    }
  }
}
