/** jsxm (MIT, https://github.com/a1k0n/jsxm) — FastTracker 2 XM player.
 *
 * Loaded as classic <script> from /game/jsxm/ (not bundled). The app
 * sets package.json "sideEffects": false, so ESM `import "./xm.js"` is
 * dropped from the production build — that's why preview (vite dev)
 * had music and the published link only had WAV SFX.
 */

export type XMPlayerApi = {
  init: () => void;
  load: (buf: ArrayBuffer) => boolean;
  play: () => void;
  pause: () => void;
  stop: () => void;
  audioctx?: AudioContext;
  destination?: AudioNode;
  gainNode?: GainNode;
  setVolume?: (v: number) => void;
  playing: boolean;
};

function inject(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.async = false;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("failed to load " + src));
    document.head.appendChild(s);
  });
}

let loading: Promise<XMPlayerApi | null> | null = null;

export function getXMPlayer(): XMPlayerApi | null {
  if (typeof globalThis === "undefined") return null;
  const g = globalThis as unknown as { XMPlayer?: XMPlayerApi };
  return g.XMPlayer ?? null;
}

export function ensureXMPlayer(): Promise<XMPlayerApi | null> {
  const have = getXMPlayer();
  if (have) return Promise.resolve(have);
  if (typeof document === "undefined") return Promise.resolve(null);
  if (!loading) {
    loading = (async () => {
      try {
        await inject("/game/jsxm/xm.js");
        await inject("/game/jsxm/xmeffects.js");
      } catch (e) {
        console.info("[snd] xm script: " + (e instanceof Error ? e.message : String(e)));
        return null;
      }
      return getXMPlayer();
    })();
  }
  return loading;
}
