import type { KeyboardEvent, PointerEvent, RefObject } from "react";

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
export function PanelEdge({ box, done }: { box: RefObject<HTMLDivElement | null>; done: (width: number) => void }) {
  // The panel as drawn, which a small window keeps narrower than the owner chose.
  const drawn = () => box.current?.querySelector(":scope > .profile-panel")?.getBoundingClientRect().width ?? PANEL_WIDTH;
  return <div className="panel-edge" role="separator" aria-orientation="vertical" aria-label="Panel width" tabIndex={0} title="Drag to resize"
    onPointerDown={(event: PointerEvent<HTMLDivElement>) => { if (!event.button) { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); } }}
    onPointerMove={(event: PointerEvent<HTMLDivElement>) => {
      // Written straight to the page while it moves, so the chat is not drawn again for every pixel.
      if (event.currentTarget.hasPointerCapture(event.pointerId)) box.current?.style.setProperty("--panel-width", `${panelWidthOf(window.innerWidth - event.clientX)}px`);
    }}
    onLostPointerCapture={() => done(panelWidthOf(drawn()))}
    onDoubleClick={() => done(PANEL_WIDTH)}
    onKeyDown={(event: KeyboardEvent) => {
      const step = event.key === "ArrowLeft" ? 24 : event.key === "ArrowRight" ? -24 : 0;
      if (!step) return;
      event.preventDefault();
      done(panelWidthOf(drawn() + step));
    }} />;
}
