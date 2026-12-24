// The draft as the page's inline script (pen.ts) keeps it until the editor
// takes over (Takeaway.tsx), and the localStorage key both save it under.

export type Pen = {
  text: string | null;
  head: number;
  held: string[];
  armed: boolean;
  live: boolean;
  composing: boolean;
  /** A way to start (starters.ts) chosen, or restored, before the editor is in charge. */
  starter: string | undefined;
  take: () => string[];
};

declare global {
  interface Window { __pen?: Pen }
}

export const draftKey = "wavmo.lp.draft";

// The plain draft as the editor's document: one paragraph per line.
export function docFromText(text: string) {
  return { type: "doc", content: text.split("\n").map(line => ({ type: "paragraph", content: line ? [{ type: "text", text: line }] : [] })) };
}

// A character offset in that text as a position in that document.
export function positionAt(text: string, offset: number) {
  let position = 1;
  for (const line of text.split("\n")) {
    if (offset <= line.length) return position + offset;
    offset -= line.length + 1;
    position += line.length + 2;
  }
  return position - 1;
}

/** The / menu on this page leads with the blocks the page has just shown. */
export const slashFirst = ["Drawing", "Math", "HTML", "Image"];
