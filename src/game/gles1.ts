/**
 * GLES 1.1 fixed-function layer on WebGL, matching Doom2D Forever's noGLWEB imports.
 */

type Attr = {
  size: number;
  type: number;
  stride: number;
  ptr: number;
  enabled: boolean;
};

const GL_FLOAT = 0x1406;
const GL_VIEWPORT = 0x0ba2;
const GL_SCISSOR_BOX = 0x0c10;
const GL_TEXTURE_2D = 0x0de1;
const GL_BLEND = 0x0be2;
const GL_SCISSOR_TEST = 0x0c11;
const GL_DEPTH_TEST = 0x0b71;
const GL_ALPHA_TEST = 0x0bc0;
const GL_STENCIL_TEST = 0x0b90;
const GL_GREATER = 0x0204;
const GL_GEQUAL = 0x0206;
const GL_ALWAYS = 0x0207;
const GL_NOTEQUAL = 0x0205;
const GL_FRAMEBUFFER_COMPLETE = 0x8cd5;
const GL_COLOR_BUFFER_BIT = 0x00004000;
const GL_STENCIL_BUFFER_BIT = 0x00000400;
const GL_UNSIGNED_BYTE = 0x1401;
const GL_RGB = 0x1907;
const GL_RGBA = 0x1908;
const GL_CLAMP = 0x2900;
const GL_REPEAT = 0x2901;
const GL_CLAMP_TO_EDGE = 0x812f;
const GL_MIRRORED_REPEAT = 0x8370;
const GL_NEAREST = 0x2600;
const GL_LINEAR = 0x2601;
const GL_TEXTURE_WRAP_S = 0x2802;
const GL_TEXTURE_WRAP_T = 0x2803;
const GL_TEXTURE_MIN_FILTER = 0x2801;
const GL_TEXTURE_MAG_FILTER = 0x2800;

