import type { JSONContent } from "@tiptap/react";
import drawing from "./sample-drawing.json";

const text = (t: string, ...marks: string[]): JSONContent => ({ type: "text", text: t, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const p = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });
const h = (level: number, t: string): JSONContent => ({ type: "heading", attrs: { level }, content: [text(t)] });
const li = (...content: JSONContent[]): JSONContent => ({ type: "listItem", content: [p(...content)] });

export const growthWidget = `<style>
  .w { font: 14px/1.4 system-ui, sans-serif; color: #333; padding: 14px 16px; border: 1px solid #e3e3e3; border-radius: 10px; background: #fff }
  .bars { display: flex; align-items: flex-end; gap: 4px; height: 90px; margin: 12px 0 6px }
  .bars div { flex: 1; background: #5b7cfa; border-radius: 3px 3px 0 0; transition: height .2s }
  input { width: 100% }
</style>
<div class="w">
  Growing at <b id="r">7</b>% a year for 20 years turns 100 into <b id="v"></b>
  <input id="s" type="range" min="1" max="15" value="7">
  <div class="bars" id="b"></div>
</div>
<script>
  const draw = () => {
    const rate = s.value / 100; r.textContent = s.value;
    v.textContent = Math.round(100 * Math.pow(1 + rate, 20));
    b.innerHTML = Array.from({ length: 20 }, (_, i) => '<div style="height:' + (Math.pow(1 + rate, i + 1) / Math.pow(1.15, 20) * 100) + '%"></div>').join("");
  };
  s.oninput = draw; draw();
</script>`;

export const sampleDoc: JSONContent = {
  type: "doc",
  content: [
    h(1, "Welcome to Inkwrite"),
    p(text("A calm place to write. Everything on this page is editable, so try things here.")),
    h(2, "Write the way you think"),
    {
      type: "bulletList",
      content: [
        li(text("Markdown works as you type: "), text("# heading", "code"), text(", "), text("- list", "code"), text(", "), text("[ ] to-do", "code"), text(", "), text("> quote", "code"), text(", "), text("**bold**", "code"), text(".")),
        li(text("Type "), text("/", "code"), text(" to add tables, math, drawings, images, code and HTML.")),
        li(text("Select text to change its font or size, make it "), text("bold", "bold"), text(", "), text("italic", "italic"), text(" or a link.")),
        li(text("Click the document title to rename it, or open the grid to find your other documents.")),
        li(text("Start fresh any time from the "), text("Inkwrite", "bold"), text(" menu, top left.")),
      ],
    },
    h(2, "Math"),
    p(
      text("Type a formula between dollar signs, like the golden ratio "),
      { type: "mathInline", attrs: { latex: "\\varphi = \\frac{1+\\sqrt{5}}{2}" } },
      text(", or start a line with "),
      text("$$", "code"),
      text(" followed by a space for one on its own line. Click any formula to edit it."),
    ),
    { type: "mathBlock", attrs: { latex: "\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}" } },
    h(2, "Code"),
    {
      type: "codeBlock",
      attrs: { language: "typescript" },
      content: [text("function greet(name: string) {\n  return `Hello, ${name}!`;\n}")],
    },
    h(2, "Drawings"),
    p(text("Type "), text("/draw", "code"), text(" to sketch with Excalidraw. Click a drawing to edit, then click back into your text.")),
    { type: "drawing", attrs: drawing },
    h(2, "Anything else"),
    p(text("When no block fits, an HTML block runs your own HTML, CSS and JavaScript in a sandbox:")),
    { type: "htmlBlock", attrs: { html: growthWidget } },
    { type: "blockquote", content: [p(text("A good example can do the work of a page of explanation."))] },
    p(),
  ],
};

export const blankDoc: JSONContent = { type: "doc", content: [p()] };
