# Project instructions — Doom2D Forever web port

User-facing product: the **original** Doom2D Forever engine (FreePascal)
compiled to WebAssembly, hosted in this TanStack Start app. Not a clone.

## Docs that must stay in sync

Two files at the repo root are living documents. **Update both in the same
turn as any user-visible or engine/host change** — do not wait to be asked.

| File | What goes there |
|------|-----------------|
| [WEB-PORT.md](WEB-PORT.md) | How the port works and how to repeat it: architecture, Pascal patches, JS host, WASI, GLES1/textures, WebAudio/jsxm, ENet/UDP-relay, pitfalls, checklist. |
| [changelog.md](changelog.md) | User-facing history (Keep a Changelog). New work → `## Unreleased`; after a commit to `main`, move the entry under a dated heading with the commit hash. |

Triggers (non-exhaustive): sound, music, textures, GL/WebGL, WASI/FS, input,
wasm build flags, autoplay, production-vs-preview diffs, multiplayer, ENet,
UDP relay, new pitfalls.

Skip the docs only for pure chore (format, comments, gitignore of build junk).

Do **not** commit `tools/d2df-wasm-build/`, `.vercel/` churn, or the nested
`vendor/Doom2D-Forever` submodule to the official Doom2D origin. Pascal sources
are CP1251 — patch via latin-1, never UTF-8 rewrite.

Auth/db stay OFF. Preview stays on `0.0.0.0:8080` via `startup.sh` / `npm run dev`.
