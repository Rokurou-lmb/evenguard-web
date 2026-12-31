import { createContext, useContext } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Entry } from "../shared/types.js";
import { pictureUrl } from "./api.js";
import { pictureAt, readCaption, type Size, SIZES } from "./embeds.js";
import { Picture } from "./Pictures.js";

interface Props {
  campaign: string;
  body: string;
  characters: Entry[];
  onToggleTask: (line: number) => void;
  /** The numbers are where the Markdown of the picture starts and ends. */
  onResize: (start: number, end: number, size: Size) => void;
  onOpenCharacter: (id: string) => void;
}

interface TextNode {
  type: string;
  value?: string;
  url?: string;
  children?: TextNode[];
}

const LINK = "#character-";

/** Turns [[maelis-thornwick]] into a link. Code and existing links stay as they are. */
function characterLinks() {
  const visit = (node: TextNode): void => {
    if (!node.children || node.type === "link") return;
    node.children = node.children.flatMap((child) => {
      if (child.type !== "text") {
        visit(child);
        return [child];
      }
      return (child.value ?? "").split(/\[\[([a-z0-9-]+)\]\]/).flatMap((part, index): TextNode[] => {
        if (index % 2 === 1) return [{ type: "link", url: LINK + part, children: [{ type: "text", value: part }] }];
        return part ? [{ type: "text", value: part }] : [];
      });
    });
  };
  return visit;
}

const Preview = createContext<Omit<Props, "body"> | null>(null);
const TaskLine = createContext(0);

const components: Components = {
  a({ href = "", children }) {
    const { characters, onOpenCharacter } = useContext(Preview)!;
    if (!href.startsWith(LINK)) return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
    const character = characters.find(({ id }) => id === href.slice(LINK.length));
    if (!character) return <span className="quiet" title="You can't open this character">{children}</span>;
    return <button type="button" className="link" onClick={() => onOpenCharacter(character.id)}>{character.name}</button>;
  },
  p({ node, children }) {
    // A picture brings buttons and a caption, which HTML does not allow in a paragraph.
    const hasPicture = node?.children.some((child) => child.type === "element" && child.tagName === "img");
    return hasPicture ? <div className="paragraph">{children}</div> : <p>{children}</p>;
  },
  img({ node, src, alt = "" }) {
    const { campaign, onResize } = useContext(Preview)!;
    const { caption, size } = readCaption(alt);
    const picture = typeof src === "string" ? pictureAt(src) : null;
    const start = node?.position?.start.offset;
    const end = node?.position?.end.offset;
    if (!picture) return <img src={src} alt={caption} />;
    return (
      <figure className={`embed ${size}`}>
        <Picture src={pictureUrl(campaign, picture.kind, picture.id, picture.file)} alt={caption || "Picture"} />
        {caption && <figcaption>{caption}</figcaption>}
        {start !== undefined && end !== undefined && (
          <select aria-label="Picture size" value={size} onChange={({ target }) => onResize(start, end, target.value as Size)}>
            {Object.entries(SIZES).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        )}
      </figure>
    );
  },
  li({ node, className, children }) {
    return (
      <TaskLine value={node?.position?.start.line ?? 0}>
        <li className={className}>{children}</li>
      </TaskLine>
    );
  },
  input({ checked }) {
    const line = useContext(TaskLine);
    const { onToggleTask } = useContext(Preview)!;
    return <input type="checkbox" aria-label="Done" checked={checked ?? false} onChange={() => onToggleTask(line)} />;
  },
};

export function NotesPreview({ body, ...actions }: Props) {
  return (
    <article className="preview" aria-label="Preview">
      <Preview value={actions}>
        <Markdown remarkPlugins={[remarkGfm, characterLinks]} components={components}>{body}</Markdown>
      </Preview>
    </article>
  );
}
