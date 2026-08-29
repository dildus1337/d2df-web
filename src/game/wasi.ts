/** Minimal WASI preview1 + in-memory FS for Doom2D Forever (wasm32-wasip1). */

export const ERRNO = {
  SUCCESS: 0,
  BADF: 8,
  EXIST: 20,
  INVAL: 28,
  ISDIR: 31,
  NOENT: 44,
  NOSYS: 52,
  NOTDIR: 54,
  NOTEMPTY: 55,
  NOTCAPABLE: 76,
} as const;

const FILETYPE = { UNKNOWN: 0, DIRECTORY: 3, REGULAR: 4 } as const;
const PREOPEN_DIR = 0;
const OFLAGS_CREAT = 1;
const OFLAGS_DIRECTORY = 2;
const OFLAGS_EXCL = 4;
const OFLAGS_TRUNC = 8;
const RIGHTS_ALL = 0x1ffffffffn;

export class WasiExit extends Error {
  constructor(public readonly code: number) {
    super(`WASI proc_exit(${code})`);
    this.name = "WasiExit";
  }
}

type DirNode = { kind: "dir"; name: string; children: Map<string, FsNode>; ino: number };
type FileNode = { kind: "file"; name: string; data: Uint8Array; ino: number };
type FsNode = DirNode | FileNode;

type OpenFd =
  | { kind: "stdio"; which: "in" | "out" | "err" }
  | { kind: "dir"; node: DirNode; path: string }
  | { kind: "file"; node: FileNode; path: string; pos: number };

function nowNs(): bigint {
  return BigInt(Date.now()) * 1_000_000n;
}

function toInt(v: number | bigint): number {
  if (typeof v === "bigint") return Number(v);
  return v | 0;
}

function toBig(v: number | bigint): bigint {
  return typeof v === "bigint" ? v : BigInt(v);
}

export class WasiFs {
  private root: DirNode;
  private ino = 2;
  private fds = new Map<number, OpenFd>();
  private nextFd = 4;
  private args: string[];
  private env: string[];
  logs: string[] = [];
  private mem!: () => WebAssembly.Memory;
  private stdoutBuf = "";

  constructor(args: string[], env: string[] = []) {
    this.args = args;
    this.env = env;
    this.root = { kind: "dir", name: "", children: new Map(), ino: 1 };
    this.fds.set(0, { kind: "stdio", which: "in" });
    this.fds.set(1, { kind: "stdio", which: "out" });
    this.fds.set(2, { kind: "stdio", which: "err" });
    this.fds.set(3, { kind: "dir", node: this.root, path: "/" });
  }

  attach(mem: () => WebAssembly.Memory) {
    this.mem = mem;
  }

  putFile(path: string, data: Uint8Array) {
    const parts = this.split(path);
    const name = parts.pop();
    if (!name) return;
    let dir = this.root;
    for (const p of parts) {
      dir = this.mkdirChild(dir, p);
    }
    const existing = this.lookupChild(dir, name);
    if (existing && existing.kind === "file") {
      existing.data = data;
      return;
    }
    dir.children.set(name.toLowerCase(), {
      kind: "file",
      name,
      data,
      ino: this.ino++,
    });
  }

  ensureDir(path: string) {
    let dir = this.root;
    for (const p of this.split(path)) {
      dir = this.mkdirChild(dir, p);
    }
    return dir;
  }

  private mkdirChild(dir: DirNode, name: string): DirNode {
    const key = name.toLowerCase();
    const cur = dir.children.get(key);
    if (cur) {
      if (cur.kind !== "dir") throw new Error(`${name} is a file`);
      return cur;
    }
    const n: DirNode = { kind: "dir", name, children: new Map(), ino: this.ino++ };
    dir.children.set(key, n);
    return n;
  }

  private lookupChild(dir: DirNode, name: string): FsNode | undefined {
    return dir.children.get(name.toLowerCase());
  }