function ident(): Float32Array {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

function mul(a: Float32Array, b: Float32Array): Float32Array {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return o;
}

export class GLES1 {
  gl: WebGLRenderingContext | WebGL2RenderingContext;
  private mem: () => WebAssembly.Memory;
  private prog: WebGLProgram;
  private locPos: number;
  private locColor: number;
  private locUv: number;
  private uMvp: WebGLUniformLocation;
  private uTex: WebGLUniformLocation;
  private uUseTex: WebGLUniformLocation;
  private uAlphaRef: WebGLUniformLocation;
  private uAlphaFunc: WebGLUniformLocation;
  private uPointSize: WebGLUniformLocation;
  private bufPos: WebGLBuffer;
  private bufColor: WebGLBuffer;
  private bufUv: WebGLBuffer;
  private isWebGL2: boolean;
  private defaultWrap: number;

  private mv = ident();
  private proj = ident();
  private mvStack: Float32Array[] = [];
  private projStack: Float32Array[] = [];
  private mode = 0x1700; // MODELVIEW
  private color = [1, 1, 1, 1];
  private vertex: Attr = { size: 2, type: GL_FLOAT, stride: 0, ptr: 0, enabled: false };
  private colorA: Attr = { size: 4, type: GL_FLOAT, stride: 0, ptr: 0, enabled: false };
  private texA: Attr = { size: 2, type: GL_FLOAT, stride: 0, ptr: 0, enabled: false };
  private texEnabled = false;
  private textures = new Map<number, WebGLTexture | null>();
  private nextTex = 1;
  private boundTex = 0;
  private alphaFunc = GL_ALWAYS;
  private alphaRef = 0;
  private alphaTest = false;
  private pointSize = 1;
  private vp = [0, 0, 640, 480];
  private scissor = [0, 0, 640, 480];
  private nextFbo = 1;
  private nextRbo = 1;

  drawCalls = 0;
  texStats = { uploads: 0, keyed: 0, errors: 0, lastError: 0 };

  constructor(gl: WebGLRenderingContext | WebGL2RenderingContext, mem: () => WebAssembly.Memory) {
    this.gl = gl;
    this.mem = mem;
    this.isWebGL2 =
      "texStorage2D" in gl ||
      (typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext);
    // Desktop OpenGL 1.x defaults to REPEAT. WebGL defaults to CLAMP_TO_EDGE, which
    // breaks e_DrawFill tiling (integer UVs > 1). REPEAT is legal for NPOT on WebGL2;
    // WebGL1 NPOT + REPEAT is incomplete → black, so clamp there.
    this.defaultWrap = this.isWebGL2 ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    if ("UNPACK_PREMULTIPLY_ALPHA_WEBGL" in gl) {
      gl.pixelStorei((gl as WebGLRenderingContext).UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    }
    const vs = gl.createShader(gl.VERTEX_SHADER)!;
    gl.shaderSource(
      vs,
      `
      attribute vec2 a_pos;
      attribute vec4 a_color;
      attribute vec2 a_uv;
      uniform mat4 u_mvp;
      uniform float u_pointSize;
      varying vec4 v_color;
      varying vec2 v_uv;
      void main() {
        gl_Position = u_mvp * vec4(a_pos, 0.0, 1.0);
        v_color = a_color;
        v_uv = a_uv;
        gl_PointSize = u_pointSize;
      }`,
    );
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      throw new Error("GLES1 vs: " + gl.getShaderInfoLog(vs));
    }
    const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
    gl.shaderSource(
      fs,
      `
      precision mediump float;
      precision mediump int;
      varying vec4 v_color;
      varying vec2 v_uv;
      uniform sampler2D u_tex;
      uniform float u_useTex;
      uniform float u_alphaRef;
      uniform int u_alphaFunc;
      void main() {
        vec4 c = v_color;
        if (u_useTex > 0.5) {
          vec4 t = texture2D(u_tex, v_uv);
          // Doom2D color key (opaque magenta). Desktop GL never did this in
          // the shader, but 24-bit TGA leftovers still use it, and a WASM
          // upload that drops alpha would otherwise paint magenta blobs.
          if (t.r > 0.99 && t.g < 0.02 && t.b > 0.99) discard;
          c *= t;
        }
        if (u_alphaFunc == 1) { if (c.a <= u_alphaRef) discard; }
        else if (u_alphaFunc == 2) { if (c.a < u_alphaRef) discard; }
        else if (u_alphaFunc == 3) { if (c.a == u_alphaRef) discard; }
        gl_FragColor = c;
      }`,
    );
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      throw new Error("GLES1 fs: " + gl.getShaderInfoLog(fs));
    }
    const p = gl.createProgram()!;
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.bindAttribLocation(p, 0, "a_pos");
    gl.bindAttribLocation(p, 1, "a_color");
    gl.bindAttribLocation(p, 2, "a_uv");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error("GLES1 shader: " + gl.getProgramInfoLog(p));
    }
    this.prog = p;
    this.locPos = 0;
    this.locColor = 1;
    this.locUv = 2;
    this.uMvp = gl.getUniformLocation(p, "u_mvp")!;
    this.uTex = gl.getUniformLocation(p, "u_tex")!;
    this.uUseTex = gl.getUniformLocation(p, "u_useTex")!;
    this.uAlphaRef = gl.getUniformLocation(p, "u_alphaRef")!;
    this.uAlphaFunc = gl.getUniformLocation(p, "u_alphaFunc")!;
    this.uPointSize = gl.getUniformLocation(p, "u_pointSize")!;
    this.bufPos = gl.createBuffer()!;
    this.bufColor = gl.createBuffer()!;
    this.bufUv = gl.createBuffer()!;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    if ("createVertexArray" in gl) {
      const vao = (gl as WebGL2RenderingContext).createVertexArray();
      (gl as WebGL2RenderingContext).bindVertexArray(vao);
    }
  }

  private heap(): Uint8Array {
    return new Uint8Array(this.mem().buffer);
  }

  private i32(ptr: number, n: number, v: number) {
    new DataView(this.mem().buffer).setInt32(ptr + n * 4, v, true);
  }

  private u32(ptr: number, n: number, v: number) {
    new DataView(this.mem().buffer).setUint32(ptr + n * 4, v >>> 0, true);
  }

  /** Copy texels out of WASM memory. WebGL rejects views into a wasm ArrayBuffer in some browsers. */
  private copyHeap(ptr: number, nbytes: number): Uint8Array {
    const off = ptr >>> 0;
    const heap = new Uint8Array(this.mem().buffer);
    if (off + nbytes > heap.byteLength) {
      return new Uint8Array(Math.max(0, nbytes));
    }
    return heap.slice(off, off + nbytes);
  }

  /**
   * Doom2D color-key: opaque magenta (255,0,255) → alpha 0.
   * 24-bit TGA uploads have A=255; 32-bit assets already store real alpha.
   * RGB sources are promoted to RGBA so the key can live in A.
   */
  private applyColorKey(src: Uint8Array, format: number): { data: Uint8Array; format: number; keyed: number } {
    let keyed = 0;
    if (format === GL_RGB) {
      const n = (src.length / 3) | 0;
      const out = new Uint8Array(n * 4);
      for (let i = 0, p = 0, q = 0; i < n; i++, p += 3, q += 4) {
        const r = src[p],
          g = src[p + 1],
          b = src[p + 2];
        out[q] = r;
        out[q + 1] = g;
        out[q + 2] = b;
        if (r === 255 && g === 0 && b === 255) {
          out[q + 3] = 0;
          keyed++;
        } else {
          out[q + 3] = 255;
        }
      }
      return { data: out, format: GL_RGBA, keyed };
    }
    if (format === GL_RGBA) {
      for (let i = 0; i + 3 < src.length; i += 4) {
        if (src[i] === 255 && src[i + 1] === 0 && src[i + 2] === 255 && src[i + 3] !== 0) {
          src[i + 3] = 0;
          keyed++;
        }
      }
      return { data: src, format: GL_RGBA, keyed };
    }
    return { data: src, format, keyed: 0 };
  }

  private glFormat(format: number): number {
    return format === GL_RGB ? this.gl.RGB : this.gl.RGBA;
  }

  private glInternal(format: number): number {
    const gl = this.gl;
    if (this.isWebGL2) {
      const g2 = gl as WebGL2RenderingContext;
      return format === GL_RGB ? g2.RGB8 : g2.RGBA8;
    }
    return format === GL_RGB ? gl.RGB : gl.RGBA;
  }

  private mapTexParam(param: number): number {
    const gl = this.gl;
    if (param === GL_NEAREST) return gl.NEAREST;
    if (param === GL_LINEAR) return gl.LINEAR;
    if (param === GL_REPEAT) return gl.REPEAT;
    if (param === GL_CLAMP_TO_EDGE) return gl.CLAMP_TO_EDGE;
    if (param === GL_CLAMP) return gl.CLAMP_TO_EDGE;
    if (param === GL_MIRRORED_REPEAT) return gl.MIRRORED_REPEAT;
    return param;
  }

  private noteError() {
    const err = this.gl.getError();
    if (err) {
      this.texStats.errors++;
      this.texStats.lastError = err;
    }
  }

  private floats(ptr: number, count: number, stride: number, size: number): Float32Array {
    const buf = this.mem().buffer;
    if (stride === 0) stride = size * 4;
    if (stride === size * 4 && (ptr & 3) === 0) {
      return new Float32Array(buf, ptr, count * size);
    }
    const out = new Float32Array(count * size);
    const dv = new DataView(buf);
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < size; k++) {
        out[i * size + k] = dv.getFloat32(ptr + i * stride + k * 4, true);
      }
    }
    return out;
  }

  private current(): Float32Array {
    return this.mode === 0x1701 ? this.proj : this.mv;
  }
  private setCurrent(m: Float32Array) {
    if (this.mode === 0x1701) this.proj = m;
    else this.mv = m;
  }

  imports(): Record<string, Function> {
    const s = this;
    return {
      glVertexPointer: (size: number, type: number, stride: number, pointer: number) => {
        s.vertex = { size, type, stride, ptr: pointer, enabled: s.vertex.enabled };
      },
      glColorPointer: (size: number, type: number, stride: number, pointer: number) => {
        s.colorA = { size, type, stride, ptr: pointer, enabled: s.colorA.enabled };
      },
      glTexCoordPointer: (size: number, type: number, stride: number, pointer: number) => {
        s.texA = { size, type, stride, ptr: pointer, enabled: s.texA.enabled };
      },
      glEnableClientState: (arr: number) => {
        if (arr === 0x8074) s.vertex.enabled = true;
        else if (arr === 0x8076) s.colorA.enabled = true;
        else if (arr === 0x8078) s.texA.enabled = true;
      },
      glDisableClientState: (arr: number) => {
        if (arr === 0x8074) s.vertex.enabled = false;
        else if (arr === 0x8076) s.colorA.enabled = false;
        else if (arr === 0x8078) s.texA.enabled = false;
      },
      glDrawArrays: (mode: number, first: number, count: number) => s.draw(mode, first, count),
      glColor4f: (r: number, g: number, b: number, a: number) => {
        s.color = [r, g, b, a];
      },
      glEnable: (cap: number) => {
        if (cap === GL_TEXTURE_2D) s.texEnabled = true;
        else if (cap === GL_BLEND) s.gl.enable(s.gl.BLEND);
        else if (cap === GL_SCISSOR_TEST) s.gl.enable(s.gl.SCISSOR_TEST);
        else if (cap === GL_DEPTH_TEST) s.gl.enable(s.gl.DEPTH_TEST);
        else if (cap === GL_STENCIL_TEST) s.gl.enable(s.gl.STENCIL_TEST);
        else if (cap === GL_ALPHA_TEST) s.alphaTest = true;
      },
      glDisable: (cap: number) => {
        if (cap === GL_TEXTURE_2D) s.texEnabled = false;
        else if (cap === GL_BLEND) s.gl.disable(s.gl.BLEND);
        else if (cap === GL_SCISSOR_TEST) s.gl.disable(s.gl.SCISSOR_TEST);
        else if (cap === GL_DEPTH_TEST) s.gl.disable(s.gl.DEPTH_TEST);
        else if (cap === GL_STENCIL_TEST) s.gl.disable(s.gl.STENCIL_TEST);
        else if (cap === GL_ALPHA_TEST) s.alphaTest = false;
      },
      glIsEnabled: (cap: number) => {
        if (cap === GL_TEXTURE_2D) return s.texEnabled ? 1 : 0;
        if (cap === GL_BLEND) return s.gl.isEnabled(s.gl.BLEND) ? 1 : 0;
        if (cap === GL_SCISSOR_TEST) return s.gl.isEnabled(s.gl.SCISSOR_TEST) ? 1 : 0;
        if (cap === GL_ALPHA_TEST) return s.alphaTest ? 1 : 0;
        return 0;
      },
      glIsTexture: (t: number) => (s.textures.has(t) ? 1 : 0),
      glGetError: () => 0,
      glClearColor: (r: number, g: number, b: number, a: number) => s.gl.clearColor(r, g, b, a),
      glClear: (mask: number) => {
        let m = 0;
        if (mask & GL_COLOR_BUFFER_BIT) m |= s.gl.COLOR_BUFFER_BIT;
        if (mask & GL_STENCIL_BUFFER_BIT) m |= s.gl.STENCIL_BUFFER_BIT;
        if (mask & 0x00000100) m |= s.gl.DEPTH_BUFFER_BIT;
        s.gl.clear(m);
      },
      glAlphaFunc: (func: number, ref: number) => {
        s.alphaFunc = func;
        s.alphaRef = ref;
      },
      glBlendFunc: (sf: number, df: number) => {
        const map = (v: number) => {
          if (v === 0) return s.gl.ZERO;
          if (v === 1) return s.gl.ONE;
          if (v === 0x0300) return s.gl.SRC_COLOR;
          if (v === 0x0302) return s.gl.SRC_ALPHA;
          if (v === 0x0303) return s.gl.ONE_MINUS_SRC_ALPHA;
          if (v === 0x0304) return s.gl.DST_ALPHA;
          if (v === 0x0306) return s.gl.DST_COLOR;
          if (v === 0x0307) return s.gl.ONE_MINUS_DST_COLOR;
          return v;
        };
        s.gl.blendFunc(map(sf), map(df));
      },
      glPointSize: (n: number) => {
        s.pointSize = n;
      },
      glLineWidth: (n: number) => s.gl.lineWidth(Math.max(1, n)),
      glGetIntegerv: (pname: number, params: number) => {
        if (pname === GL_VIEWPORT) {
          s.i32(params, 0, s.vp[0]);
          s.i32(params, 1, s.vp[1]);
          s.i32(params, 2, s.vp[2]);
          s.i32(params, 3, s.vp[3]);
        } else if (pname === GL_SCISSOR_BOX) {
          s.i32(params, 0, s.scissor[0]);
          s.i32(params, 1, s.scissor[1]);
          s.i32(params, 2, s.scissor[2]);
          s.i32(params, 3, s.scissor[3]);
        } else {
          s.i32(params, 0, 0);
        }
      },
      glFlush: () => s.gl.flush(),
      glFinish: () => s.gl.finish(),
      glLoadIdentity: () => s.setCurrent(ident()),
      glMatrixMode: (mode: number) => {
        s.mode = mode;
      },
      glLoadMatrixf: (m: number) => {
        s.setCurrent(new Float32Array(s.mem().buffer, m, 16).slice());
      },
      glPushMatrix: () => {
        const c = s.current().slice();
        if (s.mode === 0x1701) s.projStack.push(c);
        else s.mvStack.push(c);
      },
      glPopMatrix: () => {
        const st = s.mode === 0x1701 ? s.projStack : s.mvStack;
        const m = st.pop();
        if (m) s.setCurrent(m);
      },
      glTranslatef: (x: number, y: number, z: number) => {
        const t = ident();
        t[12] = x;
        t[13] = y;
        t[14] = z;
        s.setCurrent(mul(s.current(), t));
      },
      glRotatef: (angle: number, x: number, y: number, z: number) => {
        const r = (angle * Math.PI) / 180;
        const c = Math.cos(r),
          si = Math.sin(r);
        const t = ident();
        if (z !== 0) {
          t[0] = c;
          t[1] = si;
          t[4] = -si;
          t[5] = c;
        } else if (x !== 0) {
          t[5] = c;
          t[6] = si;
          t[9] = -si;
          t[10] = c;
        } else {
          t[0] = c;
          t[2] = -si;
          t[8] = si;
          t[10] = c;
        }
        s.setCurrent(mul(s.current(), t));
      },
      glScalef: (x: number, y: number, z: number) => {
        const t = ident();
        t[0] = x;
        t[5] = y;
        t[10] = z;
        s.setCurrent(mul(s.current(), t));
      },
      glOrthof: (l: number, r: number, b: number, t: number, n: number, f: number) => {
        const m = ident();
        m[0] = 2 / (r - l);
        m[5] = 2 / (t - b);
        m[10] = -2 / (f - n);
        m[12] = -(r + l) / (r - l);
        m[13] = -(t + b) / (t - b);
        m[14] = -(f + n) / (f - n);
        s.setCurrent(mul(s.current(), m));
      },
      glReadPixels: (
        x: number,
        y: number,
        w: number,
        h: number,
        format: number,
        type: number,
        pixels: number,
      ) => {
        const n = w * h * 4;
        const tmp = new Uint8Array(n);
        s.gl.readPixels(x, y, w, h, s.gl.RGBA, s.gl.UNSIGNED_BYTE, tmp);
        s.heap().set(tmp, pixels);
      },
      glViewport: (x: number, y: number, w: number, h: number) => {
        s.vp = [x, y, w, h];
        s.gl.viewport(x, y, w, h);
      },
      glScissor: (x: number, y: number, w: number, h: number) => {
        s.scissor = [x, y, w, h];
        s.gl.scissor(x, y, w, h);
      },
      glStencilMask: (mask: number) => s.gl.stencilMask(mask >>> 0),
      glStencilFunc: (func: number, ref: number, mask: number) => s.gl.stencilFunc(func, ref, mask >>> 0),
      glStencilOp: (fail: number, zfail: number, zpass: number) => s.gl.stencilOp(fail, zfail, zpass),
      glColorMask: (r: number, g: number, b: number, a: number) =>
        s.gl.colorMask(!!r, !!g, !!b, !!a),
      glBindTexture: (_t: number, tex: number) => {
        s.boundTex = tex;
        const obj = s.textures.get(tex) ?? null;
        s.gl.bindTexture(s.gl.TEXTURE_2D, obj);
      },
      glGenTextures: (n: number, ptr: number) => {
        for (let i = 0; i < n; i++) {
          const id = s.nextTex++;
          const tex = s.gl.createTexture();
          s.textures.set(id, tex);
          s.gl.bindTexture(s.gl.TEXTURE_2D, tex);
          s.gl.texParameteri(s.gl.TEXTURE_2D, s.gl.TEXTURE_MIN_FILTER, s.gl.NEAREST);
          s.gl.texParameteri(s.gl.TEXTURE_2D, s.gl.TEXTURE_MAG_FILTER, s.gl.NEAREST);
          s.gl.texParameteri(s.gl.TEXTURE_2D, s.gl.TEXTURE_WRAP_S, s.defaultWrap);
          s.gl.texParameteri(s.gl.TEXTURE_2D, s.gl.TEXTURE_WRAP_T, s.defaultWrap);
          s.u32(ptr, i, id);
        }
      },
      glTexEnvi: () => {},
      glTexParameterf: (_t: number, pname: number, param: number) => {
        const p = s.mapTexParam(param | 0);
        if (pname === GL_TEXTURE_WRAP_S || pname === GL_TEXTURE_WRAP_T || pname === GL_TEXTURE_MIN_FILTER || pname === GL_TEXTURE_MAG_FILTER) {
          s.gl.texParameteri(s.gl.TEXTURE_2D, pname, p);
        } else {
          s.gl.texParameterf(s.gl.TEXTURE_2D, pname, param);
        }
      },
      glTexParameteri: (_t: number, pname: number, param: number) => {
        s.gl.texParameteri(s.gl.TEXTURE_2D, pname, s.mapTexParam(param));
      },
      glTexImage2D: (
        _t: number,
        level: number,
        internal: number,
        w: number,
        h: number,
        border: number,
        format: number,
        type: number,
        pixels: number,
      ) => {
        if (w <= 0 || h <= 0) return;
        const bpp = format === GL_RGB ? 3 : 4;
        let srcFmt = format === GL_RGB ? GL_RGB : GL_RGBA;
        let src: Uint8Array;
        if (pixels) {
          const copied = s.copyHeap(pixels, w * h * bpp);
          const keyed = s.applyColorKey(copied, srcFmt);
          src = keyed.data;
          srcFmt = keyed.format;
          s.texStats.keyed += keyed.keyed;
        } else {
          // Desktop GL leaves this undefined; WebGL treats null as 0-fill only
          // sometimes. Allocate zeros so a following texSubImage2D is complete.
          src = new Uint8Array(w * h * (srcFmt === GL_RGB ? 3 : 4));
        }
        s.gl.texImage2D(
          s.gl.TEXTURE_2D,
          level,
          s.glInternal(srcFmt),
          w,
          h,
          border,
          s.glFormat(srcFmt),
          s.gl.UNSIGNED_BYTE,
          src,
        );
        s.texStats.uploads++;
        s.noteError();
      },
      glTexSubImage2D: (
        _t: number,
        level: number,
        x: number,
        y: number,
        w: number,
        h: number,
        format: number,
        type: number,
        pixels: number,
      ) => {
        if (!pixels || w <= 0 || h <= 0) return;
        const bpp = format === GL_RGB ? 3 : 4;
        let srcFmt = format === GL_RGB ? GL_RGB : GL_RGBA;
        const copied = s.copyHeap(pixels, w * h * bpp);
        const keyed = s.applyColorKey(copied, srcFmt);
        srcFmt = keyed.format;
        s.texStats.keyed += keyed.keyed;
        s.gl.texSubImage2D(
          s.gl.TEXTURE_2D,
          level,
          x,
          y,
          w,
          h,
          s.glFormat(srcFmt),
          s.gl.UNSIGNED_BYTE,
          keyed.data,
        );
        s.texStats.uploads++;
        s.noteError();
      },
      glDeleteTextures: (n: number, ptr: number) => {
        const dv = new DataView(s.mem().buffer);
        for (let i = 0; i < n; i++) {
          const id = dv.getUint32(ptr + i * 4, true);
          const t = s.textures.get(id);
          if (t) s.gl.deleteTexture(t);
          s.textures.delete(id);
        }
      },
      glGenFramebuffers: (n: number, ptr: number) => {
        for (let i = 0; i < n; i++) s.u32(ptr, i, s.nextFbo++);
      },
      glBindFramebuffer: () => {},
      glFramebufferTexture2D: () => {},
      glFramebufferRenderbuffer: () => {},
      glCheckFramebufferStatus: () => GL_FRAMEBUFFER_COMPLETE,
      glDeleteFramebuffers: () => {},
      glGenRenderbuffers: (n: number, ptr: number) => {
        for (let i = 0; i < n; i++) s.u32(ptr, i, s.nextRbo++);
      },
      glBindRenderbuffer: () => {},
      glRenderbufferStorage: () => {},
      glDeleteRenderbuffers: () => {},
    };
  }

  private draw(mode: number, first: number, count: number) {
    if (count <= 0 || !this.vertex.enabled) return;
    const gl = this.gl;
    const pos = this.floats(this.vertex.ptr, first + count, this.vertex.stride, this.vertex.size);
    const usePos = pos.subarray(first * this.vertex.size);
    let col: Float32Array;
    if (this.colorA.enabled && this.colorA.ptr) {
      const c = this.floats(this.colorA.ptr, first + count, this.colorA.stride, this.colorA.size);
      col = c.subarray(first * this.colorA.size);
    } else {
      col = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        col[i * 4] = this.color[0];
        col[i * 4 + 1] = this.color[1];
        col[i * 4 + 2] = this.color[2];
        col[i * 4 + 3] = this.color[3];
      }
    }
    let uv: Float32Array;
    if (this.texA.enabled && this.texA.ptr) {
      const t = this.floats(this.texA.ptr, first + count, this.texA.stride, this.texA.size);
      uv = t.subarray(first * this.texA.size);
    } else {
      uv = new Float32Array(count * 2);
    }

    gl.useProgram(this.prog);
    const mvp = mul(this.proj, this.mv);
    gl.uniformMatrix4fv(this.uMvp, false, mvp);
    gl.uniform1i(this.uTex, 0);
    gl.uniform1f(this.uUseTex, this.texEnabled && this.boundTex ? 1 : 0);
    gl.uniform1f(this.uAlphaRef, this.alphaRef);
    let af = 0;
    if (this.alphaTest) {
      if (this.alphaFunc === GL_GREATER) af = 1;
      else if (this.alphaFunc === GL_GEQUAL) af = 2;
      else if (this.alphaFunc === GL_NOTEQUAL) af = 3;
    }
    gl.uniform1i(this.uAlphaFunc, af);
    gl.uniform1f(this.uPointSize, this.pointSize);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufPos);
    gl.bufferData(gl.ARRAY_BUFFER, usePos, gl.STREAM_DRAW);
    gl.enableVertexAttribArray(this.locPos);
    gl.vertexAttribPointer(this.locPos, this.vertex.size, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufColor);
    gl.bufferData(gl.ARRAY_BUFFER, col, gl.STREAM_DRAW);
    gl.enableVertexAttribArray(this.locColor);
    gl.vertexAttribPointer(this.locColor, 4, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufUv);
    gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STREAM_DRAW);
    gl.enableVertexAttribArray(this.locUv);
    gl.vertexAttribPointer(this.locUv, 2, gl.FLOAT, false, 0, 0);

    let glMode: number = gl.TRIANGLES;
    if (mode === 0) glMode = gl.POINTS;
    else if (mode === 1) glMode = gl.LINES;
    else if (mode === 2) glMode = gl.LINE_LOOP;
    else if (mode === 3) glMode = gl.LINE_STRIP;
    else if (mode === 4) glMode = gl.TRIANGLES;
    else if (mode === 5) glMode = gl.TRIANGLE_STRIP;
    else if (mode === 6) glMode = gl.TRIANGLE_FAN;
    gl.drawArrays(glMode, 0, count);
    this.drawCalls++;
  }
}
