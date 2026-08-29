import "./vendor/xm.js";
import "./vendor/xmeffects.js";

/** jsxm (MIT, https://github.com/a1k0n/jsxm) — FastTracker 2 XM player. */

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

export function getXMPlayer(): XMPlayerApi | null {
  if (typeof globalThis === "undefined") return null;
  const g = globalThis as unknown as { XMPlayer?: XMPlayerApi };
  return g.XMPlayer ?? null;
}
