import { type ReactNode, useRef, useState } from "react";
import { PICTURE_TYPES } from "../shared/types.js";
import { messageOf } from "./api.js";

/** A picture that opens in full size when it is pressed. */
export function Picture({ src, alt, className = "" }: { src: string; alt: string; className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className={`picture ${className}`} aria-label={`Enlarge: ${alt}`} onClick={() => dialog.current?.showModal()}>
        <img src={src} alt={alt} loading="lazy" />
      </button>
      <dialog ref={dialog} className="viewer" aria-label={alt} onClick={() => dialog.current?.close()}>
        <img src={src} alt={alt} loading="lazy" />
        <button type="button">Close</button>
      </dialog>
    </>
  );
}

interface UploadProps {
  children: ReactNode;
  className?: string;
  multiple?: boolean;
  onPick: (files: File[]) => Promise<void>;
  onError: (message: string) => void;
}

/** A file input that looks like a button. */
export function Upload({ children, className = "", multiple, onPick, onError }: UploadProps) {
  const [busy, setBusy] = useState(false);

  async function pick(files: File[]) {
    setBusy(true);
    onError("");
    try {
      await onPick(files);
    } catch (problem) {
      onError(messageOf(problem));
    }
    setBusy(false);
  }

  return (
    <label className={`upload ${className}`} aria-busy={busy}>
      {busy ? "Uploading…" : children}
      <input
        type="file"
        accept={PICTURE_TYPES.join(",")}
        multiple={multiple}
        disabled={busy}
        onChange={({ target }) => {
          const files = [...(target.files ?? [])];
          target.value = ""; // So that the same file can be picked again.
          if (files.length > 0) void pick(files);
        }}
      />
    </label>
  );
}
