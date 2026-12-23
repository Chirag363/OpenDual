import { useRef, type KeyboardEvent, type PointerEvent, type RefObject } from "react";

const PANEL_WIDTH = 400;
/** The narrowest its tabs fit in. */
const MIN_WIDTH = 392;
const MAX_WIDTH = 1_600;
/** Wide enough to read and click a web page in. */
export const ROOMY_WIDTH = 720;
const KEY = "opendual.panel-width";

export const panelWidthOf = (value: unknown): number => {
  const width = Math.round(Number(value));
  return value !== null && value !== "" && Number.isFinite(width) ? Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)) : PANEL_WIDTH;
};
export function savedPanelWidth(): number {
  try { return panelWidthOf(localStorage.getItem(KEY)); } catch { return PANEL_WIDTH; }
}
export function savePanelWidth(width: number): void {
  try { localStorage.setItem(KEY, String(width)); } catch { /* the usual width next time */ }
}

/** The right panel's edge: drag it, use the arrow keys, or double-click for the usual width. */
export function PanelEdge({ box, width, done }: { box: RefObject<HTMLDivElement | null>; width: number; done: (width: number) => void }) {
  // The panel as drawn, which a small window keeps narrower than the owner chose.
  const drawn = () => box.current?.querySelector(":scope > .profile-panel")?.getBoundingClientRect().width ?? PANEL_WIDTH;
  const moved = useRef(false);
  const finish = (next: number) => {
    // React leaves a width it already knows alone, so what the drag wrote is replaced here.
    box.current?.style.setProperty("--panel-width", `${next}px`);
    done(next);
  };
  return <div className="panel-edge" role="separator" aria-orientation="vertical" aria-label="Panel width" aria-valuenow={width} aria-valuemin={MIN_WIDTH} aria-valuemax={MAX_WIDTH} tabIndex={0} title="Drag to resize"
    onPointerDown={(event: PointerEvent<HTMLDivElement>) => { if (!event.button) { event.preventDefault(); moved.current = false; event.currentTarget.setPointerCapture(event.pointerId); } }}
    onPointerMove={(event: PointerEvent<HTMLDivElement>) => {
      // Written straight to the page while it moves, so the chat is not drawn again for every pixel.
      if (!event.currentTarget.hasPointerCapture(event.pointerId) || !event.movementX) return;
      moved.current = true;
      box.current?.style.setProperty("--panel-width", `${panelWidthOf(window.innerWidth - event.clientX)}px`);
    }}
    onLostPointerCapture={() => { if (moved.current) finish(panelWidthOf(drawn())); }}
    onDoubleClick={() => finish(PANEL_WIDTH)}
    onKeyDown={(event: KeyboardEvent) => {
      const step = event.key === "ArrowLeft" ? 24 : event.key === "ArrowRight" ? -24 : 0;
      if (!step) return;
      event.preventDefault();
      finish(panelWidthOf(drawn() + step));
    }} />;
}
