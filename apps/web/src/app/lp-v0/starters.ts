import type { JSONContent } from "@tiptap/react";

// Round 11. Three short starts for "your turn", shortened from the app's own
// examples (src/editor/examples.ts) so each reads in the first view of the box.
// The names and labels also live in the page HTML (Ending.tsx), so a choice
// works before this module has loaded (pen.ts).
export const starterNames = ["research", "engineering", "journal"] as const;
export type Starter = (typeof starterNames)[number];
export const starterLabels: Record<Starter, string> = {
  research: "a research note",
  engineering: "an engineering doc",
  journal: "a journal entry",
};

const text = (value: string): JSONContent => ({ type: "text", text: value });
const paragraph = (value = ""): JSONContent => ({ type: "paragraph", content: value ? [text(value)] : [] });
const heading = (value: string): JSONContent => ({ type: "heading", attrs: { level: 3 }, content: [text(value)] });

export const starters: Record<Starter, JSONContent> = {
  research: { type: "doc", content: [
    heading("A room with an echo"),
    paragraph("How long does a clap linger in the hall once the audience arrives? Sabine's estimate:"),
    { type: "mathBlock", attrs: { latex: "T_{60} \\approx 0.161 \\frac{V}{A}" } },
    paragraph(),
  ]},
  engineering: { type: "doc", content: [
    heading("A delay you can hear"),
    paragraph("An echo adds a quieter copy of the signal, d samples late:"),
    // Short lines: no wrapping in the box on a phone.
    { type: "codeBlock", attrs: { language: "typescript" }, content: [
      text("for (let n = d; n < N; n++)\n  y[n] = x[n] + 0.4 * x[n - d]"),
    ]},
    paragraph(),
  ]},
  journal: { type: "doc", content: [
    heading("The last ferry"),
    paragraph("I missed it by four minutes. From the end of the pier I could see a woman carrying a lemon tree up to the top deck."),
    paragraph("The man in the ticket office lent me a pencil and said the next boat would come when the fog lifted."),
  ]},
};
