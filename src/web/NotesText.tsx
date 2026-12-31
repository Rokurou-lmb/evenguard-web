import { type ComponentProps, type KeyboardEvent, type RefObject, useLayoutEffect, useRef, useState } from "react";
import type { RegisterEntry } from "../shared/types.js";
import { matching, mentionAt } from "./mentions.js";

interface Props extends Omit<ComponentProps<"textarea">, "ref" | "onSelect" | "onBlur" | "onKeyDown"> {
  area: RefObject<HTMLTextAreaElement | null>;
  register: RegisterEntry[];
  onInsert: (area: HTMLTextAreaElement, start: number, end: number, insert: string) => void;
}

const MOST = 6;

/** The text field of the notes. It suggests characters after an @. */
export function NotesText({ area, register, onInsert, ...field }: Props) {
  const [typing, setTyping] = useState<ReturnType<typeof mentionAt>>(null);
  const [chosen, setChosen] = useState(0);
  const [place, setPlace] = useState({ left: 0, top: 0 });
  /** Where the tag starts whose suggestions were closed with Escape. */
  const dismissed = useRef<number | null>(null);
  const list = useRef<HTMLUListElement>(null);

  const found = typing ? matching(register, typing.query).slice(0, MOST) : [];
  const isOpen = found.length > 0;

  function look() {
    const { value, selectionStart, selectionEnd } = area.current!;
    const next = selectionStart === selectionEnd ? mentionAt(value, selectionStart) : null;
    if (next?.start !== dismissed.current) dismissed.current = null;
    if (next?.start !== typing?.start || next?.query !== typing?.query) setChosen(0);
    setTyping(next && next.start === dismissed.current ? null : next);
  }

  useLayoutEffect(() => {
    if (!isOpen || !typing) return;
    const { left, top } = placeOf(area.current!, typing.start);
    const room = area.current!.clientWidth - list.current!.offsetWidth;
    setPlace({ left: Math.max(0, Math.min(left, room)), top });
  }, [isOpen, typing?.start, typing?.query]);

  function pick({ id }: RegisterEntry) {
    const { value, selectionEnd } = area.current!;
    setTyping(null);
    onInsert(area.current!, typing!.start, selectionEnd, `@${id}${/^\s/.test(value.slice(selectionEnd)) ? "" : " "}`);
  }

  function press(event: KeyboardEvent) {
    if (!isOpen || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (event.key === "ArrowDown") setChosen((chosen + 1) % found.length);
    else if (event.key === "ArrowUp") setChosen((chosen + found.length - 1) % found.length);
    else if (event.key === "Enter" || event.key === "Tab") pick(found[chosen] ?? found[0]!);
    else if (event.key === "Escape") {
      dismissed.current = typing!.start;
      setTyping(null);
    } else return;
    event.preventDefault();
  }

  return (
    <div className="write">
      <textarea
        {...field}
        ref={area}
        aria-autocomplete="list"
        aria-controls={isOpen ? "mentions" : undefined}
        aria-activedescendant={isOpen ? `mention-${chosen}` : undefined}
        onSelect={look}
        onBlur={() => setTyping(null)}
        onKeyDown={press}
      />
      {isOpen && (
        <ul ref={list} id="mentions" role="listbox" aria-label="Characters" style={place}>
          {found.map((entry, index) => (
            // The text field keeps the cursor, so that writing goes on after the choice.
            <li key={entry.id} id={`mention-${index}`} role="option" aria-selected={index === chosen} onMouseDown={(event) => event.preventDefault()} onClick={() => pick(entry)}>
              {entry.name}
              <small>{!entry.npc ? "Party" : entry.visible ? "NPC" : "NPC, hidden from players"}</small>
            </li>
          ))}
        </ul>
      )}
      <span role="status" className="unseen">{isOpen ? `Characters found: ${found.length}. Use the arrow keys and Enter.` : ""}</span>
    </div>
  );
}

/** Where the line below a position is. A copy of the field is measured, because a text field does not tell. */
function placeOf(area: HTMLTextAreaElement, position: number): { left: number; top: number } {
  const copy = document.createElement("div");
  const style = getComputedStyle(area);
  for (const name of ["font", "letterSpacing", "lineHeight", "padding", "tabSize"] as const) copy.style[name] = style[name];
  Object.assign(copy.style, {
    position: "absolute",
    visibility: "hidden",
    boxSizing: "border-box",
    width: `${area.clientWidth}px`,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
  });
  const mark = document.createElement("span");
  mark.textContent = "@";
  copy.append(area.value.slice(0, position), mark);
  area.parentElement!.append(copy);
  const place = { left: mark.offsetLeft, top: mark.offsetTop + mark.offsetHeight - area.scrollTop + 4 };
  copy.remove();
  return place;
}
