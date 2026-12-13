import { Extension, type Editor } from "@tiptap/react";
import type { Node } from "@tiptap/pm/model";
import { closeHistory } from "@tiptap/pm/history";
import { Plugin, PluginKey, TextSelection, type SelectionBookmark } from "@tiptap/pm/state";
import { ArrowDown, ArrowUp, ArrowDownUp, CornerUpLeft, Search, X } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";

// Keep the original selection across jumps, even when a phone closes
// the outline or a writer edits a paragraph above it.
type ReturnPoint = { bookmark: SelectionBookmark; y: number };
const returnKey = new PluginKey<ReturnPoint | null>("outlineReturn");
export const OutlineReturn = Extension.create({
  name: "outlineReturn",
  addProseMirrorPlugins() {
    return [new Plugin<ReturnPoint | null>({
      key: returnKey,
      state: {
        init: () => null,
        apply(tr, previous) {
          const requested = tr.getMeta(returnKey);
          if (requested !== undefined) return requested;
          if (!previous || !tr.docChanged) return previous;
          if (tr.mapping.mapResult(0, 1).deleted && tr.mapping.mapResult(tr.before.content.size, -1).deleted) return null;
          return { ...previous, bookmark: previous.bookmark.map(tr.mapping) };
        },
      },
    })];
  },
});

type Heading = { pos: number; title: string; level: number; end: number; previous?: Heading; next?: Heading };

function headings(doc: Node) {
  const sections: Heading[] = [];
  const path: Heading[] = [];
  doc.forEach((node, pos) => {
    if (node.type.name !== "heading") return;
    const level = node.attrs.level;
    const heading: Heading = { pos, title: node.textContent || "Untitled", level, end: doc.content.size };
    while (path.length && path.at(-1)!.level >= level) {
      const closed = path.pop()!;
      closed.end = pos;
      if (closed.level === level) {
        closed.next = heading;
        heading.previous = closed;
      }
    }
    sections.push(heading);
    path.push(heading);
  });
  return sections;
}

// Reorder whole sibling sections, including nested headings and non-text
// blocks. One history event keeps the original document and caret recoverable.
function move(editor: Editor, a: Heading, b: Heading, target: Heading) {
  const { state, view } = editor;
  const { doc, selection } = state;
  const first = doc.content.cut(a.pos, b.pos);
  const second = doc.content.cut(b.pos, b.end);
  const tr = closeHistory(state.tr).replaceWith(a.pos, b.end, second.append(first));
  const shift = (pos: number) => pos < a.pos || pos >= b.end ? pos :
    pos < b.pos ? pos + second.size : pos - first.size;
  if (selection instanceof TextSelection && selection.from > target.pos && selection.to < target.end) {
    tr.setSelection(TextSelection.create(tr.doc, shift(selection.anchor), shift(selection.head)));
  } else {
    tr.setSelection(TextSelection.create(tr.doc, shift(target.pos) + 1));
  }
  view.dispatch(tr.setMeta(returnKey, null));
  view.dispatch(closeHistory(view.state.tr));
  view.focus();
}

const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "word" }) : null;
const counts = new WeakMap<Node, number>();
export function countWords(node: Node): number {
  const cached = counts.get(node);
  if (cached != null) return cached;
  let total = 0;
  if (node.type.name==="mathBlock") total=1;
  else if (node.isTextblock) {
    // Count each inline or display equation once, regardless of source length.
    const text = node.textBetween(0, node.content.size, " ", leaf=>leaf.type.name==="mathInline" ? " x " : " ")
      // Join word-internal hyphens, keeping dashes and spaced minus signs as boundaries.
      .replace(/([\p{L}\p{M}\p{N}])[-‐‑](?=[\p{L}\p{N}])/gu,"$1");
    if (!segmenter) return text.match(/\S+/g)?.length ?? 0;
    for (const part of segmenter.segment(text)) {
      if (part.isWordLike) total++;
    }
  } else node.forEach(child => { total += countWords(child); });
  counts.set(node, total);
  return total;
}

export function WordCount({editor}: {editor: Editor}) {
  const compute = () => {
    const { doc, selection } = editor.state;
    const total = countWords(doc);
    const selected = selection instanceof TextSelection && !selection.empty
      ? countWords(doc.cut(selection.from, selection.to)) : null;
    return { total, selected };
  };
  const [count, set] = useState(compute);
  useEffect(() => {
    let timer = 0;
    const refresh = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => set(compute()), 120);
    };
    editor.on("selectionUpdate", refresh);
    editor.on("update", refresh);
    return () => {
      clearTimeout(timer);
      editor.off("selectionUpdate", refresh);
      editor.off("update", refresh);
    };
  }, [editor]);
  return <span className="word-count">
    {count.selected != null && <>{count.selected.toLocaleString()} of </>}{count.total.toLocaleString()} {count.total === 1 ? "word" : "words"}
  </span>;
}

type Props = { editor: Editor; close: () => void; find: () => void };

// A node selection ends at the start of the following block. Keep a
// selected diagram in its own section even when a heading follows it.
function sectionPosition(editor: Editor) {
  const { selection } = editor.state;
  return selection instanceof TextSelection ? selection.head : selection.from;
}

const sectionAt = (items: Heading[], pos: number) =>
  items.reduce((last, item, i) => item.pos <= pos ? i : last, -1);