  private split(path: string): string[] {
    return path.split(/[/\\]+/).filter((p) => p && p !== ".");
  }

  private resolve(base: string, rel: string): string {
    let r = rel.replace(/\\/g, "/");
    if (r.startsWith("/")) {
      return this.normalize(r);
    }
    const b = base === "/" ? "" : base.replace(/\/+$/, "");
    return this.normalize(`${b}/${r}`);
  }

  private normalize(path: string): string {
    const parts: string[] = [];
    for (const p of path.split("/")) {
      if (!p || p === ".") continue;
      if (p === "..") {
        parts.pop();
        continue;
      }
      parts.push(p);
    }
    return "/" + parts.join("/");
  }

  private walk(abs: string): FsNode | undefined {
    if (abs === "/") return this.root;
    let node: FsNode = this.root;
    for (const p of this.split(abs)) {
      if (node.kind !== "dir") return undefined;
      const next = this.lookupChild(node, p);
      if (!next) return undefined;
      node = next;
    }
    return node;
  }

  private dv(): DataView {
    return new DataView(this.mem().buffer);
  }

  private heap(): Uint8Array {
    return new Uint8Array(this.mem().buffer);
  }

  private readStr(ptr: number, len: number): string {
    return new TextDecoder("latin1").decode(this.heap().subarray(ptr, ptr + len));
  }

  private setU8(ptr: number, v: number) {
    this.heap()[ptr] = v & 0xff;
  }

  private setU16(ptr: number, v: number) {
    this.dv().setUint16(ptr, v & 0xffff, true);
  }

  private setU32(ptr: number, v: number) {
    this.dv().setUint32(ptr, v >>> 0, true);
  }

  private setU64(ptr: number, v: bigint | number) {
    this.dv().setBigUint64(ptr, toBig(v), true);
  }

  private getU32(ptr: number): number {
    return this.dv().getUint32(ptr, true);
  }

  private writeFilestat(ptr: number, node: FsNode) {
    const size = node.kind === "file" ? node.data.byteLength : 0;
    const ns = nowNs();
    this.setU64(ptr + 0, 1n); // dev
    this.setU64(ptr + 8, BigInt(node.ino));
    this.setU8(ptr + 16, node.kind === "dir" ? FILETYPE.DIRECTORY : FILETYPE.REGULAR);
    this.setU64(ptr + 24, 1n); // nlink
    this.setU64(ptr + 32, BigInt(size));
    this.setU64(ptr + 40, ns);
    this.setU64(ptr + 48, ns);
    this.setU64(ptr + 56, ns);
  }

  private writeFdstat(ptr: number, filetype: number) {
    this.setU8(ptr + 0, filetype);
    this.setU16(ptr + 2, 0);
    this.setU64(ptr + 8, RIGHTS_ALL);
    this.setU64(ptr + 16, RIGHTS_ALL);
  }

  private allocFd(fd: OpenFd): number {
    const n = this.nextFd++;
    this.fds.set(n, fd);
    return n;
  }

