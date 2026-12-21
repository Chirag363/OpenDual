// What an owner may attach to a message: the shapes, the limits, and the refusal of anything that is not a real
// raster image.
import { describe, expect, it } from "vitest";
import {
  attachmentSchema, chatMessageSchema, isAttachmentImageBase64, MAX_ATTACHMENTS, MAX_ATTACHMENTS_TOTAL_CHARS,
  MAX_IMAGE_DATA_CHARS, MAX_TEXT_ATTACHMENT_CHARS,
} from "../src/attachments.ts";

const bytes = (...values: number[]) => Buffer.from(values).toString("base64");
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1);
const WEBP = bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50);
const SVG = Buffer.from("<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>").toString("base64");
/** A PNG of roughly `chars` base64 characters, for the size limits. */
const bigPng = (chars: number) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(Math.floor((chars * 3) / 4) - 8)]).toString("base64");

const text = (name = "notes.txt") => ({ kind: "text", name, mediaType: "text/plain", text: "hello" });
const image = (mediaType: "image/jpeg" | "image/png" | "image/webp" = "image/png", data = PNG, name = "photo.png") =>
  ({ kind: "image", name, mediaType, data });

describe("attachments", () => {
  it("accepts a text file and each image type whose bytes match its label", () => {
    expect(attachmentSchema.safeParse(text()).success).toBe(true);
    for (const [mediaType, data] of [["image/jpeg", JPEG], ["image/png", PNG], ["image/webp", WEBP]] as const) {
      expect(isAttachmentImageBase64(mediaType, data), mediaType).toBe(true);
      expect(attachmentSchema.safeParse(image(mediaType, data)).success, mediaType).toBe(true);
    }
  });

  it("refuses an SVG, a mislabelled file and anything that is not base64", () => {
    expect(isAttachmentImageBase64("image/png", SVG)).toBe(false);
    expect(isAttachmentImageBase64("image/png", JPEG)).toBe(false);
    expect(isAttachmentImageBase64("image/jpeg", PNG)).toBe(false);
    expect(isAttachmentImageBase64("image/webp", PNG)).toBe(false);
    expect(isAttachmentImageBase64("image/png", "not base64 at all")).toBe(false);
    expect(isAttachmentImageBase64("image/png", "")).toBe(false);
    expect(attachmentSchema.safeParse(image("image/png", SVG)).success).toBe(false);
    expect(attachmentSchema.safeParse(image("image/svg+xml" as "image/png", SVG)).success).toBe(false);
  });

  it("refuses an empty file, an oversized one, an unknown field and a blank name", () => {
    expect(attachmentSchema.safeParse({ ...text(), text: "" }).success).toBe(false);
    expect(attachmentSchema.safeParse({ ...text(), text: "x".repeat(MAX_TEXT_ATTACHMENT_CHARS + 1) }).success).toBe(false);
    expect(attachmentSchema.safeParse(image("image/png", bigPng(MAX_IMAGE_DATA_CHARS + 4))).success).toBe(false);
    expect(attachmentSchema.safeParse({ ...text(), extra: 1 }).success).toBe(false);
    expect(attachmentSchema.safeParse({ ...text(), name: "   " }).success).toBe(false);
  });

  it("takes attachments with or without typed text, and defaults to none", () => {
    expect(chatMessageSchema.parse({ text: "Look at this" })).toEqual({ text: "Look at this", attachments: [] });
    expect(chatMessageSchema.parse({ text: "", attachments: [text()] })).toMatchObject({ text: "", attachments: [text()] });
    expect(chatMessageSchema.safeParse({ text: "", attachments: [] }).success).toBe(false);
    expect(chatMessageSchema.safeParse({ text: "   " }).success).toBe(false);
  });

  it("refuses more attachments than a message may carry, and more than the whole budget", () => {
    const many = Array.from({ length: MAX_ATTACHMENTS + 1 }, (_, index) => text(`file-${index}.txt`));
    expect(chatMessageSchema.safeParse({ text: "hi", attachments: many }).success).toBe(false);
    const heavy = Array.from({ length: 3 }, () => image("image/png", bigPng(380_000)));
    expect(heavy.reduce((total, item) => total + item.data.length, 0)).toBeGreaterThan(MAX_ATTACHMENTS_TOTAL_CHARS);
    expect(chatMessageSchema.safeParse({ text: "hi", attachments: heavy }).success).toBe(false);
  });
});
