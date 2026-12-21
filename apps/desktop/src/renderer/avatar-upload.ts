// Turns the image the owner picked into a small square avatar, without changing the original file.
import { isAvatarImageDataUrl, MAX_AVATAR_DATA_URL, type CounterpartAvatar } from "@opendual/protocol";

export const AVATAR_PIXELS = 192;
export const MAX_AVATAR_FILE_BYTES = 12 * 1024 * 1024;
const ACCEPTED = new Set(["image/jpeg", "image/png", "image/webp"]);

export interface AvatarBitmap {
  width: number;
  height: number;
  close?(): void;
}

export interface AvatarCanvas {
  width: number;
  height: number;
  getContext(type: "2d"): {
    fillStyle: string;
    fillRect(x: number, y: number, width: number, height: number): void;
    drawImage(source: AvatarBitmap, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void;
  } | null;
  toDataURL(type?: string, quality?: number): string;
}

export interface AvatarRenderer {
  decode(file: File): Promise<AvatarBitmap>;
  createCanvas(): AvatarCanvas;
}

/** How a browser prepares an image. Shared with the chat's picture attachments. */
export const browserRenderer: AvatarRenderer = {
  decode: (file) => createImageBitmap(file),
  createCanvas: () => {
    const canvas = document.createElement("canvas");
    return {
      get width() { return canvas.width; },
      set width(value) { canvas.width = value; },
      get height() { return canvas.height; },
      set height(value) { canvas.height = value; },
      getContext: (type) => {
        const context = canvas.getContext(type);
        if (!context) return null;
        return {
          set fillStyle(value: string) { context.fillStyle = value; },
          fillRect: (x, y, width, height) => context.fillRect(x, y, width, height),
          drawImage: (source, sx, sy, sw, sh, dx, dy, dw, dh) => context.drawImage(source as CanvasImageSource, sx, sy, sw, sh, dx, dy, dw, dh),
        };
      },
      toDataURL: (type, quality) => canvas.toDataURL(type, quality),
    };
  },
};

const nameOf = (file: File) => file.name.replace(/\p{C}/gu, "").trim().slice(0, 120) || "That image";

/** Centre-crop and shrink to a square JPEG so every avatar stays small, sharp and safe to store with the profile. */
export async function readAvatarFile(file: File, override: Partial<AvatarRenderer> = {}): Promise<Extract<CounterpartAvatar, { kind: "upload" }>> {
  const name = nameOf(file);
  if (!ACCEPTED.has(file.type)) throw new Error(`${name} needs to be a JPG, PNG or WebP image.`);
  if (file.size === 0) throw new Error(`${name} is empty.`);
  if (file.size > MAX_AVATAR_FILE_BYTES) throw new Error(`${name} is too large. Choose an image under 12 MB.`);
  const renderer = { ...browserRenderer, ...override };
  let bitmap: AvatarBitmap;
  try {
    bitmap = await renderer.decode(file);
  } catch {
    throw new Error(`${name} can't be opened as an image.`);
  }
  if (!bitmap.width || !bitmap.height) {
    bitmap.close?.();
    throw new Error(`${name} can't be opened as an image.`);
  }
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    const sx = (bitmap.width - side) / 2;
    const sy = (bitmap.height - side) / 2;
    const canvas = renderer.createCanvas();
    canvas.width = AVATAR_PIXELS;
    canvas.height = AVATAR_PIXELS;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This computer could not prepare the image.");
    // JPEG has no transparency; without this, clear areas turn black.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, AVATAR_PIXELS, AVATAR_PIXELS);
    context.drawImage(bitmap, sx, sy, side, side, 0, 0, AVATAR_PIXELS, AVATAR_PIXELS);
    const data = canvas.toDataURL("image/jpeg", 0.86);
    if (data.length > MAX_AVATAR_DATA_URL || !isAvatarImageDataUrl(data)) {
      throw new Error("That image could not be prepared as an avatar. Try another one.");
    }
    return { kind: "upload", data };
  } finally {
    bitmap.close?.();
  }
}
