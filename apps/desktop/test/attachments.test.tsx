import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { attachmentSchema, MAX_ATTACHMENTS, MAX_ATTACHMENTS_TOTAL_CHARS, MAX_IMAGE_DATA_CHARS, MAX_TEXT_ATTACHMENT_CHARS, type Attachment } from "@opendual/protocol";
import { AttachMenuItems, AttachmentChips, attachChoices, chooseAttachment, MessageAttachments, TextAttachment, withoutAttachment } from "../src/renderer/app.tsx";
import {
  attachmentRefusal, attachmentsChars, formatChars, IMAGE_ACCEPT, IMAGE_LONG_EDGE, readFileAttachment, readImageAttachment, readTextAttachment, TEXT_ACCEPT,
} from "../src/renderer/attachments.ts";
import type { AvatarRenderer } from "../src/renderer/avatar-upload.ts";

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString("base64");
const text: Attachment = { kind: "text", name: "notes.md", mediaType: "text/markdown", text: "hello" };
const image: Attachment = { kind: "image", name: "photo.jpg", mediaType: "image/jpeg", data: jpeg };

it("offers both kinds of attachment, and each starts its own picker", () => {
  const picked: string[] = [];
  const html = renderToStaticMarkup(<AttachMenuItems pick={(kind) => picked.push(kind)} />);
  expect(attachChoices.map(({ kind }) => kind)).toEqual(["text", "image"]);
  expect(html).toContain("Files");
  expect(html).toContain("Pictures");
  expect(html.match(/role="menuitem"/g)).toHaveLength(2);
  expect(html).not.toContain("disabled");
  expect(html).not.toContain("Soon");

  for (const { kind } of attachChoices) chooseAttachment(kind, (chosen) => picked.push(chosen));
  expect(picked).toEqual(["text", "image"]);
  expect(renderToStaticMarkup(<AttachMenuItems pick={() => {}} busy />)).toContain("disabled");
  expect(TEXT_ACCEPT).toContain(".md");
  expect(TEXT_ACCEPT).toContain("text/*");
  expect(IMAGE_ACCEPT).toBe("image/jpeg,image/png,image/webp");
});

it("reads a text file as it will be sent, and refuses what is not text or is too big", async () => {
  expect(await readTextAttachment(new File(["hello"], "notes.md", { type: "text/markdown" })))
    .toEqual({ kind: "text", name: "notes.md", mediaType: "text/markdown", text: "hello" });
  expect(await readTextAttachment(new File(["a,b\n1,2\n"], "data.csv", { type: "" })))
    .toEqual({ kind: "text", name: "data.csv", mediaType: "text/plain", text: "a,b\n1,2\n" });

  await expect(readTextAttachment(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "logo.png", { type: "image/png" })))
    .rejects.toThrow("logo.png cannot be attached.");
  await expect(readTextAttachment(new File([new Uint8Array([0x68, 0x69, 0x00, 0x01])], "notes.txt", { type: "text/plain" })))
    .rejects.toThrow("notes.txt is not a text file.");
  await expect(readTextAttachment(new File([new Uint8Array([0xc3, 0x28])], "broken.txt", { type: "text/plain" })))
    .rejects.toThrow("broken.txt is not a text file.");
  await expect(readTextAttachment(new File(["   "], "blank.txt", { type: "text/plain" }))).rejects.toThrow("blank.txt has no text in it.");
  await expect(readTextAttachment(new File(["x".repeat(MAX_TEXT_ATTACHMENT_CHARS + 1)], "long.txt", { type: "text/plain" })))
    .rejects.toThrow("long.txt is too large.");
});

it("reads a document as text, and says when only its start fits", async () => {
  const file = new File(["%PDF"], "Contract.PDF", { type: "application/pdf" });
  expect(await readFileAttachment(file, async (name, bytes) => `${name} ${bytes.byteLength}`))
    .toEqual({ attachment: { kind: "text", name: "Contract.PDF", mediaType: "text/plain", text: "Contract.PDF 4" }, cut: false });
  const long = await readFileAttachment(file, async () => "x".repeat(MAX_TEXT_ATTACHMENT_CHARS + 1));
  expect(long.cut).toBe(true);
  expect(attachmentSchema.safeParse(long.attachment).success).toBe(true);
  await expect(readFileAttachment(file, async () => " ")).rejects.toThrow("Contract.PDF has no text in it.");
  expect(TEXT_ACCEPT).toContain(".docx");
});

