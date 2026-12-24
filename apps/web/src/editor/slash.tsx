import { Table2, Pilcrow, Heading1, Heading2, Heading3, List, ListOrdered, ListChecks, Quote, Code2, Sigma, PenTool, Image, FileCode2, Minus } from "lucide-react";
import { Extension, type Editor, type Range } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion, { exitSuggestion, type SuggestionProps } from "@tiptap/suggestion";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { loadDrawingEditor } from "./blocks/drawing";
import { pickImages } from "./blocks/image";
import { insertBlock } from "./blocks/shared";

type Item = { title: string; hint: string; keywords: string[]; run: (editor: Editor, range: Range) => void };

const block = (type: string) => (editor: Editor, range: Range) => insertBlock(editor, range, { type });

export const insertDrawing = block("drawing");

// The hint is the Markdown you could type instead, so the menu teaches it.
export const ITEMS: Item[] = [
  { title: "Text", hint: "", keywords: ["p", "paragraph", "plain"], run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run() },
  { title: "Heading 1", hint: "#", keywords: ["h1", "title"], run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 1 }).run() },
  { title: "Heading 2", hint: "##", keywords: ["h2", "subtitle"], run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 2 }).run() },
  { title: "Heading 3", hint: "###", keywords: ["h3"], run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 3 }).run() },
  { title: "Bullet list", hint: "-", keywords: ["ul", "bullets", "unordered"], run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run() },
  { title: "Numbered list", hint: "1.", keywords: ["ol", "ordered", "numbers"], run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run() },
  { title: "To-do list", hint: "[ ]", keywords: ["todo", "task", "checkbox", "check"], run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run() },
  { title: "Table", hint: "", keywords: ["grid","spreadsheet","csv"], run: (e,r) => e.chain().focus().deleteRange(r).insertTable({rows:3,cols:3,withHeaderRow:true}).run() },
  { title: "Quote", hint: ">", keywords: ["blockquote", "quote"], run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run() },
  { title: "Code", hint: "```", keywords: ["codeblock", "snippet", "pre"], run: (e, r) => e.chain().focus().deleteRange(r).setCodeBlock().run() },
  { title: "Math", hint: "$$", keywords: ["formula", "equation", "latex", "tex"], run: block("mathBlock") },
  { title: "Drawing", hint: "", keywords: ["draw", "excalidraw", "diagram", "sketch", "whiteboard"], run: insertDrawing },
  { title: "Image", hint: "", keywords: ["img", "picture", "photo", "upload"], run: (e, r) => (e.chain().focus().deleteRange(r).run(), pickImages(e)) },
  { title: "HTML", hint: "", keywords: ["embed", "custom", "widget", "iframe", "interactive"], run: block("htmlBlock") },
  { title: "Divider", hint: "---", keywords: ["hr", "line", "separator", "rule"], run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },
];

// `first` lifts those titles to the top of the unfiltered menu, in that order
// (the landing page leads with the blocks it has just shown). Empty keeps the
// app's own order.
export function filterItems(query: string, first: string[] = []) {
  const q = query.toLowerCase().trim();
  if (!q) return first.length ? [
    ...first.flatMap(title => ITEMS.filter(item => item.title === title)),
    ...ITEMS.filter(item => !first.includes(item.title)),
  ] : ITEMS;
  const score = (item: Item) => {
    const title = item.title.toLowerCase();
    if (item.keywords.includes(q) || title === q) return 0;
    if (title.startsWith(q) || item.keywords.some((k) => k.startsWith(q))) return 1;
    if (title.split(" ").some((w) => w.startsWith(q))) return 2;
    return title.includes(q) ? 3 : 9;
  };
  return ITEMS.map((item) => ({ item, s: score(item) }))
    .filter((x) => x.s < 9)
    .sort((a, b) => a.s - b.s)
    .map((x) => x.item);
}

// A tiny store so the suggestion plugin can drive a React menu.
type MenuState = { items: Item[]; index: number; rect: DOMRect | null; choose: (item: Item) => void } | null;
let menu: MenuState = null;
const listeners = new Set<() => void>();
const setMenu = (next: MenuState) => {
  menu = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));

function fromProps(props: SuggestionProps<Item>, index = 0): MenuState {
  return { items: props.items, index, rect: props.clientRect?.() ?? null, choose: (item) => props.command(item) };
}

const slashKey = new PluginKey("slash");

