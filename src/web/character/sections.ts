/** One part of the free text: a level 2 heading and everything up to the next one. */
export interface Section {
  title: string;
  /** What people edit, without the blank lines around it. */
  text: string;
  /** The exact characters before and after the text, so an untouched file is saved unchanged. */
  before: string;
  after: string;
  /** Whether the file had nothing here, so its blank lines cannot be reused around new text. */
  wasEmpty: boolean;
}

/** Sections the sheet always offers. An empty one is not written to a file that lacks it. */
export const STANDARD_SECTIONS = ["Features", "Spells", "Backstory", "Notes"];

/** Splits the text at its level 2 headings. Text above the first heading gets an empty title. */
export function splitSections(body: string): Section[] {
  const chunks: { title: string; heading: string; content: string }[] = [{ title: "", heading: "", content: "" }];
  let fence: string | null = null;
  for (const line of body.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && fence === null) fence = mark;
    else if (mark && fence !== null && mark[0] === fence[0] && mark.length >= fence.length) fence = null;
    const title = fence === null ? /^##[ \t]+(.*?)[ \t]*#*[ \t]*\r?\n?$/.exec(line)?.[1] : undefined;
    if (title) chunks.push({ title, heading: line, content: "" });
    else chunks[chunks.length - 1]!.content += line;
  }

  const sections = chunks
    .filter(({ title, content }) => title !== "" || content.trim() !== "")
    .map(({ title, heading, content }) => {
      if (content.trim() === "") return { title, text: "", before: heading, after: content, wasEmpty: true };
      const text = content.replace(/^(?:[ \t]*\r?\n)+/, "").trimEnd();
      const start = content.indexOf(text);
      return {
        title,
        text,
        before: heading + content.slice(0, start),
        after: content.slice(start + text.length),
        wasEmpty: false,
      };
    });
  for (const title of STANDARD_SECTIONS) {
    if (!sections.some((section) => section.title.toLowerCase() === title.toLowerCase())) {
      sections.push({ title, text: "", before: "", after: "", wasEmpty: true });
    }
  }
  return sections;
}

export function joinSections(sections: Section[]): string {
  let body = "";
  for (const { title, text, before, after, wasEmpty } of sections) {
    if (!wasEmpty || text.trim() === "") {
      body += before + text + after;
    } else {
      if (body !== "") body = `${body.trimEnd()}\n\n`;
      body += `${before.trimEnd() || `## ${title}`}\n\n${text.trimEnd()}\n\n`;
    }
  }
  return body;
}
