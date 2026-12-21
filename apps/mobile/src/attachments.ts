// What the phone can attach to a message: a text file it reads, or a picture it shrinks. Everything is read on the
// phone and sent as data; a path never leaves the app. The limits are the host's, plus a phone-side cap: a sealed
// request from here must stay small.
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import {
  attachmentChars, isAttachmentImageBase64, MAX_ATTACHMENTS, MAX_IMAGE_DATA_CHARS, MAX_TEXT_ATTACHMENT_CHARS, type Attachment,
} from "@opendual/protocol";

/** Everything one message may carry from the phone, in characters. */
export const PHONE_MAX_TOTAL_CHARS = 96_000;
/** What one picture may take of it, after shrinking. */
const PHONE_MAX_IMAGE_CHARS = 90_000;
/** The first shrink: longest edge and JPEG quality. The second, used only when the first is still too big. */
const SHRINKS = [{ edge: 1280, compress: 0.7 }, { edge: 960, compress: 0.55 }] as const;

export const TOO_LARGE_FROM_PHONE = "This file is too large to send from the phone. Send it from your computer, or attach a smaller file.";
export const PHOTO_PERMISSION = "OpenDual needs access to your photos to attach a picture. Allow it in Settings, then try again.";

const TEXT_EXTENSIONS = [
  ".txt", ".md", ".markdown", ".csv", ".json", ".log", ".ts", ".tsx", ".js", ".jsx", ".py", ".html", ".css", ".yml", ".yaml", ".xml", ".sql", ".sh",
];
const cleanName = (name: string | null | undefined) => (name ?? "").replace(/\p{C}/gu, "").trim().slice(0, 200) || "That file";
const extensionOf = (name: string) => { const dot = name.lastIndexOf("."); return dot > 0 ? name.slice(dot).toLowerCase() : ""; };
const looksLikeText = (name: string, mimeType: string | undefined) =>
  (mimeType ?? "").startsWith("text/") || mimeType === "application/json" || mimeType === "application/xml" || TEXT_EXTENSIONS.includes(extensionOf(name));

/** How much of the phone's budget the attachments already in the composer use. */
export const attachmentsChars = (attachments: readonly Attachment[]): number =>
  attachments.reduce((total, attachment) => total + attachmentChars(attachment), 0);

/** Why a new attachment cannot join the ones already in the composer, or undefined when it can. */
export function attachmentRefusal(current: readonly Attachment[], attachment: Attachment): string | undefined {
  if (current.length >= MAX_ATTACHMENTS) return `You can attach up to ${MAX_ATTACHMENTS} files to one message.`;
  if (attachmentsChars([...current, attachment]) > PHONE_MAX_TOTAL_CHARS) return TOO_LARGE_FROM_PHONE;
  return undefined;
}

/** Lets the owner choose a text file and reads it as it will be sent. Null when they cancel. */
export async function pickTextAttachment(): Promise<Attachment | null> {
  const picked = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: false });
  if (picked.canceled) return null;
  const asset = picked.assets[0];
  if (!asset) return null;
  const name = cleanName(asset.name);
  if (!looksLikeText(asset.name, asset.mimeType)) throw new Error(`${name} is not a text file. Attach a text file such as .txt, .md, .csv or .json.`);
  // One character is at most four UTF-8 bytes, so a bigger file cannot fit the limit whatever it holds.
  if ((asset.size ?? 0) > MAX_TEXT_ATTACHMENT_CHARS * 4) throw new Error(TOO_LARGE_FROM_PHONE);
  let text: string;
  try {
    text = await new File(asset.uri).text();
  } catch {
    throw new Error(`${name} could not be read.`);
  }
  if (text.includes("\u0000") || text.includes("\uFFFD")) throw new Error(`${name} is not a text file. It looks like binary data.`);
  const trimmed = text.replace(/^\uFEFF/, "");
  if (!trimmed.trim()) throw new Error(`${name} has no text in it.`);
  if (trimmed.length > MAX_TEXT_ATTACHMENT_CHARS) throw new Error(TOO_LARGE_FROM_PHONE);
  return { kind: "text", name, mediaType: asset.mimeType?.startsWith("text/") ? asset.mimeType : "text/plain", text: trimmed };
}

/** Shrinks the picture at `uri` so its longest side is at most `edge`, and returns its JPEG data. */
async function shrink(uri: string, width: number, height: number, edge: number, compress: number): Promise<string> {
  const context = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > edge) context.resize(width >= height ? { width: edge } : { height: edge });
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
  if (!saved.base64) throw new Error("That picture could not be prepared. Try another one.");
  return saved.base64;
}

/** Lets the owner choose a picture and shrinks it until it fits what the phone may send. Null when they cancel. */
export async function pickImageAttachment(): Promise<Attachment | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new Error(PHOTO_PERMISSION);
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: false, quality: 1 });
  if (picked.canceled) return null;
  const asset = picked.assets[0];
  if (!asset) return null;
  const name = cleanName(asset.fileName ?? "picture.jpg");
  let data = "";
  for (const { edge, compress } of SHRINKS) {
    data = await shrink(asset.uri, asset.width || edge, asset.height || edge, edge, compress);
    if (data.length <= PHONE_MAX_IMAGE_CHARS) break;
  }
  if (data.length > PHONE_MAX_IMAGE_CHARS || data.length > MAX_IMAGE_DATA_CHARS) throw new Error(TOO_LARGE_FROM_PHONE);
  if (!isAttachmentImageBase64("image/jpeg", data)) throw new Error("That picture could not be prepared. Try another one.");
  return { kind: "image", name, mediaType: "image/jpeg", data };
}
