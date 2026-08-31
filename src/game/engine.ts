import { GLES1 } from "./gles1";
import { codeToIk } from "./keys";
import { WasiExit, WasiFs } from "./wasi";
import { WebAudio } from "./webaudio";
import { ENetBridge } from "./enet";

export type LoadProgress = { loaded: number; total: number; label: string };

type Manifest = { files: { path: string; size: number }[] };

type Exports = {
  memory: WebAssembly.Memory;
  _initialize: () => void;
  D2DF_Start: () => void;
  D2DF_Tick: () => void;
  D2DF_Key: (key: number, down: number) => void;
  D2DF_Char: (code: number) => void;
  D2DF_Resize: (w: number, h: number) => void;
  D2DF_PlayerX: () => number;
  D2DF_PlayerVelX: () => number;
};

export type ControlsProbe = {
  getYaw: () => number;
  getSpeed: () => number;
  getX: () => number;
  getVelX: () => number;
  setKeys: (codes: string[]) => void;
};

declare global {
  interface Window {
    __controlsTest?: ControlsProbe;
    __d2df?: {
      logs: () => string[];
      draws: () => number;
      playerX: () => number;
      audio?: () => unknown;
      tex?: () => unknown;
      net?: () => unknown;
      lastError?: () => string;
      lastCalls?: () => string[];
      running?: () => boolean;
      ai?: D2DFAgentBridge;
    };
  }
}

export type D2DFAgentSnapshot = {
  running: boolean;
  player: { x: number; velX: number };
  input: { held: string[] };
  network: ReturnType<ENetBridge["snapshot"]>;
  logs: string[];
  lastError: string;
};

export type D2DFAgentBridge = {
  snapshot: (logLimit?: number) => D2DFAgentSnapshot;
  observe: (logLimit?: number) => string;
  press: (code: string) => boolean;
  release: (code: string) => boolean;
  tap: (code: string, holdMs?: number) => Promise<boolean>;
  type: (text: string) => number;
  chat: (text: string) => number;
  teamChat: (text: string) => number;
};

const GAME_ARGS = [
  "Doom2DF",
  "--like-win",
  "--rw-dir",
  "/",
  "--con-stdout",
  "--no-fbo",
];

