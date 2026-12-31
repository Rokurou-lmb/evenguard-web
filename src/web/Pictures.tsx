import { type ReactNode, useEffect, useRef, useState } from "react";
import { type PartyMember, PICTURE_TYPES } from "../shared/types.js";
import { api, messageOf, pictureUrl } from "./api.js";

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
  /** Takes one picture after the other. */
  onPick: (file: File) => Promise<void>;
  onError: (message: string) => void;
}

/** A file input that looks like a button. */
export function Upload({ children, className = "", multiple, onPick, onError }: UploadProps) {
  const [busy, setBusy] = useState(false);

  async function pick(files: File[]) {
    setBusy(true);
    onError("");
    try {
      for (const file of files) await onPick(file);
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
          void pick(files);
        }}
      />
    </label>
  );
}

/** The main pictures of the players' characters, for everyone in the campaign. */
export function Party({ campaign }: { campaign: string }) {
  const [party, setParty] = useState<PartyMember[]>([]);
  const [error, setError] = useState("");
  useEffect(() => void api.listParty(campaign).then(setParty, (problem) => setError(messageOf(problem))), [campaign]);

  if (error) return <p role="alert" className="error">{error}</p>;
  if (party.length === 0) return null;
  return (
    <section>
      <h3>The party</h3>
      <ul className="party">
        {party.map(({ id, name, portrait }) => (
          <li key={id}>
            <Picture src={pictureUrl(campaign, "characters", id, portrait)} alt={name} />
            {name}
          </li>
        ))}
      </ul>
    </section>
  );
}
