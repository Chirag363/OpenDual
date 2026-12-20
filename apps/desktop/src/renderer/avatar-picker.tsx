import { useEffect, useId, useRef, useState, type CSSProperties, type DragEvent } from "react";
import { Check, ImagePlus, X } from "lucide-react";
import { palette, type Color } from "@opendual/conversation";
import { type CounterpartAvatar, type CounterpartAvatarPreset } from "@opendual/protocol";
import { avatarPresetLabel, avatarPresets } from "./avatar-art.tsx";
import { readAvatarFile } from "./avatar-upload.ts";
import { Avatar } from "./identity.tsx";

/** Preview, upload or choose a built-in face, then confirm. Cancel leaves the counterpart's current avatar alone. */
export function AvatarPicker({ avatar, profile, close, confirm }: {
  avatar: CounterpartAvatar;
  profile: { name: string; color: Color; templateId?: string };
  close: () => void;
  confirm: (avatar: CounterpartAvatar) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const name = useId();
  const [choice, setChoice] = useState<CounterpartAvatar>(avatar);
  const [problem, setProblem] = useState("");
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const displayName = profile.name.trim() || "This counterpart";
  const style = { "--cp": palette[profile.color] } as CSSProperties;

  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);

  async function upload(file: File | undefined) {
    if (!file || uploading) return;
    setProblem("");
    setUploading(true);
    try {
      setChoice(await readAvatarFile(file));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Could not prepare that image.");
    } finally {
      setUploading(false);
      if (filePicker.current) filePicker.current.value = "";
    }
  }

  function pickPreset(id: CounterpartAvatarPreset) {
    setChoice({ kind: "preset", id });
    setProblem("");
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void upload(event.dataTransfer.files[0]);
  }

  const label = choice.kind === "upload" ? "Uploaded image" : `Built-in · ${avatarPresetLabel(choice.id)}`;

  return <dialog ref={dialog} className="settings avatar-dialog" aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); close(); }}>
    <header className="settings-heading">
      <h2 id={titleId}>Choose avatar</h2>
      <button type="button" className="icon-button" aria-label="Close" onClick={close}><X aria-hidden="true" /></button>
    </header>
    <div className="settings-body avatar-picker-body">
      <section className="avatar-preview" style={style} aria-label="Avatar preview">
        <Avatar profile={profile} avatar={choice} size={92} />
        <div className="avatar-preview-text">
          <h3>{displayName}</h3>
          <p>{label}</p>
          <div className={`avatar-upload-zone ${dragging ? "avatar-upload-dragging" : ""}`}
            onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
            onDrop={drop}>
            <button type="button" className="button button-line avatar-upload-button" disabled={uploading} onClick={() => filePicker.current?.click()}>
              <ImagePlus aria-hidden="true" />{uploading ? "Preparing image" : "Upload image"}
            </button>
            <small>JPG, PNG or WebP, up to 12 MB. Cropped to a centred square.</small>
          </div>
          <input ref={filePicker} className="avatar-file-input" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Upload an avatar image" disabled={uploading}
            onChange={(event) => void upload(event.target.files?.[0])} />
        </div>
      </section>
      {problem && <p role="alert" className="inline-error avatar-problem">{problem}</p>}
      <fieldset className="avatar-fieldset">
        <legend>Built-in pack</legend>
        <div className="avatar-grid" role="radiogroup" aria-label="Built-in avatars">
          {avatarPresets.map(({ id, label: optionLabel }) => <label key={id} className="avatar-option" title={optionLabel}>
            <input type="radio" name={name} value={id} checked={choice.kind === "preset" && choice.id === id} onChange={() => pickPreset(id)} />
            <span className="avatar-option-art">
              <Avatar profile={profile} avatar={{ kind: "preset", id }} size={56} />
              {choice.kind === "preset" && choice.id === id && <span className="avatar-option-check" aria-hidden="true"><Check /></span>}
            </span>
            <span className="avatar-option-label">{optionLabel}</span>
          </label>)}
        </div>
      </fieldset>
    </div>
    <footer className="settings-footer">
      <button type="button" className="quiet-button" onClick={close}>Cancel</button>
      <button type="button" className="button button-green" disabled={uploading} onClick={() => confirm(choice)}>Use avatar</button>
    </footer>
  </dialog>;
}
