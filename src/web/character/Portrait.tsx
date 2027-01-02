import { useState } from "react";
import type { Character } from "../../shared/rules.js";
import type { Fields } from "../../shared/types.js";
import { api, messageOf } from "../api.js";
import type { Autosave } from "../autosave.js";
import { Picture, Upload } from "../Pictures.js";
import { shrink } from "../shrink.js";
import { addPicture, removePicture, setCaption } from "./pictures.js";

interface Props {
  campaign: string;
  id: string;
  c: Character;
  autosave: Autosave;
}

/** Reads the fields only when it changes them, because an upload can take a while. */
const change = (autosave: Autosave, how: (fields: Fields) => Fields) => autosave.edit({ fields: how(autosave.getState().draft.fields) });

async function upload({ campaign, id, autosave }: Props, picked: File[], asPortrait: boolean) {
  for (const picture of picked) {
    const { file } = await api.addPicture(campaign, "characters", id, await shrink(picture));
    change(autosave, (fields) => addPicture(fields, file, asPortrait));
  }
}

/** The main picture beside the name, or a button to add one. */
export function Portrait(props: Props) {
  const { campaign, id, c } = props;
  const [error, setError] = useState("");
  if (c.portrait) {
    return <Picture className="portrait" campaign={campaign} kind="characters" id={id} file={c.portrait} alt={c.name || "Main picture"} />;
  }
  return (
    <div>
      <Upload className="portrait" onPick={(files) => upload(props, files, true)} onError={setError}>Add picture</Upload>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function Gallery({ alone, ...props }: Props & { alone?: boolean }) {
  const { campaign, id, c, autosave } = props;
  const [error, setError] = useState("");
  /** The picture whose removal is not confirmed yet. */
  const [removing, setRemoving] = useState("");

  async function remove(file: string) {
    setRemoving("");
    setError("");
    change(autosave, (fields) => removePicture(fields, file));
    try {
      // The file goes only when the saved character no longer shows it.
      if (await autosave.flush()) await api.removePicture(campaign, "characters", id, file);
    } catch (problem) {
      setError(messageOf(problem));
    }
  }

  return (
    <>
      {!alone && <p className="quiet">Everyone in the campaign sees the main picture of a player's character, and of an NPC once the DM reveals it. The others are only for the player and the DM.</p>}
      {c.pictures.length > 0 && (
        <ul className="gallery">
          {c.pictures.map(({ file, caption }, index) => (
            <li key={file}>
              <Picture campaign={campaign} kind="characters" id={id} file={file} alt={caption || `Picture ${index + 1}`} />
              <input
                aria-label={`Caption of picture ${index + 1}`}
                placeholder="Caption"
                maxLength={200}
                value={caption}
                onChange={({ target }) => change(autosave, (fields) => setCaption(fields, file, target.value))}
              />
              <div className="line">
                {file === c.portrait ? (
                  <strong>Main picture</strong>
                ) : (
                  <button type="button" onClick={() => change(autosave, (fields) => ({ ...fields, portrait: file }))}>Make main</button>
                )}
                {removing === file ? (
                  <>
                    <button type="button" className="strong" onClick={() => remove(file)}>Delete it</button>
                    <button type="button" onClick={() => setRemoving("")}>Keep</button>
                  </>
                ) : (
                  <button type="button" onClick={() => setRemoving(file)}>Remove</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Upload multiple onPick={(files) => upload(props, files, false)} onError={setError}>Add pictures</Upload>
      {error && <p role="alert" className="error">{error}</p>}
    </>
  );
}