async function fetchBuffer(url: string, onChunk?: (n: number) => void): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url} (${res.status})`);
  if (!res.body || !onChunk) return res.arrayBuffer();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    onChunk(value.byteLength);
  }
  const out = new Uint8Array(received);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  return out.buffer;
}

export class Doom2DFEngine {
  private canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | WebGL2RenderingContext;
  private gles: GLES1;
  private wasi: WasiFs;
  private audio: WebAudio;
  private enet: ENetBridge;
  private exp: Exports | null = null;
  private raf = 0;
  private running = false;
  private held = new Set<string>();
  private injected: string[] = [];
  private agentHeld = new Set<string>();
  private keyDown: (e: KeyboardEvent) => void;
  private keyUp: (e: KeyboardEvent) => void;
  private blur: () => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const opts: WebGLContextAttributes = {
      alpha: false,
      antialias: false,
      depth: true,
      stencil: true,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    };
    const gl2 = canvas.getContext("webgl2", opts);
    const gl = gl2 ?? canvas.getContext("webgl", opts);
    if (!gl) throw new Error("WebGL is not available");
    this.gl = gl;
    this.wasi = new WasiFs(GAME_ARGS, ["HOME=/", "USER=doom2d"]);
    this.gles = new GLES1(gl, () => this.exp!.memory);
    this.audio = new WebAudio();
    this.enet = new ENetBridge(() => this.exp!.memory);
    this.wasi.attach(() => this.exp!.memory);
    this.audio.attach(() => this.exp!.memory);
    this.enet.attach(() => this.exp!.memory);

    this.keyDown = (e) => {
      if (e.repeat) return;
      if (e.code === "Slash" || e.code === "Quote" || e.code === "Space") e.preventDefault();
      this.press(e.code, true);
      if (e.key.length === 1) this.char(e.key);
      else if (e.key === "Enter") this.char("\r");
      else if (e.key === "Backspace") this.char("\b");
    };
    this.keyUp = (e) => this.press(e.code, false);
    this.blur = () => this.releaseAll();
  }

  get logs(): string[] {
    return this.wasi.logs;
  }

  async load(onProgress: (p: LoadProgress) => void): Promise<void> {
    onProgress({ loaded: 0, total: 1, label: "Reading pack list" });
    const man = (await (await fetch("/game/manifest.json")).json()) as Manifest;
    const wasmUrl = "/game/Doom2DF.wasm?v=join3";
    const wasmSize = 8_600_000;
    const fileTotal = man.files.reduce((s, f) => s + Math.max(f.size, 1), 0);
    const total = fileTotal + wasmSize;
    let loaded = 0;
    const bump = (n: number, label: string) => {
      loaded += n;
      onProgress({ loaded: Math.min(loaded, total), total, label });
    };

    this.wasi.ensureDir("/data");
    this.wasi.ensureDir("/data/models");
    this.wasi.ensureDir("/data/saves");
    this.wasi.ensureDir("/data/cache");
    this.wasi.ensureDir("/data/lang");
    this.wasi.ensureDir("/maps");
    this.wasi.ensureDir("/maps/megawads");
    this.wasi.ensureDir("/maps/downloads");
    this.wasi.ensureDir("/wads");
    this.wasi.ensureDir("/wads/downloads");
    this.wasi.ensureDir("/logs");
    this.wasi.ensureDir("/screenshots");
    this.wasi.ensureDir("/stats");

    const queue = [...man.files];
    const runWorker = async () => {
      while (queue.length) {
        const file = queue.shift()!;
        const url = "/game/" + file.path;
        try {
          const buf = await fetchBuffer(url, (n) => bump(n, file.path));
          this.wasi.putFile("/" + file.path.replace(/\\/g, "/"), new Uint8Array(buf));
          if (file.size === 0) bump(1, file.path);
        } catch (err) {
          console.warn("skip", file.path, err);
          bump(Math.max(file.size, 1), file.path);
        }
      }
    };
    const jobs = Array.from({ length: 6 }, () => runWorker());
    const wasmBufP = fetchBuffer(wasmUrl, (n) => bump(n, "Doom2DF.wasm"));
    const [wasmBuf] = await Promise.all([wasmBufP, ...jobs]);
    onProgress({ loaded: total, total, label: "Starting engine" });

    const lastCalls: string[] = [];
    const wrapNs = (ns: string, obj: WebAssembly.ModuleImports, i64Returns: Set<string>) => {
      const out: WebAssembly.ModuleImports = {};
      for (const [name, fn] of Object.entries(obj)) {
        if (typeof fn !== "function") {
          out[name] = fn;
          continue;
        }
        const f = fn as (...a: unknown[]) => unknown;
        out[name] = function wrapped(this: unknown, ...args: unknown[]) {
          lastCalls.push(ns + "." + name);
          if (lastCalls.length > 60) lastCalls.shift();
          let r: unknown;
          try {
            r = f(...args);
          } catch (err) {
            lastCalls.push("THROW " + (err instanceof Error ? err.message : String(err)));
            throw err;
          }
          if (i64Returns.has(name)) return typeof r === "bigint" ? r : BigInt(Number(r) || 0);
          if (ns === "wasi") {
            if (name === "proc_exit") return r;
            return Number(r ?? 0) | 0;
          }
          if (r === undefined || r === null) return r;
          if (typeof r === "boolean") return r ? 1 : 0;
          return r;
        };
      }
      return out;
    };

    const imports: WebAssembly.Imports = {
      wasi_snapshot_preview1: wrapNs("wasi", this.wasi.imports(), new Set()),
      gl: wrapNs("gl", this.gles.imports() as unknown as WebAssembly.ModuleImports, new Set()),
      web: wrapNs(
        "web",
        {
          now_ms: () => BigInt(Date.now()),
          log: (ptr: number) => {
            try {
              const h = new Uint8Array(this.exp!.memory.buffer);
              let i = ptr >>> 0;
              const chars: number[] = [];
              while (i < h.length && h[i] !== 0 && chars.length < 400) {
                chars.push(h[i]);
                i++;
              }
              const line = new TextDecoder("latin1").decode(Uint8Array.from(chars));
              this.wasi.logs.push("[web] " + line);
              while (this.wasi.logs.length > 400) this.wasi.logs.shift();
              console.info("[d2df]", line);
            } catch {
              /* ignore */
            }
          },
          set_size: (w: number, h: number) => {
            const cw = Math.max(320, w | 0);
            const ch = Math.max(240, h | 0);
            if (this.canvas.width !== cw || this.canvas.height !== ch) {
              this.canvas.width = cw;
              this.canvas.height = ch;
              this.gl.viewport(0, 0, cw, ch);
            }
          },
        },
        new Set(["now_ms"]),
      ),
      snd: wrapNs("snd", this.audio.imports() as unknown as WebAssembly.ModuleImports, new Set()),
      enet: wrapNs("enet", this.enet.imports() as unknown as WebAssembly.ModuleImports, new Set()),
    };

    const inst = await WebAssembly.instantiate(wasmBuf, imports);
    this.exp = inst.instance.exports as unknown as Exports;
    (this as unknown as { lastCalls: string[] }).lastCalls = lastCalls;
    try {
      this.exp._initialize();
    } catch (e) {
      if (!(e instanceof WasiExit) || e.code !== 0) {
        const extra = lastCalls.slice(-12).join(" ← ");
        throw new Error((e instanceof Error ? e.message : String(e)) + " @ " + extra);
      }
    }
  }

  async start() {
    if (!this.exp) throw new Error("Engine not loaded");
    await this.audio.unlock();
    try {
      this.exp.D2DF_Start();
    } catch (e) {
      const extra = ((this as unknown as { lastCalls?: string[] }).lastCalls ?? []).slice(-16).join(" ← ");
      if (e instanceof WasiExit) {
        throw new Error(
          `Engine exited (${e.code}). Last log:\n` + this.wasi.logs.slice(-12).join("\n") + "\n@" + extra,
        );
      }
      const msg = e instanceof Error ? e.message : String(e);
      throw new Error(msg + "\n" + this.wasi.logs.slice(-12).join("\n") + "\n@" + extra);
    }
    this.bindInput();
    this.running = true;
    const loop = () => {
      if (!this.running || !this.exp) return;
      try {
        this.exp.D2DF_Tick();
      } catch (e) {
        const extra = ((this as unknown as { lastCalls?: string[] }).lastCalls ?? []).slice(-16).join(" ← ");
        const msg = e instanceof Error ? e.message : String(e);
        (this as unknown as { lastTickError?: string }).lastTickError = msg + " @ " + extra;
        console.error("[d2df] tick", e, extra);
        // A single net/GL throw must not freeze the joined map.
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    this.installProbe();
    const ai = this.installAgentBridge();
    window.__d2df = {
      logs: () => this.wasi.logs.slice(),
      draws: () => this.gles.drawCalls,
      playerX: () => this.exp?.D2DF_PlayerX() ?? 0,
      audio: () => this.audio.stats,
      tex: () => this.gles.texStats,
      net: () => this.enet.snapshot(),
      lastError: () => (this as unknown as { lastTickError?: string }).lastTickError ?? "",
      lastCalls: () => ((this as unknown as { lastCalls?: string[] }).lastCalls ?? []).slice(-24),
      running: () => this.running,
      ai,
    };
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.unbindInput();
    if (typeof window !== "undefined" && window.__controlsTest) delete window.__controlsTest;
    if (typeof window !== "undefined" && window.__d2df) delete window.__d2df.ai;
  }

  resize(w: number, h: number) {
    this.exp?.D2DF_Resize(Math.max(320, w | 0), Math.max(240, h | 0));
  }

  setTouch(code: string, down: boolean) {
    this.press(code, down);
  }

  private press(code: string, down: boolean) {
    if (!this.exp) return;
    const ik = codeToIk(code);
    if (!ik) return;
    if (down) this.held.add(code);
    else this.held.delete(code);
    this.exp.D2DF_Key(ik, down ? 1 : 0);
  }

  private typeText(text: string): number {
    const input = text.slice(0, 240);
    let count = 0;
    for (const ch of input) {
      const code = ch.charCodeAt(0);
      if (code > 0 && code < 256) {
        this.exp?.D2DF_Char(code);
        count++;
      }
    }
    return count;
  }

  private installAgentBridge(): D2DFAgentBridge {
    const snapshot = (logLimit = 12): D2DFAgentSnapshot => ({
      running: this.running,
      player: {
        x: this.exp?.D2DF_PlayerX() ?? 0,
        velX: this.exp?.D2DF_PlayerVelX() ?? 0,
      },
      input: { held: [...this.held, ...this.agentHeld].filter((code, i, all) => all.indexOf(code) === i) },
      network: this.enet.snapshot(),
      logs: this.wasi.logs.slice(-Math.max(0, Math.min(40, logLimit))),
      lastError: (this as unknown as { lastTickError?: string }).lastTickError ?? "",
    });
    const observe = (logLimit = 12) => {
      const state = snapshot(logLimit);
      return [
        `running=${state.running}`,
        `player.x=${Math.round(state.player.x)} player.velX=${Math.round(state.player.velX)}`,
        `held=${state.input.held.join(",") || "none"}`,
        `net hosts=${state.network.hosts} events=${state.network.events} datagrams=${state.network.datagrams}`,
        `net channelCount=${state.network.channelCount} lastSendCh=${state.network.lastSendCh} lastSendOk=${state.network.lastSendOk}`,
        `error=${state.lastError || "none"}`,
        ...state.logs.map((line) => `log=${line}`),
      ].join("\n");
    };
    const press = (code: string) => {
      if (!codeToIk(code)) return false;
      this.agentHeld.add(code);
      this.press(code, true);
      return true;
    };
    const release = (code: string) => {
      if (!codeToIk(code)) return false;
      this.agentHeld.delete(code);
      this.press(code, false);
      return true;
    };
    const tap = async (code: string, holdMs = 80) => {
      if (!press(code)) return false;
      await new Promise((resolve) => window.setTimeout(resolve, Math.max(0, Math.min(2000, holdMs))));
      release(code);
      return true;
    };
    const type = (text: string) => this.typeText(text);
    const chat = (text: string) => {
      if (!press("KeyT")) return 0;
      release("KeyT");
      const count = type(text);
      this.char("\r");
      return count;
    };
    const teamChat = (text: string) => {
      if (!press("KeyY")) return 0;
      release("KeyY");
      const count = type(text);
      this.char("\r");
      return count;
    };
    return { snapshot, observe, press, release, tap, type, chat, teamChat };
  }

  private char(ch: string) {
    if (!this.exp) return;
    const c = ch.charCodeAt(0);
    if (c > 0 && c < 256) this.exp.D2DF_Char(c);
  }

  private releaseAll() {
    if (!this.exp) return;
    for (const c of [...this.held]) this.press(c, false);
    for (const c of this.injected) {
      const ik = codeToIk(c);
      if (ik) this.exp.D2DF_Key(ik, 0);
    }
    for (const c of this.agentHeld) {
      const ik = codeToIk(c);
      if (ik) this.exp.D2DF_Key(ik, 0);
    }
    this.agentHeld.clear();
    this.injected = [];
  }

  private bindInput() {
    window.addEventListener("keydown", this.keyDown);
    window.addEventListener("keyup", this.keyUp);
    window.addEventListener("blur", this.blur);
  }

  private unbindInput() {
    window.removeEventListener("keydown", this.keyDown);
    window.removeEventListener("keyup", this.keyUp);
    window.removeEventListener("blur", this.blur);
    this.releaseAll();
  }

  private installProbe() {
    window.__controlsTest = {
      getX: () => this.exp?.D2DF_PlayerX() ?? 0,
      getVelX: () => this.exp?.D2DF_PlayerVelX() ?? 0,
      getSpeed: () => Math.abs(this.exp?.D2DF_PlayerVelX() ?? 0),
      // 2D platformer: A decreases X. Probe yaw is −X so A increases yaw (controls §5c).
      getYaw: () => -(this.exp?.D2DF_PlayerX() ?? 0),
      setKeys: (codes: string[]) => {
        if (!this.exp) return;
        for (const c of this.injected) {
          const ik = codeToIk(c);
          if (ik) this.exp.D2DF_Key(ik, 0);
        }
        this.injected = [...codes];
        for (const c of this.injected) {
          const ik = codeToIk(c);
          if (ik) this.exp.D2DF_Key(ik, 1);
        }
      },
    };
  }
}
