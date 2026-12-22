import type { CSSProperties } from "react";

const R = 92;
/** How far apart the centres are at each step. The last one is the logo: each circle reaches the other's centre. */
const apart = [2 * R + 24, 156, 122, R];
const short = (text: string, most: number) => text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text;
const at = (x: number) => ({ transform: `translateX(${x}px)` }) as CSSProperties;

/** You and your Dual, closer with every step of setup. It repeats what the steps say, so screen readers skip it. */
export function TwoCircles({ step, name, place, title, model, folder }: { step: number; name: string; place: string; /** What the Dual is at work. */ title?: string; model?: string; folder?: string }) {
  const distance = apart[step] ?? R;
  const left = 200 - distance / 2;
  // The part of your circle the Dual's does not cover.
  const open = Math.min(distance, 2 * R);
  const letters = Math.floor(open / 10);
  return <svg className="two-circles" data-awake={model ? "" : undefined} viewBox="0 0 400 200" aria-hidden="true">
    <g style={at(left)}>
      <circle className="circle-you" cx="0" cy="100" r={R} />
      <g style={at(open / 2 - R)}>
        <text className="circle-name" y="100">{short(name || "You", letters)}</text>
        <text className="circle-fact" y="120">{name ? short(place, letters + 2) : ""}</text>
      </g>
    </g>
    <g style={at(200 + distance / 2)}>
      <circle className="circle-dual" cx="0" cy="100" r={R} />
      <text className="circle-name" y={folder ? 90 : 100}>{title ? short(title, 17) : "Your Dual"}</text>
      <text className="circle-fact" y={folder ? 112 : 120}>{model ? short(model, 22) : "Not awake yet"}</text>
      {folder && <text className="circle-fact" y="130">{short(folder, 20)}</text>}
    </g>
  </svg>;
}