export const SlashCommand = Extension.create<{ first: string[] }>({
  name: "slashCommand",
  addOptions() {
    return { first: [] };
  },
  onBlur() {
    exitSuggestion(this.editor.view, slashKey);
  },
  addProseMirrorPlugins() {
    return [
      Suggestion<Item>({
        editor: this.editor,
        pluginKey: slashKey,
        char: "/",
        items: ({ query }) => filterItems(query, this.options.first),
        allow: ({ editor }) => !editor.isActive("codeBlock") && !editor.isActive("table"),
        command: ({ editor, range, props }) => props.run(editor, range),
        render: () => ({
          onStart: (props) => setMenu(fromProps(props)),
          onUpdate: (props) => setMenu(fromProps(props)),
          onExit: () => setMenu(null),
          onKeyDown: ({ event, view }) => {
            if (!menu) return false;
            if (!menu.items.length) {
              if (event.key !== "Escape") return false;
              exitSuggestion(view, slashKey);
              return true;
            }
            const n = menu.items.length;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              const step = event.key === "ArrowDown" ? 1 : -1;
              setMenu({ ...menu, index: (menu.index + step + n) % n });
              return true;
            }
            if (event.key === "Enter" || event.key === "Tab") {
              menu.choose(menu.items[menu.index]);
              return true;
            }
            if (event.key === "Escape") {
              exitSuggestion(view, slashKey);
              return true;
            }
            return false;
          },
        }),
      }),
    ];
  },
});

const icons: Record<string, typeof Pilcrow> = {
  Text: Pilcrow, "Heading 1": Heading1, "Heading 2": Heading2, "Heading 3": Heading3, "Bullet list": List,
  "Numbered list": ListOrdered, "To-do list": ListChecks, Quote, Code: Code2, Math: Sigma,
  Table: Table2, Drawing: PenTool, Image, HTML: FileCode2, Divider: Minus,
};

export function SlashMenu() {
  const state = useSyncExternalStore(subscribe, () => menu);
  const list = useRef<HTMLDivElement>(null);
  const currentItem = state?.items[state.index];
  useEffect(() => {
    if (currentItem?.title === "Drawing" && !list.current?.closest("[inert]")) void loadDrawingEditor();
  }, [currentItem]);
  useEffect(() => {
    list.current?.querySelector(".is-active")?.scrollIntoView({ block: "nearest" });
  }, [state?.index]);
  if (!state || !state.rect) return null;
  // Keep a miss on the command line so it never covers the next block.
  if (!state.items.length) {
    const { right, top, height } = state.rect;
    const left = Math.min(innerWidth - 148, right + 14);
    if (left < right) {
      const y = state.rect.bottom + 30 < innerHeight ? state.rect.bottom + 4 : top - 29;
      return <span className="slash-empty wrapped" role="status" style={{top:y,right:14}}>No matching blocks</span>;
    }
    return <span className="slash-empty" role="status" style={{top:top+height/2,left}}>No matching blocks</span>;
  }
  // Open on whichever side of the cursor has more room, never past the window.
  const above = state.rect.top - 8;
  const below = window.innerHeight - state.rect.bottom - 8;
  const maxHeight = Math.min(320, Math.max(above, below) - 6);
  const left = Math.max(8, Math.min(state.rect.left, window.innerWidth - 248));
  const inline = state.items.length===1 && state.rect.right+212<innerWidth;
  const needed = Math.min(320,state.items.length*44+16);
  const style = inline ? {top:Math.max(8, Math.min(innerHeight-58,state.rect.top+state.rect.height/2-22)), left:state.rect.right+12, width:"max-content"} :
    below >= above || below >= needed ? { top: state.rect.bottom + 6, left, maxHeight } : { bottom: window.innerHeight - state.rect.top + 6, left, maxHeight };
  return (
    <div className={inline ? "slash-menu single" : "slash-menu"} style={style} ref={list} role="listbox">
      {state.items.map((item, i) => {
        const Icon = icons[item.title];
        return (
        <button
          type="button"
          key={item.title}
          role="option"
          aria-selected={i === state.index}
          className={i === state.index ? "is-active" : ""}
          onMouseDown={(e) => e.preventDefault()}
          // Only a real mouse movement picks an item; a pointer that happens to
          // rest where the menu opens must not change what Enter chooses.
          onMouseMove={(e) => (e.movementX || e.movementY) && i !== state.index && setMenu({ ...state, index: i })}
          onClick={() => state.choose(item)}
        >
          <Icon size={17}/><span>{item.title}</span>
          {item.hint && <kbd>{item.hint}</kbd>}
        </button>
      ); })}
    </div>
  );
}
