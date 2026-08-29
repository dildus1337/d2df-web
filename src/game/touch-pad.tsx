import { useCallback, type PointerEvent } from "react";

type Props = {
  onKey: (code: string, down: boolean) => void;
};

function PadBtn({
  label,
  sub,
  code,
  onKey,
  wide,
}: {
  label: string;
  sub?: string;
  code: string;
  onKey: (code: string, down: boolean) => void;
  wide?: boolean;
}) {
  const fire = useCallback(
    (down: boolean) => (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      onKey(code, down);
    },
    [code, onKey],
  );
  return (
    <button
      type="button"
      className={
        "select-none touch-none rounded-md border border-border bg-bg-elevated/90 text-fg " +
        "min-h-11 min-w-11 px-3 py-2 text-xs font-medium tracking-wide " +
        "active:bg-accent active:text-accent-fg " +
        (wide ? "col-span-2" : "")
      }
      onPointerDown={fire(true)}
      onPointerUp={fire(false)}
      onPointerCancel={fire(false)}
      aria-label={label}
    >
      <span className="block leading-tight">{label}</span>
      {sub ? <span className="block text-xs text-fg-muted">{sub}</span> : null}
    </button>
  );
}

export function TouchPad({ onKey }: Props) {
  return (
    <div className="pointer-events-auto flex w-full items-end justify-between gap-4 px-3 pt-2 safe-pad-b md:hidden">
      <div className="grid grid-cols-3 gap-2">
        <span />
        <PadBtn label="Look" sub="W" code="KeyW" onKey={onKey} />
        <span />
        <PadBtn label="Left" sub="A" code="KeyA" onKey={onKey} />
        <PadBtn label="Look" sub="S" code="KeyS" onKey={onKey} />
        <PadBtn label="Right" sub="D" code="KeyD" onKey={onKey} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <PadBtn label="Jump" sub="Space" code="Space" onKey={onKey} wide />
        <PadBtn label="Fire" sub="H" code="KeyH" onKey={onKey} />
        <PadBtn label="Use" sub="J" code="KeyJ" onKey={onKey} />
        <PadBtn label="Menu" sub="Esc" code="Escape" onKey={onKey} />
      </div>
    </div>
  );
}