  imports(): WebAssembly.ModuleImports {
    const s = this;
    return {
      args_sizes_get: (argcPtr: number, bufPtr: number) => {
        let size = 0;
        for (const a of s.args) size += a.length + 1;
        s.setU32(argcPtr, s.args.length);
        s.setU32(bufPtr, size);
        return ERRNO.SUCCESS;
      },
      args_get: (argvPtr: number, bufPtr: number) => {
        const heap = s.heap();
        let p = bufPtr;
        for (let i = 0; i < s.args.length; i++) {
          s.setU32(argvPtr + i * 4, p);
          const bytes = new TextEncoder().encode(s.args[i]!);
          heap.set(bytes, p);
          p += bytes.length;
          heap[p++] = 0;
        }
        return ERRNO.SUCCESS;
      },
      environ_sizes_get: (countPtr: number, bufPtr: number) => {
        let size = 0;
        for (const e of s.env) size += e.length + 1;
        s.setU32(countPtr, s.env.length);
        s.setU32(bufPtr, size);
        return ERRNO.SUCCESS;
      },
      environ_get: (envPtr: number, bufPtr: number) => {
        const heap = s.heap();
        let p = bufPtr;
        for (let i = 0; i < s.env.length; i++) {
          s.setU32(envPtr + i * 4, p);
          const bytes = new TextEncoder().encode(s.env[i]!);
          heap.set(bytes, p);
          p += bytes.length;
          heap[p++] = 0;
        }
        return ERRNO.SUCCESS;
      },
      clock_time_get: (id: number, _prec: number | bigint, timePtr: number) => {
        if (id === 0) s.setU64(timePtr, nowNs());
        else s.setU64(timePtr, BigInt(Math.floor(performance.now() * 1e6)));
        return ERRNO.SUCCESS;
      },
      random_get: (ptr: number, len: number) => {
        crypto.getRandomValues(s.heap().subarray(ptr, ptr + toInt(len)));
        return ERRNO.SUCCESS;
      },
      proc_exit: (code: number) => {
        throw new WasiExit(toInt(code));
      },
      fd_prestat_get: (fd: number, ptr: number) => {
        const h = s.fds.get(fd);
        if (!h || h.kind !== "dir" || fd !== 3) return ERRNO.BADF;
        s.setU8(ptr + 0, PREOPEN_DIR);
        s.setU32(ptr + 4, 1); // "/"
        return ERRNO.SUCCESS;
      },
      fd_prestat_dir_name: (fd: number, ptr: number, len: number) => {
        const h = s.fds.get(fd);
        if (!h || h.kind !== "dir" || fd !== 3) return ERRNO.BADF;
        if (toInt(len) < 1) return ERRNO.INVAL;
        s.heap()[ptr] = 0x2f; // '/'
        return ERRNO.SUCCESS;
      },
      fd_close: (fd: number) => {
        if (fd < 4) return ERRNO.SUCCESS;
        if (!s.fds.has(fd)) return ERRNO.BADF;
        s.fds.delete(fd);
        return ERRNO.SUCCESS;
      },
      fd_fdstat_get: (fd: number, ptr: number) => {
        const h = s.fds.get(fd);
        if (!h) return ERRNO.BADF;
        if (h.kind === "stdio") s.writeFdstat(ptr, 2);
        else if (h.kind === "dir") s.writeFdstat(ptr, FILETYPE.DIRECTORY);
        else s.writeFdstat(ptr, FILETYPE.REGULAR);
        return ERRNO.SUCCESS;
      },
      fd_filestat_get: (fd: number, ptr: number) => {
        const h = s.fds.get(fd);
        if (!h) return ERRNO.BADF;
        if (h.kind === "stdio") {
          s.writeFilestat(ptr, { kind: "file", name: "", data: new Uint8Array(), ino: 0 });
          return ERRNO.SUCCESS;
        }
        s.writeFilestat(ptr, h.node);
        return ERRNO.SUCCESS;
      },
      fd_filestat_set_size: (fd: number, size: number | bigint) => {
        const h = s.fds.get(fd);
        if (!h || h.kind !== "file") return ERRNO.BADF;
        const n = Number(toBig(size));
        const next = new Uint8Array(n);
        next.set(h.node.data.subarray(0, Math.min(n, h.node.data.length)));
        h.node.data = next;
        return ERRNO.SUCCESS;
      },
      fd_filestat_set_times: () => ERRNO.SUCCESS,
      fd_tell: (fd: number, ptr: number) => {
        const h = s.fds.get(fd);
        if (!h || h.kind !== "file") return ERRNO.BADF;
        s.setU64(ptr, BigInt(h.pos));
        return ERRNO.SUCCESS;
      },
      fd_seek: (fd: number, offset: number | bigint, whence: number, newPtr: number) => {
        const h = s.fds.get(fd);
        if (!h) return ERRNO.BADF;
        if (h.kind !== "file") return ERRNO.ISDIR;
        const off = Number(toBig(offset));
        let pos = h.pos;
        if (whence === 0) pos = off;
        else if (whence === 1) pos = h.pos + off;
        else pos = h.node.data.length + off;
        if (pos < 0) pos = 0;
        h.pos = pos;
        s.setU64(newPtr, BigInt(pos));
        return ERRNO.SUCCESS;
      },
      fd_read: (fd: number, iovs: number, iovsLen: number, nreadPtr: number) => {
        const h = s.fds.get(fd);
        if (!h) return ERRNO.BADF;
        if (h.kind === "dir") return ERRNO.ISDIR;
        if (h.kind === "stdio") {
          s.setU32(nreadPtr, 0);
          return ERRNO.SUCCESS;
        }
        const heap = s.heap();
        let got = 0;
        for (let i = 0; i < iovsLen; i++) {
          const buf = s.getU32(iovs + i * 8);
          const len = s.getU32(iovs + i * 8 + 4);
          const take = Math.min(len, h.node.data.length - h.pos);
          if (take <= 0) break;
          heap.set(h.node.data.subarray(h.pos, h.pos + take), buf);
          h.pos += take;
          got += take;
        }
        s.setU32(nreadPtr, got);
        return ERRNO.SUCCESS;
      },
      fd_write: (fd: number, iovs: number, iovsLen: number, nwrittenPtr: number) => {
        const h = s.fds.get(fd);
        if (!h) return ERRNO.BADF;
        const heap = s.heap();
        let wrote = 0;
        const chunks: Uint8Array[] = [];
        for (let i = 0; i < iovsLen; i++) {
          const buf = s.getU32(iovs + i * 8);
          const len = s.getU32(iovs + i * 8 + 4);
          chunks.push(heap.slice(buf, buf + len));
          wrote += len;
        }
        if (h.kind === "stdio") {
          const text = new TextDecoder("latin1").decode(
            chunks.length === 1 ? chunks[0] : concat(chunks),
          );
          s.stdoutBuf += text;
          let nl: number;
          while ((nl = s.stdoutBuf.indexOf("\n")) >= 0) {
            const line = s.stdoutBuf.slice(0, nl).replace(/\r$/, "");
            s.stdoutBuf = s.stdoutBuf.slice(nl + 1);
            s.logs.push(line);
            if (s.logs.length > 400) s.logs.shift();
            console.info("[d2df]", line);
          }
        } else if (h.kind === "file") {
          const payload = concat(chunks);
          const end = h.pos + payload.length;
          if (end > h.node.data.length) {
            const next = new Uint8Array(end);
            next.set(h.node.data);
            h.node.data = next;
          }
          h.node.data.set(payload, h.pos);
          h.pos = end;
        } else {
          return ERRNO.ISDIR;
        }
        s.setU32(nwrittenPtr, wrote);
        return ERRNO.SUCCESS;
      },
      fd_readdir: (
        fd: number,
        bufPtr: number,
        bufLen: number,
        cookie: number | bigint,
        usedPtr: number,
      ) => {
        const h = s.fds.get(fd);
        if (!h || h.kind !== "dir") return ERRNO.NOTDIR;
        const entries: { name: string; type: number; ino: number }[] = [
          { name: ".", type: FILETYPE.DIRECTORY, ino: h.node.ino },
          { name: "..", type: FILETYPE.DIRECTORY, ino: h.node.ino },
        ];
        for (const child of h.node.children.values()) {
          entries.push({
            name: child.name.toLowerCase(),
            type: child.kind === "dir" ? FILETYPE.DIRECTORY : FILETYPE.REGULAR,
            ino: child.ino,
          });
        }
        let idx = Number(toBig(cookie));
        if (idx < 0) idx = 0;
        let used = 0;
        const dv = s.dv();
        const heap = s.heap();
        while (idx < entries.length) {
          const e = entries[idx]!;
          const nameBytes = new TextEncoder().encode(e.name);
          const need = 24 + nameBytes.length;
          if (used + need > bufLen) break;
          const p = bufPtr + used;
          dv.setBigUint64(p + 0, BigInt(idx + 1), true);
          dv.setBigUint64(p + 8, BigInt(e.ino), true);
          dv.setUint32(p + 16, nameBytes.length, true);
          heap[p + 20] = e.type;
          heap.set(nameBytes, p + 24);
          used += need;
          idx++;
        }
        s.setU32(usedPtr, used);
        return ERRNO.SUCCESS;
      },
      path_open: (
        fd: number,
        _dirflags: number,
        pathPtr: number,
        pathLen: number,
        oflags: number,
        _rb: number | bigint,
        _ri: number | bigint,
        _fdflags: number,
        openedPtr: number,
      ) => {
        const h = s.fds.get(fd);
        if (!h || (h.kind !== "dir" && h.kind !== "stdio")) return ERRNO.NOTDIR;
        const base = h.kind === "dir" ? h.path : "/";
        let rel = s.readStr(pathPtr, pathLen);
        if (rel === "") rel = ".";
        const abs = s.resolve(base, rel);
        let node = s.walk(abs);
        const creat = (oflags & OFLAGS_CREAT) !== 0;
        const dirOnly = (oflags & OFLAGS_DIRECTORY) !== 0;
        const excl = (oflags & OFLAGS_EXCL) !== 0;
        const trunc = (oflags & OFLAGS_TRUNC) !== 0;
        if (!node) {
          if (!creat) {
            if (abs.includes("game") || abs.includes("WAD") || abs.includes("wad")) {
              console.warn("[wasi] NOENT", abs);
            }
            return ERRNO.NOENT;
          }
          if (dirOnly) {
            s.ensureDir(abs);
            node = s.walk(abs);
          } else {
            s.putFile(abs, new Uint8Array());
            node = s.walk(abs);
          }
        } else if (excl && creat) {
          return ERRNO.EXIST;
        }
        if (!node) return ERRNO.NOENT;
        if (dirOnly && node.kind !== "dir") return ERRNO.NOTDIR;
        if (node.kind === "dir") {
          if (trunc || (creat && !dirOnly && (oflags & OFLAGS_DIRECTORY) === 0 && oflags === OFLAGS_CREAT)) {
            /* opening a dir as a file */
          }
          const nfd = s.allocFd({ kind: "dir", node, path: abs });
          s.setU32(openedPtr, nfd);
          return ERRNO.SUCCESS;
        }
        if (dirOnly) return ERRNO.NOTDIR;
        if (trunc) node.data = new Uint8Array();
        const nfd = s.allocFd({ kind: "file", node, path: abs, pos: 0 });
        s.setU32(openedPtr, nfd);
        return ERRNO.SUCCESS;
      },
      path_filestat_get: (
        fd: number,
        _flags: number,
        pathPtr: number,
        pathLen: number,
        buf: number,
      ) => {
        try {
          const h = s.fds.get(fd);
          if (!h || h.kind !== "dir") return ERRNO.NOTDIR;
          let rel = s.readStr(pathPtr, pathLen);
          if (rel === "") rel = ".";
          const abs = s.resolve(h.path, rel);
          const node = s.walk(abs);
          if (!node) return ERRNO.NOENT;
          s.writeFilestat(buf, node);
          return ERRNO.SUCCESS;
        } catch (e) {
          console.error("[wasi] path_filestat_get", e);
          return ERRNO.INVAL;
        }
      },
      path_filestat_set_times: () => ERRNO.SUCCESS,
      path_create_directory: (fd: number, pathPtr: number, pathLen: number) => {
        const h = s.fds.get(fd);
        if (!h || h.kind !== "dir") return ERRNO.NOTDIR;
        const abs = s.resolve(h.path, s.readStr(pathPtr, pathLen));
        if (s.walk(abs)) return ERRNO.EXIST;
        s.ensureDir(abs);
        return ERRNO.SUCCESS;
      },
      path_remove_directory: (fd: number, pathPtr: number, pathLen: number) => {
        const h = s.fds.get(fd);
        if (!h || h.kind !== "dir") return ERRNO.NOTDIR;
        const abs = s.resolve(h.path, s.readStr(pathPtr, pathLen));
        const node = s.walk(abs);
        if (!node) return ERRNO.NOENT;
        if (node.kind !== "dir") return ERRNO.NOTDIR;
        if (node.children.size) return ERRNO.NOTEMPTY;
        return s.unlink(abs);
      },
      path_unlink_file: (fd: number, pathPtr: number, pathLen: number) => {
        const h = s.fds.get(fd);
        if (!h || h.kind !== "dir") return ERRNO.NOTDIR;
        return s.unlink(s.resolve(h.path, s.readStr(pathPtr, pathLen)));
      },
      path_rename: (
        fd: number,
        oldPtr: number,
        oldLen: number,
        newFd: number,
        newPtr: number,
        newLen: number,
      ) => {
        const a = s.fds.get(fd);
        const b = s.fds.get(newFd);
        if (!a || a.kind !== "dir" || !b || b.kind !== "dir") return ERRNO.NOTDIR;
        const oldAbs = s.resolve(a.path, s.readStr(oldPtr, oldLen));
        const newAbs = s.resolve(b.path, s.readStr(newPtr, newLen));
        const node = s.walk(oldAbs);
        if (!node) return ERRNO.NOENT;
        const parentOld = s.walk(parentOf(oldAbs));
        const parentNew = s.ensureDir(parentOf(newAbs));
        if (!parentOld || parentOld.kind !== "dir") return ERRNO.NOENT;
        const oldName = nameOf(oldAbs);
        const newName = nameOf(newAbs);
        parentOld.children.delete(oldName.toLowerCase());
        node.name = newName;
        parentNew.children.set(newName.toLowerCase(), node);
        return ERRNO.SUCCESS;
      },
      path_readlink: (_fd: number, _p: number, _pl: number, _b: number, _bl: number, used: number) => {
        s.setU32(used, 0);
        return ERRNO.INVAL;
      },
      poll_oneoff: (inPtr: number, outPtr: number, nsub: number, nevPtr: number) => {
        const n = toInt(nsub);
        for (let i = 0; i < n; i++) {
          const user = s.dv().getBigUint64(inPtr + i * 48, true);
          const tag = s.heap()[inPtr + i * 48 + 8] ?? 0;
          const p = outPtr + i * 32;
          s.setU64(p + 0, user);
          s.setU16(p + 8, 0);
          s.setU8(p + 10, tag);
          s.setU64(p + 16, 0n);
        }
        s.setU32(nevPtr, n);
        return ERRNO.SUCCESS;
      },
    };
  }

  private unlink(abs: string): number {
    if (abs === "/") return ERRNO.INVAL;
    const parent = this.walk(parentOf(abs));
    if (!parent || parent.kind !== "dir") return ERRNO.NOENT;
    const key = nameOf(abs).toLowerCase();
    if (!parent.children.has(key)) return ERRNO.NOENT;
    parent.children.delete(key);
    return ERRNO.SUCCESS;
  }
}

function concat(chunks: Uint8Array[]): Uint8Array {
  let n = 0;
  for (const c of chunks) n += c.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

function parentOf(p: string): string {
  const i = p.lastIndexOf("/");
  if (i <= 0) return "/";
  return p.slice(0, i);
}

function nameOf(p: string): string {
  const i = p.lastIndexOf("/");
  return i < 0 ? p : p.slice(i + 1);
}
