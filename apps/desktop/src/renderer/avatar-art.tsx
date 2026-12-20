// Built-in counterpart avatars: matte paper-cut studio marks on a 64px grid.
// Each preset has its own silhouette, container shape, proportion, expression and subtle motion,
// sharing one ink-and-paper print palette driven by the counterpart's signature colour (--cp).
import type { ReactElement } from "react";
import type { CounterpartAvatarPreset } from "@opendual/protocol";
import { counterpartAvatarPresets } from "@opendual/protocol";

export type AvatarShape = "circle" | "squircle" | "arch" | "pebble" | "diamond";
export type AvatarScale = "compact" | "regular" | "bold";
export type AvatarAnim = "sway" | "orbit" | "float" | "wave" | "flicker" | "tilt";

export interface AvatarMeta {
  label: string;
  shape: AvatarShape;
  scale: AvatarScale;
  anim: AvatarAnim;
  /** Stagger index (0..9) so eyes never blink in unison across a grid. */
  delay: number;
  draw: () => ReactElement;
}

const meta: Record<CounterpartAvatarPreset, AvatarMeta> = {
  // --- Original 12, redesigned with distinct silhouettes and expressions ---
  sprout: {
    label: "Sprout",
    shape: "circle",
    scale: "regular",
    anim: "sway",
    delay: 0,
    draw: () => <>
      <rect x="20" y="42" width="24" height="14" rx="5" className="ink" />
      <rect x="17" y="38" width="30" height="7" rx="3" className="soft" />
      <g className="av-part">
        <path d="M32 39V25" className="stroke-ink" strokeWidth="3.2" />
        <path d="M31 28c-2-10-12-14-19-10 3 10 11 13 19 10Z" className="ink" />
        <path d="M27 25c-4-3-8-4-11-4" className="stroke-paper" strokeWidth="1.4" />
        <path d="M33 25c2-9 10-14 17-10-2 9-9 13-17 10Z" className="soft" />
      </g>
      <g className="av-eyes">
        <circle cx="27.5" cy="49" r="1.8" className="paper" />
        <circle cx="36.5" cy="49" r="1.8" className="paper" />
      </g>
    </>,
  },
  orbit: {
    label: "Orbit",
    shape: "circle",
    scale: "compact",
    anim: "orbit",
    delay: 2,
    draw: () => <>
      <path d="M10 38c9-10 35-19 44-12" className="stroke-soft" strokeWidth="3.2" />
      <circle cx="32" cy="33" r="13.5" className="ink" />
      <path d="M24 27a11 11 0 0 1 11-5" className="stroke-tint" strokeWidth="2.4" />
      <path d="M10 38c10 10 36 1 44-12" className="stroke-paper" strokeWidth="2.8" />
      <g className="av-part">
        <circle cx="51" cy="17" r="4.2" className="paper" />
        <circle cx="52.4" cy="16" r="1.3" className="ink" />
      </g>
      <g className="av-eyes">
        <rect x="25.2" y="31.5" width="4.4" height="2" rx="1" className="paper" />
        <rect x="34.4" y="31.5" width="4.4" height="2" rx="1" className="paper" />
      </g>
    </>,
  },
  bloom: {
    label: "Bloom",
    shape: "pebble",
    scale: "bold",
    anim: "sway",
    delay: 4,
    draw: () => <>
      <g className="av-part">
        <circle cx="32" cy="18" r="10.5" className="soft" />
        <circle cx="45.5" cy="28" r="10" className="tint" />
        <circle cx="40.5" cy="43.5" r="10.5" className="soft" />
        <circle cx="23.5" cy="43.5" r="10" className="tint" />
        <circle cx="18.5" cy="28" r="10.5" className="soft" />
        <circle cx="32" cy="32" r="12.5" className="ink" />
        <g className="av-eyes">
          <path d="M25.5 32.5c1.2-1.8 3.2-1.8 4.4 0" className="stroke-paper" strokeWidth="2" />
          <path d="M34.1 32.5c1.2-1.8 3.2-1.8 4.4 0" className="stroke-paper" strokeWidth="2" />
        </g>
        <circle cx="32" cy="37.5" r="1.5" className="soft" />
      </g>
    </>,
  },
  wave: {
    label: "Wave",
    shape: "arch",
    scale: "bold",
    anim: "wave",
    delay: 6,
    draw: () => <>
      <circle cx="44" cy="18" r="6" className="paper" />
      <g className="av-part">
        <path d="M-4 32c8-7 15-7 23 0s15 7 23 0 15-7 26 0v28H-4Z" className="soft" />
        <path d="M-4 42c9-6 16-6 24 0s15 6 24 0 16-6 24 0v20H-4Z" className="ink" />
        <path d="M4 37c7-4 12-4 18 0s12 4 18 0 12-4 20 0" className="stroke-paper" strokeWidth="2.2" />
      </g>
      <g className="av-eyes">
        <circle cx="24" cy="50" r="2.2" className="paper" />
        <circle cx="35" cy="50" r="2.2" className="paper" />
      </g>
    </>,
  },
  spark: {
    label: "Spark",
    shape: "diamond",
    scale: "compact",
    anim: "flicker",
    delay: 1,
    draw: () => <>
      <g className="av-part">
        <path d="M32 9c2.2 12.2 6.8 16.8 19 19-12.2 2.2-16.8 6.8-19 19-2.2-12.2-6.8-16.8-19-19 12.2-2.2 16.8-6.8 19-19Z" className="ink" transform="translate(-1 4)" />
      </g>
      <path d="M49 12c.9 3.6 2.2 4.9 5.8 5.8-3.6.9-4.9 2.2-5.8 5.8-.9-3.6-2.2-4.9-5.8-5.8 3.6-.9 4.9-2.2 5.8-5.8Z" className="paper" />
      <circle cx="15" cy="49" r="2.5" className="soft" />
      <g className="av-eyes">
        <rect x="26" y="29.5" width="2.4" height="5.5" rx="1.2" className="paper" />
        <rect x="33.6" y="29.5" width="2.4" height="5.5" rx="1.2" className="paper" />
      </g>
    </>,
  },
  moss: {
    label: "Moss",
    shape: "pebble",
    scale: "bold",
    anim: "tilt",
    delay: 3,
    draw: () => <>
      <path d="M4 52c0-17 11-26 24-26 11 0 19 6 23 16 4-1 7 2 9 10Z" className="soft" />
      <path d="M8 54c0-12 10-20 26-20s24 8 24 20Z" className="ink" />
      <circle cx="21" cy="21" r="5" className="paper" />
      <circle cx="31" cy="16" r="3.2" className="soft" />
      <g className="av-eyes">
        <circle cx="24" cy="44" r="3.1" className="paper" />
        <circle cx="24.9" cy="44" r="1.4" className="ink" />
        <circle cx="38" cy="44" r="3.1" className="paper" />
        <circle cx="38.9" cy="44" r="1.4" className="ink" />
      </g>
    </>,
  },
  ember: {
    label: "Ember",
    shape: "arch",
    scale: "regular",
    anim: "flicker",
    delay: 5,
    draw: () => <>
      <path d="M32 10c6 10 17 17 17 31 0 10.5-7.4 17-17 17s-17-6.5-17-17c0-9 5-17 10-22-.5 5 1 8 3.5 9.5-.5-7 1-12.5 3.5-18.5Z" className="ink" />
      <g className="av-part">
        <path d="M32 28c4.5 5 8.5 9.5 8.5 16 0 5.4-3.7 9-8.5 9s-8.5-3.6-8.5-9c0-5 3-10 8.5-16Z" className="soft" />
        <path d="M32 39c2.4 2.5 4.2 4.8 4.2 7.6 0 2.6-1.8 4.4-4.2 4.4s-4.2-1.8-4.2-4.4c0-2.5 1.5-5 4.2-7.6Z" className="paper" />
      </g>
      <circle cx="48" cy="18" r="2.8" className="paper" />
      <circle cx="15" cy="24" r="1.8" className="soft" />
    </>,
  },
  prism: {
    label: "Prism",
    shape: "squircle",
    scale: "regular",
    anim: "tilt",
    delay: 7,
    draw: () => <>
      <g className="av-part">
        <polygon points="32,10 53,22 32,34 11,22" className="tint" />
        <polygon points="11,22 32,34 32,55 11,43" className="soft" />
        <polygon points="53,22 32,34 32,55 53,43" className="ink" />
        <line x1="32" y1="34" x2="32" y2="55" className="stroke-paper" strokeWidth="1.6" />
        <g className="av-eyes">
          <polygon points="37,37 40,35.3 40,41.3 37,43" className="paper" />
          <polygon points="44,33 47,31.3 47,37.3 44,39" className="paper" />
        </g>
      </g>
    </>,
  },
  ripple: {
    label: "Ripple",
    shape: "circle",
    scale: "bold",
    anim: "orbit",
    delay: 8,
    draw: () => <>
      <circle cx="34" cy="34" r="24" className="stroke-soft" strokeWidth="2.4" />
      <g className="av-part">
        <circle cx="30" cy="32" r="17" className="stroke-paper" strokeWidth="2.8" />
      </g>
      <circle cx="28" cy="30" r="10.5" className="ink" />
      <g className="av-eyes">
        <circle cx="24.5" cy="29.5" r="1.7" className="paper" />
        <circle cx="31.5" cy="29.5" r="1.7" className="paper" />
      </g>
    </>,
  },
  pebble: {
    label: "Pebble",
    shape: "pebble",
    scale: "regular",
    anim: "tilt",
    delay: 9,
    draw: () => <>
      <rect x="11" y="35" width="42" height="19" rx="9.5" className="ink" transform="rotate(-3 32 44.5)" />
      <g className="av-part">
        <rect x="19" y="16" width="27" height="20" rx="10" className="soft" transform="rotate(6 32.5 26)" />
        <path d="M25 22c3-2 7-2 10-1" className="stroke-paper" strokeWidth="1.8" />
      </g>
      <g className="av-eyes">
        <rect x="21" y="43" width="5.5" height="2.4" rx="1.2" className="paper" />
        <rect x="33.5" y="42.5" width="5.5" height="2.4" rx="1.2" className="paper" />
      </g>
    </>,
  },
  comet: {
    label: "Comet",
    shape: "diamond",
    scale: "regular",
    anim: "float",
    delay: 2,
    draw: () => <>
      <g className="av-part">
        <polygon points="36,22 7,56 17,59 42,31" className="paper" />
        <polygon points="31,20 11,45 19,47" className="tint" />
        <circle cx="39" cy="23" r="12.5" className="ink" />
        <circle cx="17" cy="21" r="2.2" className="soft" />
        <circle cx="49" cy="46" r="2.6" className="paper" />
        <g className="av-eyes">
          <circle cx="34.5" cy="22" r="2" className="paper" />
          <circle cx="42.5" cy="20.5" r="2" className="paper" />
        </g>
      </g>
    </>,
  },
  clover: {
    label: "Clover",
    shape: "squircle",
    scale: "regular",
    anim: "sway",
    delay: 4,
    draw: () => <>
      <path d="M32 34c-2 10 0 18 7 23" className="stroke-ink" strokeWidth="3.2" />
      <g className="av-part">
        <circle cx="24" cy="21" r="10.5" className="ink" />
        <circle cx="41" cy="22" r="10" className="soft" />
        <circle cx="22" cy="36" r="9.5" className="soft" />
        <circle cx="39" cy="36" r="10.5" className="ink" />
        <circle cx="31.5" cy="28.5" r="7" className="ink" />
        <g className="av-eyes">
          <circle cx="27" cy="27.5" r="1.9" className="paper" />
          <circle cx="35.5" cy="27.5" r="1.9" className="paper" />
        </g>
      </g>
    </>,
  },

  // --- 8 new avatars: varied creatures, origami, architectural & celestial forms ---
  owl: {
    label: "Owl",
    shape: "arch",
    scale: "bold",
    anim: "tilt",
    delay: 1,
    draw: () => <>
      <path d="M16 14l9 6h14l9-6v32c0 8-7 13-16 13s-16-5-16-13Z" className="ink" />
      <path d="M21 43c3 6 19 6 22 0 1 8-4 14-11 14s-12-6-11-14Z" className="soft" />
      <g className="av-eyes">
        <circle cx="24.5" cy="30" r="6.5" className="paper" />
        <circle cx="39.5" cy="30" r="6.5" className="paper" />
        <circle cx="25.8" cy="30.5" r="2.7" className="ink" />
        <circle cx="40.8" cy="30.5" r="2.7" className="ink" />
      </g>
      <polygon points="32,33 28.5,38 32,42 35.5,38" className="tint" />
      <path d="M17 21l7 2M47 21l-7 2" className="stroke-paper" strokeWidth="1.8" />
    </>,
  },
  cat: {
    label: "Cat",
    shape: "squircle",
    scale: "regular",
    anim: "sway",
    delay: 3,
    draw: () => <>
      <path d="M48 48c5-2 8-8 5-14" className="stroke-ink" strokeWidth="4.6" />
      <path d="M16 18l9 7h14l9-7v26c0 8-7 13-16 13s-16-5-16-13Z" className="ink" />
      <polygon points="19,21 19,28 24,25" className="soft" />
      <polygon points="45,21 45,28 40,25" className="soft" />
      <g className="av-eyes">
        <path d="M21 35h7a3.5 3.5 0 0 1-7 0Z" className="paper" />
        <path d="M36 35h7a3.5 3.5 0 0 1-7 0Z" className="paper" />
      </g>
      <polygon points="32,40 29,43 35,43" className="soft" />
      <path d="M14 40h6M15 44h5M50 40h-6M49 44h-5" className="stroke-paper" strokeWidth="1.4" />
    </>,
  },
  crane: {
    label: "Crane",
    shape: "diamond",
    scale: "bold",
    anim: "float",
    delay: 5,
    draw: () => <>
      <g className="av-part">
        <polygon points="14,35 34,21 43,39 20,44" className="soft" />
        <polygon points="27,13 38,31 15,34" className="paper" />
        <polygon points="33,31 53,22 43,39" className="ink" />
        <polygon points="12,35 24,42 15,52" className="ink" />
        <polygon points="50,22 57,24 51,27" className="tint" />
      </g>
      <g className="av-eyes">
        <circle cx="48" cy="25.5" r="1.4" className="paper" />
      </g>
    </>,
  },
  lantern: {
    label: "Lantern",
    shape: "arch",
    scale: "compact",
    anim: "float",
    delay: 7,
    draw: () => <>
      <line x1="32" y1="6" x2="32" y2="14" className="stroke-ink" strokeWidth="2.4" />
      <g className="av-part">
        <rect x="23" y="13" width="18" height="5" rx="2" className="ink" />
        <rect x="17" y="19" width="30" height="25" rx="11" className="ink" />
        <rect x="24" y="23" width="16" height="17" rx="6" className="paper" />
        <line x1="17" y1="27" x2="47" y2="27" className="stroke-soft" strokeWidth="1.6" />
        <line x1="17" y1="36" x2="47" y2="36" className="stroke-soft" strokeWidth="1.6" />
        <rect x="24" y="45" width="16" height="4" rx="2" className="ink" />
        <line x1="32" y1="49" x2="32" y2="57" className="stroke-soft" strokeWidth="2.6" />
        <g className="av-eyes">
          <circle cx="29" cy="31.5" r="1.6" className="ink" />
          <circle cx="35" cy="31.5" r="1.6" className="ink" />
        </g>
      </g>
    </>,
  },
  crescent: {
    label: "Crescent",
    shape: "circle",
    scale: "regular",
    anim: "orbit",
    delay: 6,
    draw: () => <>
      <g className="av-part">
        <path d="M40 12a21 21 0 1 0 11 33 17 17 0 1 1-11-33Z" className="ink" />
        <polygon points="45,17 47,22 52,24 47,26 45,31 43,26 38,24 43,22" className="paper" />
        <g className="av-eyes">
          <path d="M20 33c1.6 2 4.6 2 6.2 0" className="stroke-paper" strokeWidth="2" />
        </g>
      </g>
    </>,
  },
  moth: {
    label: "Moth",
    shape: "pebble",
    scale: "bold",
    anim: "float",
    delay: 8,
    draw: () => <>
      <g className="av-part">
        <path d="M32 31C22 16 8 15 7 29c-1 10 8 16 25 9Z" className="ink" />
        <path d="M32 31c10-15 24-16 25-2 1 10-8 16-25 9Z" className="ink" />
        <path d="M32 36c-8 4-15 10-12 16 3 5 10 1 12-7Z" className="soft" />
        <path d="M32 36c8 4 15 10 12 16-3 5-10 1-12-7Z" className="soft" />
        <circle cx="19" cy="29" r="4.2" className="paper" />
        <circle cx="45" cy="29" r="4.2" className="paper" />
        <circle cx="19" cy="29" r="1.8" className="soft" />
        <circle cx="45" cy="29" r="1.8" className="soft" />
      </g>
      <rect x="29.5" y="21" width="5" height="22" rx="2.5" className="tint" />
      <path d="M30 21c-2-5-6-8-9-8M34 21c2-5 6-8 9-8" className="stroke-ink" strokeWidth="1.8" />
    </>,
  },
  totem: {
    label: "Totem",
    shape: "squircle",
    scale: "compact",
    anim: "tilt",
    delay: 0,
    draw: () => <>
      <g className="av-part">
        <path d="M16 26a16 14 0 0 1 32 0Z" className="ink" />
        <rect x="16" y="29" width="32" height="12" rx="3" className="paper" />
        <rect x="19" y="44" width="26" height="10" rx="5" className="soft" />
        <g className="av-eyes">
          <rect x="22" y="33" width="7" height="4" rx="2" className="ink" />
          <circle cx="40" cy="35" r="3" className="ink" />
        </g>
        <circle cx="32" cy="19" r="2.6" className="tint" />
      </g>
    </>,
  },
  kite: {
    label: "Kite",
    shape: "diamond",
    scale: "regular",
    anim: "float",
    delay: 9,
    draw: () => <>
      <path d="M32 45c2 4-3 7 1 11s6 3 8 6" className="stroke-ink" strokeWidth="2" />
      <polygon points="29,51 35,51 32,54" className="paper" />
      <g className="av-part">
        <polygon points="32,8 50,26 32,46 14,26" className="ink" />
        <polygon points="32,8 50,26 32,26" className="soft" />
        <polygon points="32,26 14,26 32,46" className="soft" />
        <line x1="32" y1="8" x2="32" y2="46" className="stroke-paper" strokeWidth="1.6" />
        <line x1="14" y1="26" x2="50" y2="26" className="stroke-paper" strokeWidth="1.6" />
        <g className="av-eyes">
          <circle cx="26" cy="21" r="2" className="paper" />
          <circle cx="38" cy="31" r="2" className="paper" />
        </g>
      </g>
    </>,
  },
};

export const avatarPresets = counterpartAvatarPresets.map((id) => ({
  id,
  label: meta[id].label,
  shape: meta[id].shape,
  scale: meta[id].scale,
  anim: meta[id].anim,
}));

export function avatarPresetMeta(id: CounterpartAvatarPreset): AvatarMeta {
  return meta[id];
}

export function avatarPresetLabel(id: CounterpartAvatarPreset): string {
  return meta[id].label;
}

export function AvatarArt({ preset }: { preset: CounterpartAvatarPreset }) {
  const { draw } = meta[preset];
  return <svg className="avatar-art" viewBox="0 0 64 64" aria-hidden="true" focusable="false">{draw()}</svg>;
}
