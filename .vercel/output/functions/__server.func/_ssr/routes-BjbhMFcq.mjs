import { i as __toESM } from "../_runtime.mjs";
import { n as require_react } from "../_libs/@radix-ui/react-compose-refs+[...].mjs";
import { v as require_jsx_runtime } from "../_libs/@tanstack/react-router+[...].mjs";
import { i as Keyboard, n as Play, r as LoaderCircle } from "../_libs/lucide-react.mjs";
import { t as Slot } from "../_libs/radix-ui__react-slot.mjs";
import { n as clsx, t as cva } from "../_libs/class-variance-authority+clsx.mjs";
import { t as twMerge } from "../_libs/tailwind-merge.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/routes-BjbhMFcq.js
var import_react = /* @__PURE__ */ __toESM(require_react());
var import_jsx_runtime = require_jsx_runtime();
function cn(...inputs) {
	return twMerge(clsx(inputs));
}
var buttonVariants = cva("inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium transition-[opacity,transform,background-color] duration-[var(--motion-quick)] ease-[var(--ease-smooth-out)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:pointer-events-none disabled:opacity-40 active:scale-[0.98]", {
	variants: {
		variant: {
			default: "bg-accent text-accent-fg hover:opacity-90",
			ghost: "bg-transparent text-fg hover:bg-bg-subtle",
			outline: "border border-border bg-bg-elevated text-fg hover:bg-bg-subtle"
		},
		size: {
			default: "h-11 rounded-md px-5 text-sm",
			lg: "h-12 rounded-lg px-7 text-base",
			icon: "size-11 rounded-md"
		}
	},
	defaultVariants: {
		variant: "default",
		size: "default"
	}
});
var Button = import_react.forwardRef(({ className, variant, size, asChild = false, ...props }, ref) => {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(asChild ? Slot : "button", {
		className: cn(buttonVariants({
			variant,
			size
		}), className),
		ref,
		...props
	});
});
Button.displayName = "Button";
var GL_FLOAT = 5126;
var GL_VIEWPORT = 2978;
var GL_SCISSOR_BOX = 3088;
var GL_TEXTURE_2D = 3553;
var GL_BLEND = 3042;
var GL_SCISSOR_TEST = 3089;
var GL_DEPTH_TEST = 2929;
var GL_ALPHA_TEST = 3008;
var GL_STENCIL_TEST = 2960;
var GL_GREATER = 516;
var GL_GEQUAL = 518;
var GL_ALWAYS = 519;
var GL_NOTEQUAL = 517;
var GL_FRAMEBUFFER_COMPLETE = 36053;
var GL_COLOR_BUFFER_BIT = 16384;
var GL_STENCIL_BUFFER_BIT = 1024;
var GL_RGB = 6407;
function ident() {
	const m = /* @__PURE__ */ new Float32Array(16);
	m[0] = m[5] = m[10] = m[15] = 1;
	return m;
}
function mul(a, b) {
	const o = /* @__PURE__ */ new Float32Array(16);
	for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[0 + r] * b[c * 4 + 0] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
	return o;
}
var GLES1 = class {
	gl;
	mem;
	prog;
	locPos;
	locColor;
	locUv;
	uMvp;
	uTex;
	uUseTex;
	uAlphaRef;
	uAlphaFunc;
	uPointSize;
	bufPos;
	bufColor;
	bufUv;
	mv = ident();
	proj = ident();
	mvStack = [];
	projStack = [];
	mode = 5888;
	color = [
		1,
		1,
		1,
		1
	];
	vertex = {
		size: 2,
		type: GL_FLOAT,
		stride: 0,
		ptr: 0,
		enabled: false
	};
	colorA = {
		size: 4,
		type: GL_FLOAT,
		stride: 0,
		ptr: 0,
		enabled: false
	};
	texA = {
		size: 2,
		type: GL_FLOAT,
		stride: 0,
		ptr: 0,
		enabled: false
	};
	texEnabled = false;
	textures = /* @__PURE__ */ new Map();
	nextTex = 1;
	boundTex = 0;
	alphaFunc = GL_ALWAYS;
	alphaRef = 0;
	pointSize = 1;
	vp = [
		0,
		0,
		640,
		480
	];
	scissor = [
		0,
		0,
		640,
		480
	];
	nextFbo = 1;
	nextRbo = 1;
	constructor(gl, mem) {
		this.gl = gl;
		this.mem = mem;
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
		const vs = gl.createShader(gl.VERTEX_SHADER);
		gl.shaderSource(vs, `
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
      }`);
		gl.compileShader(vs);
		if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) throw new Error("GLES1 vs: " + gl.getShaderInfoLog(vs));
		const fs = gl.createShader(gl.FRAGMENT_SHADER);
		gl.shaderSource(fs, `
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
        if (u_useTex > 0.5) c *= texture2D(u_tex, v_uv);
        if (u_alphaFunc == 1) { if (c.a <= u_alphaRef) discard; }
        else if (u_alphaFunc == 2) { if (c.a < u_alphaRef) discard; }
        else if (u_alphaFunc == 3) { if (c.a == u_alphaRef) discard; }
        gl_FragColor = c;
      }`);
		gl.compileShader(fs);
		if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) throw new Error("GLES1 fs: " + gl.getShaderInfoLog(fs));
		const p = gl.createProgram();
		gl.attachShader(p, vs);
		gl.attachShader(p, fs);
		gl.bindAttribLocation(p, 0, "a_pos");
		gl.bindAttribLocation(p, 1, "a_color");
		gl.bindAttribLocation(p, 2, "a_uv");
		gl.linkProgram(p);
		if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("GLES1 shader: " + gl.getProgramInfoLog(p));
		this.prog = p;
		this.locPos = 0;
		this.locColor = 1;
		this.locUv = 2;
		this.uMvp = gl.getUniformLocation(p, "u_mvp");
		this.uTex = gl.getUniformLocation(p, "u_tex");
		this.uUseTex = gl.getUniformLocation(p, "u_useTex");
		this.uAlphaRef = gl.getUniformLocation(p, "u_alphaRef");
		this.uAlphaFunc = gl.getUniformLocation(p, "u_alphaFunc");
		this.uPointSize = gl.getUniformLocation(p, "u_pointSize");
		this.bufPos = gl.createBuffer();
		this.bufColor = gl.createBuffer();
		this.bufUv = gl.createBuffer();
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
		gl.disable(gl.DEPTH_TEST);
		gl.disable(gl.CULL_FACE);
		if ("createVertexArray" in gl) {
			const vao = gl.createVertexArray();
			gl.bindVertexArray(vao);
		}
		this.drawCalls = 0;
	}
	drawCalls = 0;
	heap() {
		return new Uint8Array(this.mem().buffer);
	}
	i32(ptr, n, v) {
		new DataView(this.mem().buffer).setInt32(ptr + n * 4, v, true);
	}
	u32(ptr, n, v) {
		new DataView(this.mem().buffer).setUint32(ptr + n * 4, v >>> 0, true);
	}
	floats(ptr, count, stride, size) {
		const buf = this.mem().buffer;
		if (stride === 0) stride = size * 4;
		if (stride === size * 4 && (ptr & 3) === 0) return new Float32Array(buf, ptr, count * size);
		const out = new Float32Array(count * size);
		const dv = new DataView(buf);
		for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) out[i * size + k] = dv.getFloat32(ptr + i * stride + k * 4, true);
		return out;
	}
	current() {
		return this.mode === 5889 ? this.proj : this.mv;
	}
	setCurrent(m) {
		if (this.mode === 5889) this.proj = m;
		else this.mv = m;
	}
	imports() {
		const s = this;
		return {
			glVertexPointer: (size, type, stride, pointer) => {
				s.vertex = {
					size,
					type,
					stride,
					ptr: pointer,
					enabled: s.vertex.enabled
				};
			},
			glColorPointer: (size, type, stride, pointer) => {
				s.colorA = {
					size,
					type,
					stride,
					ptr: pointer,
					enabled: s.colorA.enabled
				};
			},
			glTexCoordPointer: (size, type, stride, pointer) => {
				s.texA = {
					size,
					type,
					stride,
					ptr: pointer,
					enabled: s.texA.enabled
				};
			},
			glEnableClientState: (arr) => {
				if (arr === 32884) s.vertex.enabled = true;
				else if (arr === 32886) s.colorA.enabled = true;
				else if (arr === 32888) s.texA.enabled = true;
			},
			glDisableClientState: (arr) => {
				if (arr === 32884) s.vertex.enabled = false;
				else if (arr === 32886) s.colorA.enabled = false;
				else if (arr === 32888) s.texA.enabled = false;
			},
			glDrawArrays: (mode, first, count) => s.draw(mode, first, count),
			glColor4f: (r, g, b, a) => {
				s.color = [
					r,
					g,
					b,
					a
				];
			},
			glEnable: (cap) => {
				if (cap === GL_TEXTURE_2D) s.texEnabled = true;
				else if (cap === GL_BLEND) s.gl.enable(s.gl.BLEND);
				else if (cap === GL_SCISSOR_TEST) s.gl.enable(s.gl.SCISSOR_TEST);
				else if (cap === GL_DEPTH_TEST) s.gl.enable(s.gl.DEPTH_TEST);
				else if (cap === GL_STENCIL_TEST) s.gl.enable(s.gl.STENCIL_TEST);
				else if (cap === GL_ALPHA_TEST) {}
			},
			glDisable: (cap) => {
				if (cap === GL_TEXTURE_2D) s.texEnabled = false;
				else if (cap === GL_BLEND) s.gl.disable(s.gl.BLEND);
				else if (cap === GL_SCISSOR_TEST) s.gl.disable(s.gl.SCISSOR_TEST);
				else if (cap === GL_DEPTH_TEST) s.gl.disable(s.gl.DEPTH_TEST);
				else if (cap === GL_STENCIL_TEST) s.gl.disable(s.gl.STENCIL_TEST);
			},
			glIsEnabled: (cap) => {
				if (cap === GL_TEXTURE_2D) return s.texEnabled ? 1 : 0;
				if (cap === GL_BLEND) return s.gl.isEnabled(s.gl.BLEND) ? 1 : 0;
				if (cap === GL_SCISSOR_TEST) return s.gl.isEnabled(s.gl.SCISSOR_TEST) ? 1 : 0;
				return 0;
			},
			glIsTexture: (t) => s.textures.has(t) ? 1 : 0,
			glGetError: () => 0,
			glClearColor: (r, g, b, a) => s.gl.clearColor(r, g, b, a),
			glClear: (mask) => {
				let m = 0;
				if (mask & GL_COLOR_BUFFER_BIT) m |= s.gl.COLOR_BUFFER_BIT;
				if (mask & GL_STENCIL_BUFFER_BIT) m |= s.gl.STENCIL_BUFFER_BIT;
				if (mask & 256) m |= s.gl.DEPTH_BUFFER_BIT;
				s.gl.clear(m);
			},
			glAlphaFunc: (func, ref) => {
				s.alphaFunc = func;
				s.alphaRef = ref;
			},
			glBlendFunc: (sf, df) => {
				const map = (v) => {
					if (v === 0) return s.gl.ZERO;
					if (v === 1) return s.gl.ONE;
					if (v === 768) return s.gl.SRC_COLOR;
					if (v === 770) return s.gl.SRC_ALPHA;
					if (v === 771) return s.gl.ONE_MINUS_SRC_ALPHA;
					if (v === 772) return s.gl.DST_ALPHA;
					if (v === 774) return s.gl.DST_COLOR;
					if (v === 775) return s.gl.ONE_MINUS_DST_COLOR;
					return v;
				};
				s.gl.blendFunc(map(sf), map(df));
			},
			glPointSize: (n) => {
				s.pointSize = n;
			},
			glLineWidth: (n) => s.gl.lineWidth(Math.max(1, n)),
			glGetIntegerv: (pname, params) => {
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
				} else s.i32(params, 0, 0);
			},
			glFlush: () => s.gl.flush(),
			glFinish: () => s.gl.finish(),
			glLoadIdentity: () => s.setCurrent(ident()),
			glMatrixMode: (mode) => {
				s.mode = mode;
			},
			glLoadMatrixf: (m) => {
				s.setCurrent(new Float32Array(s.mem().buffer, m, 16).slice());
			},
			glPushMatrix: () => {
				const c = s.current().slice();
				if (s.mode === 5889) s.projStack.push(c);
				else s.mvStack.push(c);
			},
			glPopMatrix: () => {
				const m = (s.mode === 5889 ? s.projStack : s.mvStack).pop();
				if (m) s.setCurrent(m);
			},
			glTranslatef: (x, y, z) => {
				const t = ident();
				t[12] = x;
				t[13] = y;
				t[14] = z;
				s.setCurrent(mul(s.current(), t));
			},
			glRotatef: (angle, x, y, z) => {
				const r = angle * Math.PI / 180;
				const c = Math.cos(r), si = Math.sin(r);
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
			glScalef: (x, y, z) => {
				const t = ident();
				t[0] = x;
				t[5] = y;
				t[10] = z;
				s.setCurrent(mul(s.current(), t));
			},
			glOrthof: (l, r, b, t, n, f) => {
				const m = ident();
				m[0] = 2 / (r - l);
				m[5] = 2 / (t - b);
				m[10] = -2 / (f - n);
				m[12] = -(r + l) / (r - l);
				m[13] = -(t + b) / (t - b);
				m[14] = -(f + n) / (f - n);
				s.setCurrent(mul(s.current(), m));
			},
			glReadPixels: (x, y, w, h, format, type, pixels) => {
				const n = w * h * 4;
				const tmp = new Uint8Array(n);
				s.gl.readPixels(x, y, w, h, s.gl.RGBA, s.gl.UNSIGNED_BYTE, tmp);
				s.heap().set(tmp, pixels);
			},
			glViewport: (x, y, w, h) => {
				s.vp = [
					x,
					y,
					w,
					h
				];
				s.gl.viewport(x, y, w, h);
			},
			glScissor: (x, y, w, h) => {
				s.scissor = [
					x,
					y,
					w,
					h
				];
				s.gl.scissor(x, y, w, h);
			},
			glStencilMask: (mask) => s.gl.stencilMask(mask >>> 0),
			glStencilFunc: (func, ref, mask) => s.gl.stencilFunc(func, ref, mask >>> 0),
			glStencilOp: (fail, zfail, zpass) => s.gl.stencilOp(fail, zfail, zpass),
			glColorMask: (r, g, b, a) => s.gl.colorMask(!!r, !!g, !!b, !!a),
			glBindTexture: (_t, tex) => {
				s.boundTex = tex;
				const obj = s.textures.get(tex) ?? null;
				s.gl.bindTexture(s.gl.TEXTURE_2D, obj);
			},
			glGenTextures: (n, ptr) => {
				for (let i = 0; i < n; i++) {
					const id = s.nextTex++;
					const tex = s.gl.createTexture();
					s.textures.set(id, tex);
					s.gl.bindTexture(s.gl.TEXTURE_2D, tex);
					s.gl.texParameteri(s.gl.TEXTURE_2D, s.gl.TEXTURE_MIN_FILTER, s.gl.NEAREST);
					s.gl.texParameteri(s.gl.TEXTURE_2D, s.gl.TEXTURE_MAG_FILTER, s.gl.NEAREST);
					s.gl.texParameteri(s.gl.TEXTURE_2D, s.gl.TEXTURE_WRAP_S, s.gl.CLAMP_TO_EDGE);
					s.gl.texParameteri(s.gl.TEXTURE_2D, s.gl.TEXTURE_WRAP_T, s.gl.CLAMP_TO_EDGE);
					s.u32(ptr, i, id);
				}
			},
			glTexEnvi: () => {},
			glTexParameterf: (target, pname, param) => {
				s.gl.texParameterf(s.gl.TEXTURE_2D, pname, param);
			},
			glTexParameteri: (_t, pname, param) => {
				let p = param;
				if (p === 9728) p = s.gl.NEAREST;
				else if (p === 9729) p = s.gl.LINEAR;
				else if (p === 10497) p = s.gl.REPEAT;
				else if (p === 33071) p = s.gl.CLAMP_TO_EDGE;
				s.gl.texParameteri(s.gl.TEXTURE_2D, pname, p);
			},
			glTexImage2D: (_t, level, internal, w, h, border, format, type, pixels) => {
				const fmt = format === GL_RGB ? s.gl.RGB : s.gl.RGBA;
				const bpp = format === GL_RGB ? 3 : 4;
				let src = null;
				if (pixels && w > 0 && h > 0) src = new Uint8Array(s.mem().buffer, pixels, w * h * bpp);
				s.gl.texImage2D(s.gl.TEXTURE_2D, level, fmt, w, h, border, fmt, s.gl.UNSIGNED_BYTE, src);
			},
			glTexSubImage2D: (_t, level, x, y, w, h, format, type, pixels) => {
				const fmt = format === GL_RGB ? s.gl.RGB : s.gl.RGBA;
				const bpp = format === GL_RGB ? 3 : 4;
				const src = new Uint8Array(s.mem().buffer, pixels, w * h * bpp);
				s.gl.texSubImage2D(s.gl.TEXTURE_2D, level, x, y, w, h, fmt, s.gl.UNSIGNED_BYTE, src);
			},
			glDeleteTextures: (n, ptr) => {
				const dv = new DataView(s.mem().buffer);
				for (let i = 0; i < n; i++) {
					const id = dv.getUint32(ptr + i * 4, true);
					const t = s.textures.get(id);
					if (t) s.gl.deleteTexture(t);
					s.textures.delete(id);
				}
			},
			glGenFramebuffers: (n, ptr) => {
				for (let i = 0; i < n; i++) s.u32(ptr, i, s.nextFbo++);
			},
			glBindFramebuffer: () => {},
			glFramebufferTexture2D: () => {},
			glFramebufferRenderbuffer: () => {},
			glCheckFramebufferStatus: () => GL_FRAMEBUFFER_COMPLETE,
			glDeleteFramebuffers: () => {},
			glGenRenderbuffers: (n, ptr) => {
				for (let i = 0; i < n; i++) s.u32(ptr, i, s.nextRbo++);
			},
			glBindRenderbuffer: () => {},
			glRenderbufferStorage: () => {},
			glDeleteRenderbuffers: () => {}
		};
	}
	draw(mode, first, count) {
		if (count <= 0 || !this.vertex.enabled) return;
		const gl = this.gl;
		const usePos = this.floats(this.vertex.ptr, first + count, this.vertex.stride, this.vertex.size).subarray(first * this.vertex.size);
		let col;
		if (this.colorA.enabled && this.colorA.ptr) col = this.floats(this.colorA.ptr, first + count, this.colorA.stride, this.colorA.size).subarray(first * this.colorA.size);
		else {
			col = new Float32Array(count * 4);
			for (let i = 0; i < count; i++) {
				col[i * 4] = this.color[0];
				col[i * 4 + 1] = this.color[1];
				col[i * 4 + 2] = this.color[2];
				col[i * 4 + 3] = this.color[3];
			}
		}
		let uv;
		if (this.texA.enabled && this.texA.ptr) uv = this.floats(this.texA.ptr, first + count, this.texA.stride, this.texA.size).subarray(first * this.texA.size);
		else uv = new Float32Array(count * 2);
		gl.useProgram(this.prog);
		const mvp = mul(this.proj, this.mv);
		gl.uniformMatrix4fv(this.uMvp, false, mvp);
		gl.uniform1i(this.uTex, 0);
		gl.uniform1f(this.uUseTex, this.texEnabled && this.boundTex ? 1 : 0);
		gl.uniform1f(this.uAlphaRef, this.alphaRef);
		let af = 0;
		if (this.alphaFunc === GL_GREATER) af = 1;
		else if (this.alphaFunc === GL_GEQUAL) af = 2;
		else if (this.alphaFunc === GL_NOTEQUAL) af = 3;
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
		let glMode = gl.TRIANGLES;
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
};
/** Doom2D Forever IK_* codes from e_input_stub.inc */
var IK = {
	INVALID: 0,
	ESCAPE: 1,
	RETURN: 2,
	UP: 6,
	DOWN: 8,
	LEFT: 10,
	RIGHT: 12,
	DELETE: 14,
	HOME: 15,
	INSERT: 17,
	SPACE: 18,
	SHIFT: 20,
	ALT: 21,
	TAB: 22,
	PAGEUP: 23,
	PAGEDN: 25,
	BACKSPACE: 78,
	GRAVE: 79,
	PAUSE: 81,
	A: 82,
	B: 83,
	C: 84,
	D: 85,
	E: 86,
	F: 87,
	G: 88,
	H: 89,
	I: 90,
	J: 91,
	K: 92,
	L: 93,
	M: 94,
	N: 95,
	O: 96,
	P: 97,
	Q: 98,
	R: 99,
	S: 100,
	T: 101,
	U: 102,
	V: 103,
	W: 104,
	X: 105,
	Y: 106,
	Z: 107,
	MINUS: 108,
	EQUALS: 53,
	COMMA: 51,
	DOT: 52,
	SLASH: 50,
	SEMICOLON: 47,
	QUOTE: 48,
	LBRACKET: 45,
	RBRACKET: 46,
	BACKSLASH: 49,
	CTRL: 37,
	F1: 64,
	F11: 74,
	END: 76,
	KPRETURN: 3
};
var CODE_TO_IK = {
	Escape: IK.ESCAPE,
	Enter: IK.RETURN,
	NumpadEnter: IK.KPRETURN,
	ArrowUp: IK.UP,
	ArrowDown: IK.DOWN,
	ArrowLeft: IK.LEFT,
	ArrowRight: IK.RIGHT,
	Delete: IK.DELETE,
	Home: IK.HOME,
	Insert: IK.INSERT,
	Space: IK.SPACE,
	ShiftLeft: IK.SHIFT,
	ShiftRight: IK.SHIFT,
	AltLeft: IK.ALT,
	AltRight: IK.ALT,
	Tab: IK.TAB,
	PageUp: IK.PAGEUP,
	PageDown: IK.PAGEDN,
	Backspace: IK.BACKSPACE,
	Backquote: IK.GRAVE,
	Pause: IK.PAUSE,
	Minus: IK.MINUS,
	Equal: IK.EQUALS,
	Comma: IK.COMMA,
	Period: IK.DOT,
	Slash: IK.SLASH,
	Semicolon: IK.SEMICOLON,
	Quote: IK.QUOTE,
	BracketLeft: IK.LBRACKET,
	BracketRight: IK.RBRACKET,
	Backslash: IK.BACKSLASH,
	ControlLeft: IK.CTRL,
	ControlRight: IK.CTRL,
	F1: IK.F1,
	F11: IK.F11,
	End: IK.END
};
for (let i = 0; i < 26; i++) CODE_TO_IK["Key" + String.fromCharCode(65 + i)] = IK.A + i;
for (let i = 0; i < 10; i++) {
	CODE_TO_IK["Digit" + i] = 54 + i;
	CODE_TO_IK["Numpad" + i] = 54 + i;
}
function codeToIk(code) {
	return CODE_TO_IK[code] ?? 0;
}
/** Minimal WASI preview1 + in-memory FS for Doom2D Forever (wasm32-wasip1). */
var ERRNO = {
	SUCCESS: 0,
	BADF: 8,
	EXIST: 20,
	INVAL: 28,
	ISDIR: 31,
	NOENT: 44,
	NOSYS: 52,
	NOTDIR: 54,
	NOTEMPTY: 55,
	NOTCAPABLE: 76
};
var FILETYPE = {
	UNKNOWN: 0,
	DIRECTORY: 3,
	REGULAR: 4
};
var PREOPEN_DIR = 0;
var OFLAGS_CREAT = 1;
var OFLAGS_DIRECTORY = 2;
var OFLAGS_EXCL = 4;
var OFLAGS_TRUNC = 8;
var RIGHTS_ALL = 8589934591n;
var WasiExit = class extends Error {
	code;
	constructor(code) {
		super(`WASI proc_exit(${code})`);
		this.code = code;
		this.name = "WasiExit";
	}
};
function nowNs() {
	return BigInt(Date.now()) * 1000000n;
}
function toInt(v) {
	if (typeof v === "bigint") return Number(v);
	return v | 0;
}
function toBig(v) {
	return typeof v === "bigint" ? v : BigInt(v);
}
var WasiFs = class {
	root;
	ino = 2;
	fds = /* @__PURE__ */ new Map();
	nextFd = 4;
	args;
	env;
	logs = [];
	mem;
	stdoutBuf = "";
	constructor(args, env = []) {
		this.args = args;
		this.env = env;
		this.root = {
			kind: "dir",
			name: "",
			children: /* @__PURE__ */ new Map(),
			ino: 1
		};
		this.fds.set(0, {
			kind: "stdio",
			which: "in"
		});
		this.fds.set(1, {
			kind: "stdio",
			which: "out"
		});
		this.fds.set(2, {
			kind: "stdio",
			which: "err"
		});
		this.fds.set(3, {
			kind: "dir",
			node: this.root,
			path: "/"
		});
	}
	attach(mem) {
		this.mem = mem;
	}
	putFile(path, data) {
		const parts = this.split(path);
		const name = parts.pop();
		if (!name) return;
		let dir = this.root;
		for (const p of parts) dir = this.mkdirChild(dir, p);
		const existing = this.lookupChild(dir, name);
		if (existing && existing.kind === "file") {
			existing.data = data;
			return;
		}
		dir.children.set(name.toLowerCase(), {
			kind: "file",
			name,
			data,
			ino: this.ino++
		});
	}
	ensureDir(path) {
		let dir = this.root;
		for (const p of this.split(path)) dir = this.mkdirChild(dir, p);
		return dir;
	}
	mkdirChild(dir, name) {
		const key = name.toLowerCase();
		const cur = dir.children.get(key);
		if (cur) {
			if (cur.kind !== "dir") throw new Error(`${name} is a file`);
			return cur;
		}
		const n = {
			kind: "dir",
			name,
			children: /* @__PURE__ */ new Map(),
			ino: this.ino++
		};
		dir.children.set(key, n);
		return n;
	}
	lookupChild(dir, name) {
		return dir.children.get(name.toLowerCase());
	}
	split(path) {
		return path.split(/[/\\]+/).filter((p) => p && p !== ".");
	}
	resolve(base, rel) {
		let r = rel.replace(/\\/g, "/");
		if (r.startsWith("/")) return this.normalize(r);
		const b = base === "/" ? "" : base.replace(/\/+$/, "");
		return this.normalize(`${b}/${r}`);
	}
	normalize(path) {
		const parts = [];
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
	walk(abs) {
		if (abs === "/") return this.root;
		let node = this.root;
		for (const p of this.split(abs)) {
			if (node.kind !== "dir") return void 0;
			const next = this.lookupChild(node, p);
			if (!next) return void 0;
			node = next;
		}
		return node;
	}
	dv() {
		return new DataView(this.mem().buffer);
	}
	heap() {
		return new Uint8Array(this.mem().buffer);
	}
	readStr(ptr, len) {
		return new TextDecoder("latin1").decode(this.heap().subarray(ptr, ptr + len));
	}
	setU8(ptr, v) {
		this.heap()[ptr] = v & 255;
	}
	setU16(ptr, v) {
		this.dv().setUint16(ptr, v & 65535, true);
	}
	setU32(ptr, v) {
		this.dv().setUint32(ptr, v >>> 0, true);
	}
	setU64(ptr, v) {
		this.dv().setBigUint64(ptr, toBig(v), true);
	}
	getU32(ptr) {
		return this.dv().getUint32(ptr, true);
	}
	writeFilestat(ptr, node) {
		const size = node.kind === "file" ? node.data.byteLength : 0;
		const ns = nowNs();
		this.setU64(ptr + 0, 1n);
		this.setU64(ptr + 8, BigInt(node.ino));
		this.setU8(ptr + 16, node.kind === "dir" ? FILETYPE.DIRECTORY : FILETYPE.REGULAR);
		this.setU64(ptr + 24, 1n);
		this.setU64(ptr + 32, BigInt(size));
		this.setU64(ptr + 40, ns);
		this.setU64(ptr + 48, ns);
		this.setU64(ptr + 56, ns);
	}
	writeFdstat(ptr, filetype) {
		this.setU8(ptr + 0, filetype);
		this.setU16(ptr + 2, 0);
		this.setU64(ptr + 8, RIGHTS_ALL);
		this.setU64(ptr + 16, RIGHTS_ALL);
	}
	allocFd(fd) {
		const n = this.nextFd++;
		this.fds.set(n, fd);
		return n;
	}
	imports() {
		const s = this;
		return {
			args_sizes_get: (argcPtr, bufPtr) => {
				let size = 0;
				for (const a of s.args) size += a.length + 1;
				s.setU32(argcPtr, s.args.length);
				s.setU32(bufPtr, size);
				return ERRNO.SUCCESS;
			},
			args_get: (argvPtr, bufPtr) => {
				const heap = s.heap();
				let p = bufPtr;
				for (let i = 0; i < s.args.length; i++) {
					s.setU32(argvPtr + i * 4, p);
					const bytes = new TextEncoder().encode(s.args[i]);
					heap.set(bytes, p);
					p += bytes.length;
					heap[p++] = 0;
				}
				return ERRNO.SUCCESS;
			},
			environ_sizes_get: (countPtr, bufPtr) => {
				let size = 0;
				for (const e of s.env) size += e.length + 1;
				s.setU32(countPtr, s.env.length);
				s.setU32(bufPtr, size);
				return ERRNO.SUCCESS;
			},
			environ_get: (envPtr, bufPtr) => {
				const heap = s.heap();
				let p = bufPtr;
				for (let i = 0; i < s.env.length; i++) {
					s.setU32(envPtr + i * 4, p);
					const bytes = new TextEncoder().encode(s.env[i]);
					heap.set(bytes, p);
					p += bytes.length;
					heap[p++] = 0;
				}
				return ERRNO.SUCCESS;
			},
			clock_time_get: (id, _prec, timePtr) => {
				if (id === 0) s.setU64(timePtr, nowNs());
				else s.setU64(timePtr, BigInt(Math.floor(performance.now() * 1e6)));
				return ERRNO.SUCCESS;
			},
			random_get: (ptr, len) => {
				crypto.getRandomValues(s.heap().subarray(ptr, ptr + toInt(len)));
				return ERRNO.SUCCESS;
			},
			proc_exit: (code) => {
				throw new WasiExit(toInt(code));
			},
			fd_prestat_get: (fd, ptr) => {
				const h = s.fds.get(fd);
				if (!h || h.kind !== "dir" || fd !== 3) return ERRNO.BADF;
				s.setU8(ptr + 0, PREOPEN_DIR);
				s.setU32(ptr + 4, 1);
				return ERRNO.SUCCESS;
			},
			fd_prestat_dir_name: (fd, ptr, len) => {
				const h = s.fds.get(fd);
				if (!h || h.kind !== "dir" || fd !== 3) return ERRNO.BADF;
				if (toInt(len) < 1) return ERRNO.INVAL;
				s.heap()[ptr] = 47;
				return ERRNO.SUCCESS;
			},
			fd_close: (fd) => {
				if (fd < 4) return ERRNO.SUCCESS;
				if (!s.fds.has(fd)) return ERRNO.BADF;
				s.fds.delete(fd);
				return ERRNO.SUCCESS;
			},
			fd_fdstat_get: (fd, ptr) => {
				const h = s.fds.get(fd);
				if (!h) return ERRNO.BADF;
				if (h.kind === "stdio") s.writeFdstat(ptr, 2);
				else if (h.kind === "dir") s.writeFdstat(ptr, FILETYPE.DIRECTORY);
				else s.writeFdstat(ptr, FILETYPE.REGULAR);
				return ERRNO.SUCCESS;
			},
			fd_filestat_get: (fd, ptr) => {
				const h = s.fds.get(fd);
				if (!h) return ERRNO.BADF;
				if (h.kind === "stdio") {
					s.writeFilestat(ptr, {
						kind: "file",
						name: "",
						data: /* @__PURE__ */ new Uint8Array(),
						ino: 0
					});
					return ERRNO.SUCCESS;
				}
				s.writeFilestat(ptr, h.node);
				return ERRNO.SUCCESS;
			},
			fd_filestat_set_size: (fd, size) => {
				const h = s.fds.get(fd);
				if (!h || h.kind !== "file") return ERRNO.BADF;
				const n = Number(toBig(size));
				const next = new Uint8Array(n);
				next.set(h.node.data.subarray(0, Math.min(n, h.node.data.length)));
				h.node.data = next;
				return ERRNO.SUCCESS;
			},
			fd_filestat_set_times: () => ERRNO.SUCCESS,
			fd_tell: (fd, ptr) => {
				const h = s.fds.get(fd);
				if (!h || h.kind !== "file") return ERRNO.BADF;
				s.setU64(ptr, BigInt(h.pos));
				return ERRNO.SUCCESS;
			},
			fd_seek: (fd, offset, whence, newPtr) => {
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
			fd_read: (fd, iovs, iovsLen, nreadPtr) => {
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
			fd_write: (fd, iovs, iovsLen, nwrittenPtr) => {
				const h = s.fds.get(fd);
				if (!h) return ERRNO.BADF;
				const heap = s.heap();
				let wrote = 0;
				const chunks = [];
				for (let i = 0; i < iovsLen; i++) {
					const buf = s.getU32(iovs + i * 8);
					const len = s.getU32(iovs + i * 8 + 4);
					chunks.push(heap.slice(buf, buf + len));
					wrote += len;
				}
				if (h.kind === "stdio") {
					const text = new TextDecoder("latin1").decode(chunks.length === 1 ? chunks[0] : concat(chunks));
					s.stdoutBuf += text;
					let nl;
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
				} else return ERRNO.ISDIR;
				s.setU32(nwrittenPtr, wrote);
				return ERRNO.SUCCESS;
			},
			fd_readdir: (fd, bufPtr, bufLen, cookie, usedPtr) => {
				const h = s.fds.get(fd);
				if (!h || h.kind !== "dir") return ERRNO.NOTDIR;
				const entries = [{
					name: ".",
					type: FILETYPE.DIRECTORY,
					ino: h.node.ino
				}, {
					name: "..",
					type: FILETYPE.DIRECTORY,
					ino: h.node.ino
				}];
				for (const child of h.node.children.values()) entries.push({
					name: child.name.toLowerCase(),
					type: child.kind === "dir" ? FILETYPE.DIRECTORY : FILETYPE.REGULAR,
					ino: child.ino
				});
				let idx = Number(toBig(cookie));
				if (idx < 0) idx = 0;
				let used = 0;
				const dv = s.dv();
				const heap = s.heap();
				while (idx < entries.length) {
					const e = entries[idx];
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
			path_open: (fd, _dirflags, pathPtr, pathLen, oflags, _rb, _ri, _fdflags, openedPtr) => {
				const h = s.fds.get(fd);
				if (!h || h.kind !== "dir" && h.kind !== "stdio") return ERRNO.NOTDIR;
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
						if (abs.includes("game") || abs.includes("WAD") || abs.includes("wad")) console.warn("[wasi] NOENT", abs);
						return ERRNO.NOENT;
					}
					if (dirOnly) {
						s.ensureDir(abs);
						node = s.walk(abs);
					} else {
						s.putFile(abs, /* @__PURE__ */ new Uint8Array());
						node = s.walk(abs);
					}
				} else if (excl && creat) return ERRNO.EXIST;
				if (!node) return ERRNO.NOENT;
				if (dirOnly && node.kind !== "dir") return ERRNO.NOTDIR;
				if (node.kind === "dir") {
					if (trunc || creat && !dirOnly && (oflags & OFLAGS_DIRECTORY) === 0 && oflags === OFLAGS_CREAT) {}
					const nfd = s.allocFd({
						kind: "dir",
						node,
						path: abs
					});
					s.setU32(openedPtr, nfd);
					return ERRNO.SUCCESS;
				}
				if (dirOnly) return ERRNO.NOTDIR;
				if (trunc) node.data = /* @__PURE__ */ new Uint8Array();
				const nfd = s.allocFd({
					kind: "file",
					node,
					path: abs,
					pos: 0
				});
				s.setU32(openedPtr, nfd);
				return ERRNO.SUCCESS;
			},
			path_filestat_get: (fd, _flags, pathPtr, pathLen, buf) => {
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
			path_create_directory: (fd, pathPtr, pathLen) => {
				const h = s.fds.get(fd);
				if (!h || h.kind !== "dir") return ERRNO.NOTDIR;
				const abs = s.resolve(h.path, s.readStr(pathPtr, pathLen));
				if (s.walk(abs)) return ERRNO.EXIST;
				s.ensureDir(abs);
				return ERRNO.SUCCESS;
			},
			path_remove_directory: (fd, pathPtr, pathLen) => {
				const h = s.fds.get(fd);
				if (!h || h.kind !== "dir") return ERRNO.NOTDIR;
				const abs = s.resolve(h.path, s.readStr(pathPtr, pathLen));
				const node = s.walk(abs);
				if (!node) return ERRNO.NOENT;
				if (node.kind !== "dir") return ERRNO.NOTDIR;
				if (node.children.size) return ERRNO.NOTEMPTY;
				return s.unlink(abs);
			},
			path_unlink_file: (fd, pathPtr, pathLen) => {
				const h = s.fds.get(fd);
				if (!h || h.kind !== "dir") return ERRNO.NOTDIR;
				return s.unlink(s.resolve(h.path, s.readStr(pathPtr, pathLen)));
			},
			path_rename: (fd, oldPtr, oldLen, newFd, newPtr, newLen) => {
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
			path_readlink: (_fd, _p, _pl, _b, _bl, used) => {
				s.setU32(used, 0);
				return ERRNO.INVAL;
			},
			poll_oneoff: (inPtr, outPtr, nsub, nevPtr) => {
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
			}
		};
	}
	unlink(abs) {
		if (abs === "/") return ERRNO.INVAL;
		const parent = this.walk(parentOf(abs));
		if (!parent || parent.kind !== "dir") return ERRNO.NOENT;
		const key = nameOf(abs).toLowerCase();
		if (!parent.children.has(key)) return ERRNO.NOENT;
		parent.children.delete(key);
		return ERRNO.SUCCESS;
	}
};
function concat(chunks) {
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
function parentOf(p) {
	const i = p.lastIndexOf("/");
	if (i <= 0) return "/";
	return p.slice(0, i);
}
function nameOf(p) {
	const i = p.lastIndexOf("/");
	return i < 0 ? p : p.slice(i + 1);
}
var GAME_ARGS = [
	"Doom2DF",
	"--like-win",
	"--rw-dir",
	"/",
	"--con-stdout",
	"--no-fbo"
];
async function fetchBuffer(url, onChunk) {
	const res = await fetch(url);
	if (!res.ok) throw new Error(`Failed to fetch ${url} (${res.status})`);
	if (!res.body || !onChunk) return res.arrayBuffer();
	const reader = res.body.getReader();
	const chunks = [];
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
var Doom2DFEngine = class {
	canvas;
	gl;
	gles;
	wasi;
	exp = null;
	raf = 0;
	running = false;
	held = /* @__PURE__ */ new Set();
	injected = [];
	keyDown;
	keyUp;
	blur;
	constructor(canvas) {
		this.canvas = canvas;
		const opts = {
			alpha: false,
			antialias: false,
			depth: true,
			stencil: true,
			preserveDrawingBuffer: true,
			powerPreference: "high-performance"
		};
		const gl = canvas.getContext("webgl2", opts) ?? canvas.getContext("webgl", opts);
		if (!gl) throw new Error("WebGL is not available");
		this.gl = gl;
		this.wasi = new WasiFs(GAME_ARGS, ["HOME=/", "USER=doom2d"]);
		this.gles = new GLES1(gl, () => this.exp.memory);
		this.wasi.attach(() => this.exp.memory);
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
	get logs() {
		return this.wasi.logs;
	}
	async load(onProgress) {
		onProgress({
			loaded: 0,
			total: 1,
			label: "Reading pack list"
		});
		const man = await (await fetch("/game/manifest.json")).json();
		const wasmUrl = "/game/Doom2DF.wasm";
		const total = man.files.reduce((s, f) => s + Math.max(f.size, 1), 0) + 86e5;
		let loaded = 0;
		const bump = (n, label) => {
			loaded += n;
			onProgress({
				loaded: Math.min(loaded, total),
				total,
				label
			});
		};
		this.wasi.ensureDir("/data");
		this.wasi.ensureDir("/data/models");
		this.wasi.ensureDir("/data/saves");
		this.wasi.ensureDir("/data/cache");
		this.wasi.ensureDir("/data/lang");
		this.wasi.ensureDir("/maps");
		this.wasi.ensureDir("/maps/megawads");
		this.wasi.ensureDir("/wads");
		this.wasi.ensureDir("/logs");
		this.wasi.ensureDir("/screenshots");
		this.wasi.ensureDir("/stats");
		const queue = [...man.files];
		const runWorker = async () => {
			while (queue.length) {
				const file = queue.shift();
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
		onProgress({
			loaded: total,
			total,
			label: "Starting engine"
		});
		const lastCalls = [];
		const wrapNs = (ns, obj, i64Returns) => {
			const out = {};
			for (const [name, fn] of Object.entries(obj)) {
				if (typeof fn !== "function") {
					out[name] = fn;
					continue;
				}
				const f = fn;
				out[name] = function wrapped(...args) {
					lastCalls.push(ns + "." + name);
					if (lastCalls.length > 60) lastCalls.shift();
					let r;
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
					if (r === void 0 || r === null) return r;
					if (typeof r === "boolean") return r ? 1 : 0;
					return r;
				};
			}
			return out;
		};
		const imports = {
			wasi_snapshot_preview1: wrapNs("wasi", this.wasi.imports(), /* @__PURE__ */ new Set()),
			gl: wrapNs("gl", this.gles.imports(), /* @__PURE__ */ new Set()),
			web: wrapNs("web", {
				now_ms: () => BigInt(Date.now()),
				set_size: (w, h) => {
					const cw = Math.max(320, w | 0);
					const ch = Math.max(240, h | 0);
					if (this.canvas.width !== cw || this.canvas.height !== ch) {
						this.canvas.width = cw;
						this.canvas.height = ch;
						this.gl.viewport(0, 0, cw, ch);
					}
				}
			}, /* @__PURE__ */ new Set(["now_ms"]))
		};
		const inst = await WebAssembly.instantiate(wasmBuf, imports);
		this.exp = inst.instance.exports;
		this.lastCalls = lastCalls;
		try {
			this.exp._initialize();
		} catch (e) {
			if (!(e instanceof WasiExit) || e.code !== 0) {
				const extra = lastCalls.slice(-12).join(" ← ");
				throw new Error((e instanceof Error ? e.message : String(e)) + " @ " + extra);
			}
		}
	}
	start() {
		if (!this.exp) throw new Error("Engine not loaded");
		try {
			this.exp.D2DF_Start();
		} catch (e) {
			const extra = (this.lastCalls ?? []).slice(-16).join(" ← ");
			if (e instanceof WasiExit) throw new Error(`Engine exited (${e.code}). Last log:\n` + this.wasi.logs.slice(-12).join("\n") + "\n@" + extra);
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
				this.running = false;
				console.error(e);
				return;
			}
			this.raf = requestAnimationFrame(loop);
		};
		this.raf = requestAnimationFrame(loop);
		this.installProbe();
		window.__d2df = {
			logs: () => this.wasi.logs.slice(),
			draws: () => this.gles.drawCalls,
			playerX: () => this.exp?.D2DF_PlayerX() ?? 0
		};
	}
	stop() {
		this.running = false;
		cancelAnimationFrame(this.raf);
		this.unbindInput();
		if (typeof window !== "undefined" && window.__controlsTest) delete window.__controlsTest;
	}
	resize(w, h) {
		this.exp?.D2DF_Resize(Math.max(320, w | 0), Math.max(240, h | 0));
	}
	setTouch(code, down) {
		this.press(code, down);
	}
	press(code, down) {
		if (!this.exp) return;
		const ik = codeToIk(code);
		if (!ik) return;
		if (down) this.held.add(code);
		else this.held.delete(code);
		this.exp.D2DF_Key(ik, down ? 1 : 0);
	}
	char(ch) {
		if (!this.exp) return;
		const c = ch.charCodeAt(0);
		if (c > 0 && c < 256) this.exp.D2DF_Char(c);
	}
	releaseAll() {
		if (!this.exp) return;
		for (const c of [...this.held]) this.press(c, false);
		for (const c of this.injected) {
			const ik = codeToIk(c);
			if (ik) this.exp.D2DF_Key(ik, 0);
		}
		this.injected = [];
	}
	bindInput() {
		window.addEventListener("keydown", this.keyDown);
		window.addEventListener("keyup", this.keyUp);
		window.addEventListener("blur", this.blur);
	}
	unbindInput() {
		window.removeEventListener("keydown", this.keyDown);
		window.removeEventListener("keyup", this.keyUp);
		window.removeEventListener("blur", this.blur);
		this.releaseAll();
	}
	installProbe() {
		window.__controlsTest = {
			getX: () => this.exp?.D2DF_PlayerX() ?? 0,
			getVelX: () => this.exp?.D2DF_PlayerVelX() ?? 0,
			getSpeed: () => Math.abs(this.exp?.D2DF_PlayerVelX() ?? 0),
			getYaw: () => -(this.exp?.D2DF_PlayerX() ?? 0),
			setKeys: (codes) => {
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
			}
		};
	}
};
function PadBtn({ label, sub, code, onKey, wide }) {
	const fire = (0, import_react.useCallback)((down) => (e) => {
		e.preventDefault();
		e.currentTarget.setPointerCapture(e.pointerId);
		onKey(code, down);
	}, [code, onKey]);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
		type: "button",
		className: "select-none touch-none rounded-md border border-border bg-bg-elevated/90 text-fg min-h-11 min-w-11 px-3 py-2 text-xs font-medium tracking-wide active:bg-accent active:text-accent-fg " + (wide ? "col-span-2" : ""),
		onPointerDown: fire(true),
		onPointerUp: fire(false),
		onPointerCancel: fire(false),
		"aria-label": label,
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
			className: "block leading-tight",
			children: label
		}), sub ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
			className: "block text-xs text-fg-muted",
			children: sub
		}) : null]
	});
}
function TouchPad({ onKey }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "pointer-events-auto flex w-full items-end justify-between gap-4 px-3 pt-2 safe-pad-b md:hidden",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
			className: "grid grid-cols-3 gap-2",
			children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(PadBtn, {
					label: "Look",
					sub: "W",
					code: "KeyW",
					onKey
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(PadBtn, {
					label: "Left",
					sub: "A",
					code: "KeyA",
					onKey
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(PadBtn, {
					label: "Look",
					sub: "S",
					code: "KeyS",
					onKey
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(PadBtn, {
					label: "Right",
					sub: "D",
					code: "KeyD",
					onKey
				})
			]
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
			className: "grid grid-cols-2 gap-2",
			children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(PadBtn, {
					label: "Jump",
					sub: "Space",
					code: "Space",
					onKey,
					wide: true
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(PadBtn, {
					label: "Fire",
					sub: "H",
					code: "KeyH",
					onKey
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(PadBtn, {
					label: "Use",
					sub: "J",
					code: "KeyJ",
					onKey
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(PadBtn, {
					label: "Menu",
					sub: "Esc",
					code: "Escape",
					onKey
				})
			]
		})]
	});
}
var BINDS = [
	{
		keys: "A / D",
		action: "Move"
	},
	{
		keys: "W / S",
		action: "Look"
	},
	{
		keys: "Space",
		action: "Jump"
	},
	{
		keys: "H",
		action: "Fire"
	},
	{
		keys: "J",
		action: "Use"
	},
	{
		keys: "Esc",
		action: "Menu"
	}
];
function GameView() {
	const canvasRef = (0, import_react.useRef)(null);
	const wrapRef = (0, import_react.useRef)(null);
	const engineRef = (0, import_react.useRef)(null);
	const [phase, setPhase] = (0, import_react.useState)("boot");
	const [progress, setProgress] = (0, import_react.useState)({
		loaded: 0,
		total: 1,
		label: "Starting"
	});
	const [error, setError] = (0, import_react.useState)(null);
	const [hint, setHint] = (0, import_react.useState)(true);
	(0, import_react.useEffect)(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		let cancelled = false;
		const engine = new Doom2DFEngine(canvas);
		engineRef.current = engine;
		canvas.width = 640;
		canvas.height = 480;
		(async () => {
			try {
				await engine.load((p) => {
					if (!cancelled) setProgress({ ...p });
				});
				if (!cancelled) setPhase("ready");
			} catch (e) {
				if (cancelled) return;
				const msg = e instanceof Error ? e.message : String(e);
				const tail = engine.logs.slice(-16).join("\n");
				setError(tail ? `${msg}\n\n${tail}` : msg);
				setPhase("error");
			}
		})();
		return () => {
			cancelled = true;
			engine.stop();
			engineRef.current = null;
		};
	}, []);
	(0, import_react.useEffect)(() => {
		const wrap = wrapRef.current;
		const canvas = canvasRef.current;
		if (!wrap || !canvas) return;
		const fit = () => {
			const r = wrap.getBoundingClientRect();
			const s = Math.min(r.width / 640, r.height / 480);
			const w = Math.max(320, Math.floor(640 * s));
			const h = Math.max(240, Math.floor(480 * s));
			canvas.style.width = `${w}px`;
			canvas.style.height = `${h}px`;
		};
		const ro = new ResizeObserver(fit);
		ro.observe(wrap);
		fit();
		return () => ro.disconnect();
	}, []);
	const play = (0, import_react.useCallback)(() => {
		const engine = engineRef.current;
		if (!engine) return;
		try {
			engine.start();
			setPhase("running");
			window.setTimeout(() => setHint(false), 6e3);
		} catch (e) {
			const msg = e instanceof Error ? e.message : String(e);
			const tail = engine.logs.slice(-16).join("\n");
			setError(tail ? `${msg}\n\n${tail}` : msg);
			setPhase("error");
		}
	}, []);
	const onTouch = (0, import_react.useCallback)((code, down) => {
		engineRef.current?.setTouch(code, down);
	}, []);
	const pct = progress.total > 0 ? Math.min(100, Math.round(progress.loaded / progress.total * 100)) : 0;
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "relative flex h-dvh min-h-dvh w-full flex-col overflow-hidden bg-bg text-fg",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				ref: wrapRef,
				className: "relative flex min-h-0 flex-1 items-center justify-center bg-bg",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("canvas", {
						ref: canvasRef,
						className: "canvas-pixel touch-none bg-bg",
						width: 640,
						height: 480,
						tabIndex: 0,
						"aria-label": "Doom2D Forever"
					}),
					phase !== "running" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
						className: "absolute inset-0 flex items-center justify-center bg-bg/92 px-5",
						children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "flex w-full max-w-md flex-col gap-6 rounded-2xl border border-border bg-bg-elevated p-6 shadow-panel sm:p-8",
							children: [
								/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("header", {
									className: "flex flex-col gap-2",
									children: [
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
											className: "text-xs font-medium uppercase tracking-widest text-accent",
											children: "FreePascal · WebAssembly"
										}),
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
											className: "font-display text-3xl font-semibold leading-tight tracking-tight text-balance sm:text-4xl",
											children: "Doom2D Forever"
										}),
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
											className: "text-sm leading-normal text-pretty text-fg-muted",
											children: "The original FreePascal engine in the browser. Campaign MAP01 loads after you hit Play."
										})
									]
								}),
								phase === "boot" && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
									className: "flex flex-col gap-3",
									children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
										className: "flex items-center justify-between text-xs text-fg-subtle",
										children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
											className: "truncate pr-3",
											children: progress.label
										}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
											className: "tabular-nums",
											children: [pct, "%"]
										})]
									}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
										className: "h-1.5 overflow-hidden rounded-full bg-bg-subtle",
										children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
											className: "h-full rounded-full bg-accent transition-[width] duration-200",
											style: { width: `${pct}%` }
										})
									})]
								}),
								phase === "ready" && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Button, {
									size: "lg",
									onClick: play,
									className: "w-full",
									children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Play, {
										className: "size-4",
										strokeWidth: 2
									}), "Play"]
								}),
								phase === "error" && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
									className: "flex flex-col gap-3",
									children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
										className: "text-sm text-danger",
										children: "Could not start the engine."
									}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("pre", {
										className: "max-h-40 overflow-auto rounded-md bg-bg p-3 font-mono text-xs leading-relaxed text-fg-muted",
										children: error
									})]
								}),
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)("dl", {
									className: "grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3",
									children: BINDS.map((b) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
										className: "flex flex-col",
										children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("dt", {
											className: "font-medium text-fg",
											children: b.keys
										}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("dd", {
											className: "text-xs text-fg-muted",
											children: b.action
										})]
									}, b.keys))
								})
							]
						})
					}),
					phase === "running" && hint && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "pointer-events-none absolute top-3 left-1/2 hidden -translate-x-1/2 rounded-md border border-border bg-bg-elevated/85 px-3 py-1.5 text-xs text-fg-muted md:flex md:items-center md:gap-2",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Keyboard, {
							className: "size-3.5",
							strokeWidth: 2
						}), "A D move · Space jump · H fire · Esc menu"]
					}),
					phase === "boot" && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "sr-only",
						"aria-live": "polite",
						children: [
							"Loading ",
							pct,
							"%"
						]
					})
				]
			}),
			phase === "running" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TouchPad, { onKey: onTouch }),
			phase === "boot" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "pointer-events-none absolute right-4 bottom-4 text-fg-subtle",
				children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(LoaderCircle, {
					className: "size-5 animate-spin",
					strokeWidth: 2
				})
			})
		]
	});
}
function Home() {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(GameView, {});
}
//#endregion
export { Home as component };
