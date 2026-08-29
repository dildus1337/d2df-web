import { useCallback, useEffect, useRef, useState } from "react";
import { Play, Keyboard, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Doom2DFEngine, type LoadProgress } from "./engine";
import { TouchPad } from "./touch-pad";

type Phase = "boot" | "ready" | "running" | "error";

const BINDS = [
  { keys: "A / D", action: "Move" },
  { keys: "W / S", action: "Look" },
  { keys: "Space", action: "Jump" },
  { keys: "H", action: "Fire" },
  { keys: "J", action: "Use" },
  { keys: "Esc", action: "Menu" },
];

export function GameView() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Doom2DFEngine | null>(null);
  const [phase, setPhase] = useState<Phase>("boot");
  const [progress, setProgress] = useState<LoadProgress>({ loaded: 0, total: 1, label: "Starting" });
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState(true);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    const engine = new Doom2DFEngine(canvas);
    engineRef.current = engine;
    canvas.width = 640;
    canvas.height = 480;
    void (async () => {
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

  useEffect(() => {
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

  const play = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    void (async () => {
      try {
        await engine.start();
        setPhase("running");
        window.setTimeout(() => setHint(false), 6000);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const tail = engine.logs.slice(-16).join("\n");
        setError(tail ? `${msg}\n\n${tail}` : msg);
        setPhase("error");
      }
    })();
  }, []);

  const onTouch = useCallback((code: string, down: boolean) => {
    engineRef.current?.setTouch(code, down);
  }, []);

  const pct = progress.total > 0 ? Math.min(100, Math.round((progress.loaded / progress.total) * 100)) : 0;

  return (
    <div className="relative flex h-dvh min-h-dvh w-full flex-col overflow-hidden bg-bg text-fg">
      <div ref={wrapRef} className="relative flex min-h-0 flex-1 items-center justify-center bg-bg">
        <canvas
          ref={canvasRef}
          className="canvas-pixel touch-none bg-bg"
          width={640}
          height={480}
          tabIndex={0}
          aria-label="Doom2D Forever"
        />
        {phase !== "running" && (
          <div className="absolute inset-0 flex items-center justify-center bg-bg/92 px-5">
            <div className="flex w-full max-w-md flex-col gap-6 rounded-2xl border border-border bg-bg-elevated p-6 shadow-panel sm:p-8">
              <header className="flex flex-col gap-2">
                <p className="text-xs font-medium uppercase tracking-widest text-accent">
                  FreePascal · WebAssembly
                </p>
                <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight text-balance sm:text-4xl">
                  Doom2D Forever
                </h1>
                <p className="text-sm leading-normal text-pretty text-fg-muted">
                  The original FreePascal engine in the browser. Campaign MAP01
                  loads after Play. Esc opens the menu — Network talks to native
                  Doom2D Forever servers through a UDP relay.
                </p>
              </header>

              {phase === "boot" && (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between text-xs text-fg-subtle">
                    <span className="truncate pr-3">{progress.label}</span>
                    <span className="tabular-nums">{pct}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-bg-subtle">
                    <div
                      className="h-full rounded-full bg-accent transition-[width] duration-200"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              )}

              {phase === "ready" && (
                <Button size="lg" onClick={play} className="w-full">
                  <Play className="size-4" strokeWidth={2} />
                  Play
                </Button>
              )}

              {phase === "error" && (
                <div className="flex flex-col gap-3">
                  <p className="text-sm text-danger">Could not start the engine.</p>
                  <pre className="max-h-40 overflow-auto rounded-md bg-bg p-3 font-mono text-xs leading-relaxed text-fg-muted">
                    {error}
                  </pre>
                </div>
              )}

              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
                {BINDS.map((b) => (
                  <div key={b.keys} className="flex flex-col">
                    <dt className="font-medium text-fg">{b.keys}</dt>
                    <dd className="text-xs text-fg-muted">{b.action}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        )}

        {phase === "running" && hint && (
          <div className="pointer-events-none absolute top-3 left-1/2 hidden -translate-x-1/2 rounded-md border border-border bg-bg-elevated/85 px-3 py-1.5 text-xs text-fg-muted md:flex md:items-center md:gap-2">
            <Keyboard className="size-3.5" strokeWidth={2} />
            A D move · Space jump · H fire · Esc menu
          </div>
        )}

        {phase === "boot" && (
          <div className="sr-only" aria-live="polite">
            Loading {pct}%
          </div>
        )}
      </div>

      {phase === "running" && <TouchPad onKey={onTouch} />}

      {phase === "boot" && (
        <div className="pointer-events-none absolute right-4 bottom-4 text-fg-subtle">
          <LoaderCircle className="size-5 animate-spin" strokeWidth={2} />
        </div>
      )}
    </div>
  );
}
