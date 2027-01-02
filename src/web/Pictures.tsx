import { type ReactNode, useEffect, useRef, useState } from "react";
import { type Kind, PICTURE_TYPES } from "../shared/types.js";
import { api, messageOf } from "./api.js";

interface PictureProps {
  campaign: string;
  kind: Kind;
  id: string;
  file: string;
  alt: string;
  className?: string;
}

/** A picture of a file. It opens in full size when it is pressed. */
export function Picture({ campaign, kind, id, file, alt, className = "" }: PictureProps) {
  const address = api.pictureUrl(campaign, kind, id, file);
  const [fetched, setFetched] = useState<string>();
  const isReady = typeof address === "string";
  useEffect(() => {
    if (isReady) return;
    let active = true;
    Promise.resolve(api.pictureUrl(campaign, kind, id, file)).then((found) => active && setFetched(found), () => {});
    return () => void (active = false);
  }, [isReady, campaign, kind, id, file]);
  const src = isReady ? address : fetched;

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
