import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { Divider, useShare } from "./Workspace.js";

/** As in style.css: on such a screen the parts are one swipe apart. */
const isNarrow = () => matchMedia("(max-width: 56rem)").matches;

const LABELS = { character: "Character", party: "Party", notes: "Notes", own: "My notes" } as const;
export type Part = keyof typeof LABELS;

/** Which of the parts a player looks at. */
export function useParts(order: readonly Part[]) {
  const [tab, setTab] = useState<Part>("character");
  /** Shows the sheet and the notes together on a wide screen. */
  const [beside, setBeside] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const shownTab = useRef(tab);
  shownTab.current = tab;

  function scrollTo(next: Part, behavior: ScrollBehavior) {
    frame.current?.scrollTo({ left: order.indexOf(next) * frame.current.clientWidth, behavior });
  }

  // On a small screen the scroll position decides which tab is on.
  function followScroll() {
    const { scrollLeft = 0, clientWidth = 1 } = frame.current ?? {};
    if (isNarrow()) setTab(order[Math.round(scrollLeft / clientWidth)] ?? "character");
  }

  // Turning the phone or changing the window keeps the same part in view.
  useEffect(() => {
    const keep = () => isNarrow() && scrollTo(shownTab.current, "instant");
    window.addEventListener("resize", keep);
    return () => window.removeEventListener("resize", keep);
  }, []);

  function show(next: Part) {
    if (!isNarrow()) return setTab(next);
    const isNext = Math.abs(order.indexOf(next) - order.indexOf(tab)) === 1;
    scrollTo(next, isNext && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "instant");
  }

  return {
    order,
    tab,
    beside,
    setBeside,
    frame,
    followScroll,
    show,
    /** Shows one part alone. */
    choose(next: Part) {
      setBeside(false);
      show(next);
    },
    /** Opens the sheet or the notes, next to the other one where there is room. */
    showBeside(next: "character" | "notes") {
      if (isNarrow()) show(next);
      else setBeside(true);
    },
  };
}

/** Tabs for the parts. All of them stay loaded, so nobody loses their place by looking at another one. */
export function Parts({ parts, content }: { parts: ReturnType<typeof useParts>; content: Partial<Record<Part, ReactNode>> }) {
  const { order, tab, beside, setBeside, frame, followScroll, choose } = parts;
  const [share, resize] = useShare();
  const isShown = (part: Part) => (beside ? part === "character" || part === "notes" : part === tab);
  return (
    <div className="player">
      <nav aria-label="Parts">
        {order.map((part) => (
          <button key={part} type="button" aria-current={tab === part && !(beside && !isNarrow())} onClick={() => choose(part)}>{LABELS[part]}</button>
        ))}
        <button type="button" className="beside" aria-pressed={beside} onClick={() => setBeside(!beside)}>Character and notes</button>
      </nav>
      <div ref={frame} className={beside ? "parts beside" : "parts"} onScroll={followScroll} style={{ "--share": `${share}%` } as CSSProperties}>
        {order.map((part) => [
          part === "notes" && <Divider key="divider" share={share} onChange={resize} />,
          <div key={part} className="pane" data-shown={isShown(part)}>{content[part]}</div>,
        ])}
      </div>
    </div>
  );
}