export const Outline = memo(function Outline({editor, close, find}: Props) {
  const [list, setList] = useState(() => headings(editor.state.doc));
  const [active, setActive] = useState(() => sectionAt(list, sectionPosition(editor)));
  const [back, setBack] = useState(!!returnKey.getState(editor.state));
  const [moving, setMoving] = useState(false);
  const [notice, announce] = useState("");
  const root = useRef<HTMLElement>(null);
  const narrow = () => matchMedia("(max-width: 900px)").matches;


  useEffect(() => {
    const pane = editor.view.dom.closest(".write-pane")!;
    // Position changes alone need no React work. Resolve the latest offsets
    // when a heading is clicked so typing in long drafts stays inexpensive.
    let doc = editor.state.doc;
    let items = headings(doc);
    const change = () => {
      if (doc !== editor.state.doc) {
        doc = editor.state.doc;
        const next = headings(doc);
        if (items.length !== next.length || next.some((h, i) => h.level !== items[i].level || h.title !== items[i].title)) {
          setList(next);
        }
        items = next;
      }
      setActive(sectionAt(items, sectionPosition(editor)));
      setBack(!!returnKey.getState(editor.state));
    };
    const track = () => {
      const { top, bottom, left, width } = pane.getBoundingClientRect();
      const y = top + (pane.querySelector(".format-dock")?.clientHeight ?? 0) + 40;
      const caret = editor.view.coordsAtPos(sectionPosition(editor));
      if (caret.top >= y - 40 && caret.top < bottom) setActive(sectionAt(items, sectionPosition(editor)));
      else setActive(sectionAt(items, editor.view.posAtCoords({left: left + width / 2, top: y})?.pos ?? 0));
    };
    const away = (e: PointerEvent) => {
      if (narrow() && !(e.target as Element).closest(".outline, .outline-toggle")) close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && (root.current?.contains(e.target as Element) || narrow())) {
        close();
        editor.view.focus();
      }
    };
    editor.on("update", change);
    editor.on("selectionUpdate", change);
    pane.addEventListener("scroll", track);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    track();
    return () => {
      editor.off("update", change);
      editor.off("selectionUpdate", change);
      pane.removeEventListener("scroll", track);
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [editor, close]);

  useEffect(() => {
    root.current?.querySelector('[aria-current="location"]')?.scrollIntoView({block:"nearest"});
  }, [active]);

  const reveal = (pos: number, offset = 42) => {
    const pane = editor.view.dom.closest(".write-pane")!;
    const top = pane.getBoundingClientRect().top + (pane.querySelector(".format-dock")?.clientHeight ?? 0);
    pane.scrollTop += editor.view.coordsAtPos(pos).top - top - offset;
  };
  const jump = (index: number) => {
    const {selection, tr, doc} = editor.state;
    const item = headings(doc)[index];
    if (!item) return;
    const pane = editor.view.dom.closest(".write-pane")!;
    const y = editor.view.coordsAtPos(selection.head).top - pane.getBoundingClientRect().top -
      (pane.querySelector(".format-dock")?.clientHeight ?? 0);
    if (!back && selection.head !== item.pos + 1) {
      tr.setMeta(returnKey, { bookmark: selection.getBookmark(), y });
    }
    editor.view.dispatch(tr.setSelection(TextSelection.create(doc, item.pos + 1)));
    editor.view.focus();
    reveal(item.pos + 1);
    if (narrow()) close();
  };
  const goBack = () => {
    const point = returnKey.getState(editor.state);
    if (!point) return;
    const selection = point.bookmark.resolve(editor.state.doc);
    editor.view.dispatch(editor.state.tr.setSelection(selection).setMeta(returnKey, null));
    setBack(false);
    editor.view.focus();
    const pane = editor.view.dom.closest(".write-pane")!;
    reveal(selection.head, point.y >= 0 && point.y < pane.clientHeight - 48 ? point.y : 42);
    if (narrow()) close();
  };
  const reorder = (index: number, direction: "previous" | "next") => {
    const target = headings(editor.state.doc)[index];
    const other = target?.[direction];
    if (!other || editor.view.dom.querySelector(".drawing-editor,.html-editor,.math-editor")) return;
    const [a,b] = direction === "previous" ? [other,target] : [target,other];
    move(editor, a, b, target);
    reveal(editor.state.selection.head);
    announce("Moved " + target.title + (target === b ? " before " + a.title : " after " + b.title));
  };

  return <nav className="outline" data-moving={moving} aria-label="Document outline" ref={root}>
    <div className="outline-head"><strong>Outline <sup aria-hidden="true">[{list.length}]</sup></strong>
      {list.some(item => item.previous || item.next) &&
        <button className="move-toggle" aria-label="Reorder sections" title="Reorder sections" aria-pressed={moving}
          onClick={() => setMoving(!moving)}><ArrowDownUp size={17}/></button>}
      <button aria-label="Find in document" title="Find in document" onClick={find}><Search size={16}/></button>
      <button aria-label="Close outline" onClick={() => { close(); editor.view.focus(); }}><X size={17}/></button>
    </div>
    <div className="outline-list">
      {list.length === 0 && <p>Type <kbd>##</kbd> and a space to start a section. Its heading will appear here.</p>}
      {list.map((item, i) => {
        const {previous, next} = item;
        return <div className="outline-row" key={item.pos} data-level={item.level}>
          <button className="section-link" aria-current={active === i ? "location" : undefined}
            title={item.title} onClick={() => jump(i)}>{item.title}</button>
          <div className="section-move">
            {previous && <button title="Move section up" aria-label={"Move " + item.title + " up"}
              onClick={() => reorder(i,"previous")}><ArrowUp size={14}/></button>}
            {next && <button title="Move section down" aria-label={"Move " + item.title + " down"}
              onClick={() => reorder(i,"next")}><ArrowDown size={14}/></button>}
          </div>
        </div>;
      })}
    </div>
    {back && <button className="back-passage" onClick={goBack}><CornerUpLeft size={14}/>Back to passage</button>}
    <div className="outline-foot"><WordCount editor={editor} /></div>
    <div className="sr-only" role="status">{notice}</div>
  </nav>;
});
