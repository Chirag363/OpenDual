// Built-in counterpart avatars ported from apps/desktop/src/renderer/avatar-art.tsx for react-native-svg.
// Each preset shares one ink-and-paper print palette driven by the counterpart's signature colour.
import type { CounterpartAvatarPreset } from "@opendual/protocol";
import type { ReactElement } from "react";
import Svg, { Circle, G, Line, Path, Polygon, Rect } from "react-native-svg";

export type AvatarShape = "circle" | "squircle" | "arch" | "pebble" | "diamond";

const INK = "#1e1e1a";
const PAPER = "#faf8f1";

function parseHex(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  const full = clean.length === 3
    ? clean.split("").map((ch) => ch + ch).join("")
    : clean.padEnd(6, "0").slice(0, 6);
  const value = Number.parseInt(full, 16);
  if (Number.isNaN(value)) return [118, 100, 173];
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** Mixes two hex colours: t=0 returns `b`, t=1 returns `a` (matches CSS color-mix srgb). */
export function mixHex(a: string, b: string, weight: number): string {
  const [ar, ag, ab] = parseHex(a);
  const [br, bg, bb] = parseHex(b);
  const ch = (x: number, y: number) => Math.round(x * weight + y * (1 - weight)).toString(16).padStart(2, "0");
  return `#${ch(ar, br)}${ch(ag, bg)}${ch(ab, bb)}`;
}

export interface AvatarPalette {
  bg: string;
  ink: string;
  paper: string;
  soft: string;
  tint: string;
  strokeSoft: string;
}

export function avatarPalette(color: string): AvatarPalette {
  return {
    bg: mixHex(color, PAPER, 0.82),
    ink: INK,
    paper: PAPER,
    soft: mixHex(color, INK, 0.34),
    tint: mixHex(color, PAPER, 0.56),
    strokeSoft: mixHex(color, INK, 0.36),
  };
}

interface PresetDef {
  shape: AvatarShape;
  draw: (p: AvatarPalette) => ReactElement;
}

const presets: Record<CounterpartAvatarPreset, PresetDef> = {
  sprout: {
    shape: "circle",
    draw: (p) => (
      <G>
        <Rect x={20} y={42} width={24} height={14} rx={5} fill={p.ink} />
        <Rect x={17} y={38} width={30} height={7} rx={3} fill={p.soft} />
        <Path d="M32 39V25" fill="none" stroke={p.ink} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M31 28c-2-10-12-14-19-10 3 10 11 13 19 10Z" fill={p.ink} />
        <Path d="M27 25c-4-3-8-4-11-4" fill="none" stroke={p.paper} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M33 25c2-9 10-14 17-10-2 9-9 13-17 10Z" fill={p.soft} />
        <Circle cx={27.5} cy={49} r={1.8} fill={p.paper} />
        <Circle cx={36.5} cy={49} r={1.8} fill={p.paper} />
      </G>
    ),
  },
  orbit: {
    shape: "circle",
    draw: (p) => (
      <G>
        <Path d="M10 38c9-10 35-19 44-12" fill="none" stroke={p.strokeSoft} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={32} cy={33} r={13.5} fill={p.ink} />
        <Path d="M24 27a11 11 0 0 1 11-5" fill="none" stroke={p.tint} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M10 38c10 10 36 1 44-12" fill="none" stroke={p.paper} strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={51} cy={17} r={4.2} fill={p.paper} />
        <Circle cx={52.4} cy={16} r={1.3} fill={p.ink} />
        <Rect x={25.2} y={31.5} width={4.4} height={2} rx={1} fill={p.paper} />
        <Rect x={34.4} y={31.5} width={4.4} height={2} rx={1} fill={p.paper} />
      </G>
    ),
  },
  bloom: {
    shape: "pebble",
    draw: (p) => (
      <G>
        <Circle cx={32} cy={18} r={10.5} fill={p.soft} />
        <Circle cx={45.5} cy={28} r={10} fill={p.tint} />
        <Circle cx={40.5} cy={43.5} r={10.5} fill={p.soft} />
        <Circle cx={23.5} cy={43.5} r={10} fill={p.tint} />
        <Circle cx={18.5} cy={28} r={10.5} fill={p.soft} />
        <Circle cx={32} cy={32} r={12.5} fill={p.ink} />
        <Path d="M25.5 32.5c1.2-1.8 3.2-1.8 4.4 0" fill="none" stroke={p.paper} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M34.1 32.5c1.2-1.8 3.2-1.8 4.4 0" fill="none" stroke={p.paper} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={32} cy={37.5} r={1.5} fill={p.soft} />
      </G>
    ),
  },
  wave: {
    shape: "arch",
    draw: (p) => (
      <G>
        <Circle cx={44} cy={18} r={6} fill={p.paper} />
        <Path d="M-4 32c8-7 15-7 23 0s15 7 23 0 15-7 26 0v28H-4Z" fill={p.soft} />
        <Path d="M-4 42c9-6 16-6 24 0s15 6 24 0 16-6 24 0v20H-4Z" fill={p.ink} />
        <Path d="M4 37c7-4 12-4 18 0s12 4 18 0 12-4 20 0" fill="none" stroke={p.paper} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={24} cy={50} r={2.2} fill={p.paper} />
        <Circle cx={35} cy={50} r={2.2} fill={p.paper} />
      </G>
    ),
  },
  spark: {
    shape: "diamond",
    draw: (p) => (
      <G>
        <Path d="M32 9c2.2 12.2 6.8 16.8 19 19-12.2 2.2-16.8 6.8-19 19-2.2-12.2-6.8-16.8-19-19 12.2-2.2 16.8-6.8 19-19Z" fill={p.ink} transform="translate(-1 4)" />
        <Path d="M49 12c.9 3.6 2.2 4.9 5.8 5.8-3.6.9-4.9 2.2-5.8 5.8-.9-3.6-2.2-4.9-5.8-5.8 3.6-.9 4.9-2.2 5.8-5.8Z" fill={p.paper} />
        <Circle cx={15} cy={49} r={2.5} fill={p.soft} />
        <Rect x={26} y={29.5} width={2.4} height={5.5} rx={1.2} fill={p.paper} />
        <Rect x={33.6} y={29.5} width={2.4} height={5.5} rx={1.2} fill={p.paper} />
      </G>
    ),
  },
  moss: {
    shape: "pebble",
    draw: (p) => (
      <G>
        <Path d="M4 52c0-17 11-26 24-26 11 0 19 6 23 16 4-1 7 2 9 10Z" fill={p.soft} />
        <Path d="M8 54c0-12 10-20 26-20s24 8 24 20Z" fill={p.ink} />
        <Circle cx={21} cy={21} r={5} fill={p.paper} />
        <Circle cx={31} cy={16} r={3.2} fill={p.soft} />
        <Circle cx={24} cy={44} r={3.1} fill={p.paper} />
        <Circle cx={24.9} cy={44} r={1.4} fill={p.ink} />
        <Circle cx={38} cy={44} r={3.1} fill={p.paper} />
        <Circle cx={38.9} cy={44} r={1.4} fill={p.ink} />
      </G>
    ),
  },
  ember: {
    shape: "arch",
    draw: (p) => (
      <G>
        <Path d="M32 10c6 10 17 17 17 31 0 10.5-7.4 17-17 17s-17-6.5-17-17c0-9 5-17 10-22-.5 5 1 8 3.5 9.5-.5-7 1-12.5 3.5-18.5Z" fill={p.ink} />
        <Path d="M32 28c4.5 5 8.5 9.5 8.5 16 0 5.4-3.7 9-8.5 9s-8.5-3.6-8.5-9c0-5 3-10 8.5-16Z" fill={p.soft} />
        <Path d="M32 39c2.4 2.5 4.2 4.8 4.2 7.6 0 2.6-1.8 4.4-4.2 4.4s-4.2-1.8-4.2-4.4c0-2.5 1.5-5 4.2-7.6Z" fill={p.paper} />
        <Circle cx={48} cy={18} r={2.8} fill={p.paper} />
        <Circle cx={15} cy={24} r={1.8} fill={p.soft} />
      </G>
    ),
  },
  prism: {
    shape: "squircle",
    draw: (p) => (
      <G>
        <Polygon points="32,10 53,22 32,34 11,22" fill={p.tint} />
        <Polygon points="11,22 32,34 32,55 11,43" fill={p.soft} />
        <Polygon points="53,22 32,34 32,55 53,43" fill={p.ink} />
        <Line x1={32} y1={34} x2={32} y2={55} stroke={p.paper} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
        <Polygon points="37,37 40,35.3 40,41.3 37,43" fill={p.paper} />
        <Polygon points="44,33 47,31.3 47,37.3 44,39" fill={p.paper} />
      </G>
    ),
  },
  ripple: {
    shape: "circle",
    draw: (p) => (
      <G>
        <Circle cx={34} cy={34} r={24} fill="none" stroke={p.strokeSoft} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={30} cy={32} r={17} fill="none" stroke={p.paper} strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={28} cy={30} r={10.5} fill={p.ink} />
        <Circle cx={24.5} cy={29.5} r={1.7} fill={p.paper} />
        <Circle cx={31.5} cy={29.5} r={1.7} fill={p.paper} />
      </G>
    ),
  },
  pebble: {
    shape: "pebble",
    draw: (p) => (
      <G>
        <Rect x={11} y={35} width={42} height={19} rx={9.5} fill={p.ink} transform="rotate(-3 32 44.5)" />
        <Rect x={19} y={16} width={27} height={20} rx={10} fill={p.soft} transform="rotate(6 32.5 26)" />
        <Path d="M25 22c3-2 7-2 10-1" fill="none" stroke={p.paper} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
        <Rect x={21} y={43} width={5.5} height={2.4} rx={1.2} fill={p.paper} />
        <Rect x={33.5} y={42.5} width={5.5} height={2.4} rx={1.2} fill={p.paper} />
      </G>
    ),
  },
  comet: {
    shape: "diamond",
    draw: (p) => (
      <G>
        <Polygon points="36,22 7,56 17,59 42,31" fill={p.paper} />
        <Polygon points="31,20 11,45 19,47" fill={p.tint} />
        <Circle cx={39} cy={23} r={12.5} fill={p.ink} />
        <Circle cx={17} cy={21} r={2.2} fill={p.soft} />
        <Circle cx={49} cy={46} r={2.6} fill={p.paper} />
        <Circle cx={34.5} cy={22} r={2} fill={p.paper} />
        <Circle cx={42.5} cy={20.5} r={2} fill={p.paper} />
      </G>
    ),
  },
  clover: {
    shape: "squircle",
    draw: (p) => (
      <G>
        <Path d="M32 34c-2 10 0 18 7 23" fill="none" stroke={p.ink} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={24} cy={21} r={10.5} fill={p.ink} />
        <Circle cx={41} cy={22} r={10} fill={p.soft} />
        <Circle cx={22} cy={36} r={9.5} fill={p.soft} />
        <Circle cx={39} cy={36} r={10.5} fill={p.ink} />
        <Circle cx={31.5} cy={28.5} r={7} fill={p.ink} />
        <Circle cx={27} cy={27.5} r={1.9} fill={p.paper} />
        <Circle cx={35.5} cy={27.5} r={1.9} fill={p.paper} />
      </G>
    ),
  },
  owl: {
    shape: "arch",
    draw: (p) => (
      <G>
        <Path d="M16 14l9 6h14l9-6v32c0 8-7 13-16 13s-16-5-16-13Z" fill={p.ink} />
        <Path d="M21 43c3 6 19 6 22 0 1 8-4 14-11 14s-12-6-11-14Z" fill={p.soft} />
        <Circle cx={24.5} cy={30} r={6.5} fill={p.paper} />
        <Circle cx={39.5} cy={30} r={6.5} fill={p.paper} />
        <Circle cx={25.8} cy={30.5} r={2.7} fill={p.ink} />
        <Circle cx={40.8} cy={30.5} r={2.7} fill={p.ink} />
        <Polygon points="32,33 28.5,38 32,42 35.5,38" fill={p.tint} />
        <Path d="M17 21l7 2M47 21l-7 2" fill="none" stroke={p.paper} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      </G>
    ),
  },
  cat: {
    shape: "squircle",
    draw: (p) => (
      <G>
        <Path d="M48 48c5-2 8-8 5-14" fill="none" stroke={p.ink} strokeWidth={4.6} strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M16 18l9 7h14l9-7v26c0 8-7 13-16 13s-16-5-16-13Z" fill={p.ink} />
        <Polygon points="19,21 19,28 24,25" fill={p.soft} />
        <Polygon points="45,21 45,28 40,25" fill={p.soft} />
        <Path d="M21 35h7a3.5 3.5 0 0 1-7 0Z" fill={p.paper} />
        <Path d="M36 35h7a3.5 3.5 0 0 1-7 0Z" fill={p.paper} />
        <Polygon points="32,40 29,43 35,43" fill={p.soft} />
        <Path d="M14 40h6M15 44h5M50 40h-6M49 44h-5" fill="none" stroke={p.paper} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
      </G>
    ),
  },
  crane: {
    shape: "diamond",
    draw: (p) => (
      <G>
        <Polygon points="14,35 34,21 43,39 20,44" fill={p.soft} />
        <Polygon points="27,13 38,31 15,34" fill={p.paper} />
        <Polygon points="33,31 53,22 43,39" fill={p.ink} />
        <Polygon points="12,35 24,42 15,52" fill={p.ink} />
        <Polygon points="50,22 57,24 51,27" fill={p.tint} />
        <Circle cx={48} cy={25.5} r={1.4} fill={p.paper} />
      </G>
    ),
  },
  lantern: {
    shape: "arch",
    draw: (p) => (
      <G>
        <Line x1={32} y1={6} x2={32} y2={14} stroke={p.ink} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
        <Rect x={23} y={13} width={18} height={5} rx={2} fill={p.ink} />
        <Rect x={17} y={19} width={30} height={25} rx={11} fill={p.ink} />
        <Rect x={24} y={23} width={16} height={17} rx={6} fill={p.paper} />
        <Line x1={17} y1={27} x2={47} y2={27} stroke={p.strokeSoft} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
        <Line x1={17} y1={36} x2={47} y2={36} stroke={p.strokeSoft} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
        <Rect x={24} y={45} width={16} height={4} rx={2} fill={p.ink} />
        <Line x1={32} y1={49} x2={32} y2={57} stroke={p.strokeSoft} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={29} cy={31.5} r={1.6} fill={p.ink} />
        <Circle cx={35} cy={31.5} r={1.6} fill={p.ink} />
      </G>
    ),
  },
  crescent: {
    shape: "circle",
    draw: (p) => (
      <G>
        <Path d="M40 12a21 21 0 1 0 11 33 17 17 0 1 1-11-33Z" fill={p.ink} />
        <Polygon points="45,17 47,22 52,24 47,26 45,31 43,26 38,24 43,22" fill={p.paper} />
        <Path d="M20 33c1.6 2 4.6 2 6.2 0" fill="none" stroke={p.paper} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </G>
    ),
  },
  moth: {
    shape: "pebble",
    draw: (p) => (
      <G>
        <Path d="M32 31C22 16 8 15 7 29c-1 10 8 16 25 9Z" fill={p.ink} />
        <Path d="M32 31c10-15 24-16 25-2 1 10-8 16-25 9Z" fill={p.ink} />
        <Path d="M32 36c-8 4-15 10-12 16 3 5 10 1 12-7Z" fill={p.soft} />
        <Path d="M32 36c8 4 15 10 12 16-3 5-10 1-12-7Z" fill={p.soft} />
        <Circle cx={19} cy={29} r={4.2} fill={p.paper} />
        <Circle cx={45} cy={29} r={4.2} fill={p.paper} />
        <Circle cx={19} cy={29} r={1.8} fill={p.soft} />
        <Circle cx={45} cy={29} r={1.8} fill={p.soft} />
        <Rect x={29.5} y={21} width={5} height={22} rx={2.5} fill={p.tint} />
        <Path d="M30 21c-2-5-6-8-9-8M34 21c2-5 6-8 9-8" fill="none" stroke={p.ink} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      </G>
    ),
  },
  totem: {
    shape: "squircle",
    draw: (p) => (
      <G>
        <Path d="M16 26a16 14 0 0 1 32 0Z" fill={p.ink} />
        <Rect x={16} y={29} width={32} height={12} rx={3} fill={p.paper} />
        <Rect x={19} y={44} width={26} height={10} rx={5} fill={p.soft} />
        <Rect x={22} y={33} width={7} height={4} rx={2} fill={p.ink} />
        <Circle cx={40} cy={35} r={3} fill={p.ink} />
        <Circle cx={32} cy={19} r={2.6} fill={p.tint} />
      </G>
    ),
  },
  kite: {
    shape: "diamond",
    draw: (p) => (
      <G>
        <Path d="M32 45c2 4-3 7 1 11s6 3 8 6" fill="none" stroke={p.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        <Polygon points="29,51 35,51 32,54" fill={p.paper} />
        <Polygon points="32,8 50,26 32,46 14,26" fill={p.ink} />
        <Polygon points="32,8 50,26 32,26" fill={p.soft} />
        <Polygon points="32,26 14,26 32,46" fill={p.soft} />
        <Line x1={32} y1={8} x2={32} y2={46} stroke={p.paper} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
        <Line x1={14} y1={26} x2={50} y2={26} stroke={p.paper} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={26} cy={21} r={2} fill={p.paper} />
        <Circle cx={38} cy={31} r={2} fill={p.paper} />
      </G>
    ),
  },
};

export function avatarPresetShape(id: CounterpartAvatarPreset): AvatarShape {
  return presets[id].shape;
}

export function AvatarArt({ preset, color, size }: { preset: CounterpartAvatarPreset; color: string; size: number }) {
  const palette = avatarPalette(color);
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessibilityElementsHidden>
      {presets[preset].draw(palette)}
    </Svg>
  );
}
