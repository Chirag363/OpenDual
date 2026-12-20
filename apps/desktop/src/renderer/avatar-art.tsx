// The built-in avatar pack: one round, soft-coloured world with a dark ink character and paper-white eyes.
// Every preset shares the same 64px grid, palette and face language, so the set reads as a family at any size.
import type { ReactElement } from "react";
import type { CounterpartAvatarPreset } from "@opendual/protocol";
import { counterpartAvatarPresets } from "@opendual/protocol";

const meta: Record<CounterpartAvatarPreset, { label: string; draw: () => ReactElement }> = {
  sprout: {
    label: "Sprout",
    draw: () => <>
      <circle cx="32" cy="34" r="24" className="glow" />
      <path d="M31 20c-1-7-8-11-15-9 1 7 8 11 15 9Z" className="ink" />
      <path d="M33 19c2-6 8-9 14-7-2 6-8 9-14 7Z" className="soft" />
      <path d="M17 38c0-10 5-18 15-18s15 8 15 18c0 10-5 17-15 17s-15-7-15-17Z" className="ink" />
      <ellipse cx="26.5" cy="37" rx="1.8" ry="2.6" className="paper" />
      <ellipse cx="37.5" cy="37" rx="1.8" ry="2.6" className="paper" />
      <path d="M29 43c1.7 1.2 4.3 1.2 6 0" className="stroke-paper" strokeWidth="1.6" />
    </>,
  },
  orbit: {
    label: "Orbit",
    draw: () => <>
      <circle cx="32" cy="32" r="25" className="glow" />
      <ellipse cx="32" cy="34" rx="25" ry="8.5" className="stroke-ink" strokeWidth="2.2" transform="rotate(-22 32 34)" />
      <circle cx="32" cy="33" r="14" className="ink" />
      <ellipse cx="27" cy="32" rx="1.8" ry="2.6" className="paper" />
      <ellipse cx="37" cy="32" rx="1.8" ry="2.6" className="paper" />
      <circle cx="52" cy="24" r="2.6" className="paper" />
      <circle cx="11" cy="43" r="2" className="soft" />
    </>,
  },
  bloom: {
    label: "Bloom",
    draw: () => <>
      <g className="soft">
        {[0, 60, 120, 180, 240, 300].map((angle) => <ellipse key={angle} cx="32" cy="18.5" rx="7.5" ry="10.5" transform={`rotate(${angle} 32 32)`} />)}
      </g>
      <circle cx="32" cy="32" r="13.5" className="ink" />
      <ellipse cx="27" cy="31.5" rx="1.8" ry="2.6" className="paper" />
      <ellipse cx="37" cy="31.5" rx="1.8" ry="2.6" className="paper" />
      <path d="M29.5 37c1.5 1 3.5 1 5 0" className="stroke-paper" strokeWidth="1.5" />
    </>,
  },
  wave: {
    label: "Wave",
    draw: () => <>
      <circle cx="32" cy="27" r="22" className="glow" />
      <path d="M9 42c5-4 9-4 14 0s9 4 14 0 9-4 14 0 7 3 7 3v8c-3 2-6 2-9 0s-9-4-14 0-9 4-14 0-9-4-14 0-5 1-7 0v-8s2-2 9-3Z" className="soft" />
      <path d="M11 49c4-3 7-3 11 0s7 3 11 0 7-3 11 0 6 2 9 1" className="stroke-paper" strokeWidth="2" />
      <circle cx="32" cy="28" r="15" className="ink" />
      <ellipse cx="27" cy="27" rx="1.8" ry="2.6" className="paper" />
      <ellipse cx="37" cy="27" rx="1.8" ry="2.6" className="paper" />
    </>,
  },
  spark: {
    label: "Spark",
    draw: () => <>
      <circle cx="32" cy="32" r="25" className="glow" />
      <path d="M32 8c2.5 11 7 15.5 18 18-11 2.5-15.5 7-18 18-2.5-11-7-15.5-18-18 11-2.5 15.5-7 18-18Z" className="ink" transform="translate(0 3)" />
      <ellipse cx="27.5" cy="32" rx="1.8" ry="2.6" className="paper" />
      <ellipse cx="36.5" cy="32" rx="1.8" ry="2.6" className="paper" />
      <circle cx="52" cy="14" r="2.2" className="paper" />
      <circle cx="11" cy="51" r="1.8" className="soft" />
    </>,
  },
  moss: {
    label: "Moss",
    draw: () => <>
      <circle cx="32" cy="34" r="24" className="glow" />
      <circle cx="20" cy="23" r="5" className="soft" />
      <circle cx="32" cy="19" r="7" className="soft" />
      <circle cx="44" cy="23" r="5" className="soft" />
      <path d="M11 36c0-9 9-15 21-15s21 6 21 15-9 15-21 15-21-6-21-15Z" className="ink" />
      <ellipse cx="26.5" cy="35" rx="1.8" ry="2.6" className="paper" />
      <ellipse cx="37.5" cy="35" rx="1.8" ry="2.6" className="paper" />
      <path d="M29 41c2 1.2 4 1.2 6 0" className="stroke-paper" strokeWidth="1.5" />
    </>,
  },
  ember: {
    label: "Ember",
    draw: () => <>
      <circle cx="32" cy="34" r="25" className="glow" />
      <path d="M32 7c3 8 14 13 14 27 0 11-6 19-14 19s-14-8-14-19c0-8 4-15 9-20 0 5 1 8 3 10 0-7 0-12 2-17Z" className="ink" />
      <ellipse cx="27" cy="36" rx="1.8" ry="2.6" className="paper" />
      <ellipse cx="37" cy="36" rx="1.8" ry="2.6" className="paper" />
      <path d="M30 44c1.4.9 2.6.9 4 0" className="stroke-paper" strokeWidth="1.5" />
      <circle cx="51" cy="16" r="2.2" className="paper" />
    </>,
  },
  prism: {
    label: "Prism",
    draw: () => <>
      <circle cx="32" cy="32" r="25" className="glow" />
      <path d="M32 8 52 20v24L32 56 12 44V20Z" className="ink" />
      <path d="M32 12v7l13 8v7" className="stroke-soft" strokeWidth="1.8" />
      <ellipse cx="27" cy="33" rx="1.8" ry="2.6" className="paper" />
      <ellipse cx="37" cy="33" rx="1.8" ry="2.6" className="paper" />
      <path d="M29.5 39c1.5 1 3.5 1 5 0" className="stroke-paper" strokeWidth="1.5" />
    </>,
  },
  ripple: {
    label: "Ripple",
    draw: () => <>
      <circle cx="32" cy="32" r="26" className="stroke-soft" strokeWidth="2" />
      <circle cx="32" cy="32" r="21" className="stroke-paper" strokeWidth="2.6" />
      <circle cx="32" cy="32" r="13.5" className="ink" />
      <ellipse cx="27" cy="31" rx="1.8" ry="2.6" className="paper" />
      <ellipse cx="37" cy="31" rx="1.8" ry="2.6" className="paper" />
      <path d="M29.5 37c1.5 1 3.5 1 5 0" className="stroke-paper" strokeWidth="1.5" />
    </>,
  },
  pebble: {
    label: "Pebble",
    draw: () => <>
      <circle cx="32" cy="34" r="24" className="glow" />
      <path d="M11 37c0-11 8-19 21-19s21 8 21 19c0 8-9 13-21 13s-21-5-21-13Z" className="ink" />
      <path d="M19 28c2-5 6-8 11-8" className="stroke-paper" strokeWidth="2" />
      <ellipse cx="26.5" cy="36" rx="1.8" ry="2.6" className="paper" />
      <ellipse cx="37.5" cy="36" rx="1.8" ry="2.6" className="paper" />
      <path d="M29.5 42c1.5 1 3.5 1 5 0" className="stroke-paper" strokeWidth="1.5" />
    </>,
  },
  comet: {
    label: "Comet",
    draw: () => <>
      <circle cx="32" cy="32" r="25" className="glow" />
      <path d="M22 25C10 29 5 42 7 56c11-1 19-10 22-21Z" className="paper" />
      <circle cx="35" cy="29" r="15" className="ink" />
      <ellipse cx="30" cy="28" rx="1.8" ry="2.6" className="paper" />
      <ellipse cx="40" cy="28" rx="1.8" ry="2.6" className="paper" />
      <path d="M32.5 34c1.5 1 3.5 1 5 0" className="stroke-paper" strokeWidth="1.5" />
      <circle cx="53" cy="47" r="2.2" className="paper" />
    </>,
  },
  clover: {
    label: "Clover",
    draw: () => <>
      <circle cx="32" cy="32" r="25" className="glow" />
      <circle cx="32" cy="20" r="11" className="ink" />
      <circle cx="44" cy="32" r="11" className="ink" />
      <circle cx="32" cy="44" r="11" className="ink" />
      <circle cx="20" cy="32" r="11" className="ink" />
      <circle cx="32" cy="32" r="12" className="ink" />
      <path d="M21 22c2-3 5-5 8-5" className="stroke-paper" strokeWidth="1.8" />
      <ellipse cx="27" cy="32" rx="1.8" ry="2.6" className="paper" />
      <ellipse cx="37" cy="32" rx="1.8" ry="2.6" className="paper" />
      <path d="M29.5 38c1.5 1 3.5 1 5 0" className="stroke-paper" strokeWidth="1.5" />
    </>,
  },
};

export const avatarPresets = counterpartAvatarPresets.map((id) => ({ id, label: meta[id].label }));

export function avatarPresetLabel(id: CounterpartAvatarPreset): string {
  return meta[id].label;
}

export function AvatarArt({ preset }: { preset: CounterpartAvatarPreset }) {
  return <svg className="avatar-art" viewBox="0 0 64 64" aria-hidden="true" focusable="false">{meta[preset].draw()}</svg>;
}
