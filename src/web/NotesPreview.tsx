import { createContext, useContext } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Entry } from "../shared/types.js";

interface Props {
  body: string;
  characters: Entry[];
  onToggleTask: (line: number) => void;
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
    if (!character) return <span className="quiet" title="There is no character with this name yet">{children}</span>;
    return <button type="button" className="link" onClick={() => onOpenCharacter(character.id)}>{character.name}</button>;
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