it("shrinks a picture to the longest edge the host takes, and refuses anything else", async () => {
  const calls: unknown[] = [];
  let closed = false;
  const source = { width: 3000, height: 1000, close: () => { closed = true; } };
  const canvas = {
    width: 0, height: 0,
    getContext: () => ({
      set fillStyle(value: string) { calls.push(["fill", value]); },
      fillRect: (x: number, y: number, width: number, height: number) => calls.push(["fillRect", x, y, width, height]),
      drawImage: (...args: unknown[]) => calls.push(["drawImage", ...args]),
    }),
    toDataURL: (type?: string, quality?: number) => { calls.push(["toDataURL", type, quality]); return `data:image/jpeg;base64,${jpeg}`; },
  };
  const renderer: Partial<AvatarRenderer> = {
    decode: async () => source,
    createCanvas: () => canvas as unknown as ReturnType<AvatarRenderer["createCanvas"]>,
  };
  const file = new File([new Uint8Array([0xff, 0xd8, 0xff])], "team photo.jpg", { type: "image/jpeg" });
  expect(await readImageAttachment(file, renderer)).toEqual({ kind: "image", name: "team photo.jpg", mediaType: "image/jpeg", data: jpeg });
  expect(canvas.width).toBe(IMAGE_LONG_EDGE);
  expect(canvas.height).toBe(523);
  expect(calls).toEqual([
    ["fill", "#fff"],
    ["fillRect", 0, 0, IMAGE_LONG_EDGE, 523],
    ["drawImage", source, 0, 0, 3000, 1000, 0, 0, IMAGE_LONG_EDGE, 523],
    ["toDataURL", "image/jpeg", 0.85],
  ]);
  expect(closed).toBe(true);

  // A picture already small enough is left at its own size.
  const small = { width: 800, height: 600 };
  await readImageAttachment(file, { decode: async () => small, createCanvas: () => canvas as unknown as ReturnType<AvatarRenderer["createCanvas"]> });
  expect([canvas.width, canvas.height]).toEqual([800, 600]);

  const fileOf = (name: string, type: string, size = 16) => ({ name, type, size } as File);
  await expect(readImageAttachment(fileOf("logo.svg", "image/svg+xml"))).rejects.toThrow("logo.svg needs to be a JPG, PNG or WebP image.");
  await expect(readImageAttachment(fileOf("notes.txt", "text/plain"))).rejects.toThrow("notes.txt needs to be a JPG, PNG or WebP image.");
  await expect(readImageAttachment(fileOf("broken.jpg", "image/jpeg"), { decode: async () => { throw new Error("bad"); } }))
    .rejects.toThrow("broken.jpg can't be opened as an image.");
  await expect(readImageAttachment(fileOf("huge.jpg", "image/jpeg"), {
    decode: async () => ({ width: 100, height: 100 }),
    createCanvas: () => ({
      width: 0, height: 0,
      getContext: () => ({ fillStyle: "", fillRect: () => {}, drawImage: () => {} }),
      toDataURL: () => `data:image/jpeg;base64,${"A".repeat(MAX_IMAGE_DATA_CHARS + 4)}`,
    }),
  })).rejects.toThrow("huge.jpg could not be prepared as a picture.");
  // An SVG dressed up as a JPEG is refused too: only real picture bytes are sent.
  await expect(readImageAttachment(fileOf("sneaky.jpg", "image/jpeg"), {
    decode: async () => ({ width: 100, height: 100 }),
    createCanvas: () => ({
      width: 0, height: 0,
      getContext: () => ({ fillStyle: "", fillRect: () => {}, drawImage: () => {} }),
      toDataURL: () => `data:image/jpeg;base64,${Buffer.from("<svg></svg>").toString("base64")}`,
    }),
  })).rejects.toThrow("sneaky.jpg could not be prepared as a picture.");
});

it("shows what is attached in the composer, and takes one off again", () => {
  const html = renderToStaticMarkup(<AttachmentChips attachments={[text, image]} remove={() => {}} />);
  expect(html).toContain('aria-label="Attachments"');
  expect(html).toContain("notes.md");
  expect(html).toContain("photo.jpg");
  expect(html).toContain('aria-label="Remove notes.md"');
  expect(html).toContain('aria-label="Remove photo.jpg"');
  expect(html).toContain(`${formatChars(attachmentsChars([text, image]))} in total`);
  expect(attachmentsChars([text, image])).toBe(5 + jpeg.length);

  expect(withoutAttachment([text, image], 0)).toEqual([image]);
  expect(withoutAttachment([text, image], 1)).toEqual([text]);
  expect(withoutAttachment([text, image], 5)).toEqual([text, image]);
});

it("refuses a fifth attachment, and attachments that do not fit one message", () => {
  const four = [text, text, text, text];
  expect(attachmentRefusal(four, image)).toBe(`You can attach up to ${MAX_ATTACHMENTS} files to one message.`);
  expect(attachmentRefusal([], image)).toBeUndefined();
  // Three large pictures fill the whole-message budget; a fourth does not fit even though it is allowed by count.
  const large: Attachment = { kind: "image", name: "big.jpg", mediaType: "image/jpeg", data: "A".repeat(MAX_ATTACHMENTS_TOTAL_CHARS / 3) };
  expect(attachmentRefusal([large, large, large], large)).toBe("These files are too large to send together. Remove one, or attach a smaller file.");
});

it("shows a sent message's attachments: a file to read as plain text, a picture to look at", () => {
  const html = renderToStaticMarkup(<MessageAttachments attachments={[text, image]} />);
  expect(html).toContain("notes.md");
  expect(html).toContain("Show");
  expect(html).toContain('aria-expanded="false"');
  expect(html).toContain(`<img class="message-image" alt="photo.jpg" src="data:image/jpeg;base64,${jpeg}"`);
  // The file's contents are shown as plain text, never as markup.
  const script: Attachment = { kind: "text", name: "page.html", mediaType: "text/html", text: "<script>alert(1)</script>" };
  const withScript = renderToStaticMarkup(<TextAttachment attachment={script} defaultOpen />);
  expect(withScript).not.toContain("<script>");
  expect(withScript).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  expect(withScript).toContain("<pre");
});
