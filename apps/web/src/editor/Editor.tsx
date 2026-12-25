import { flushSync } from "react-dom";
import { TextAlign } from "@tiptap/extension-text-align";
import { insertBlock, startCaption } from "./blocks/shared";
import type { Node as ProseNode } from "@tiptap/pm/model";
import { AllSelection, TextSelection } from "@tiptap/pm/state";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import { markdownPaste } from "./structuredReview";
import { tableExtensions, TableTools, spreadsheet } from "./blocks/table";
import { Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor, useEditorState, type Editor as TiptapEditor, type JSONContent } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import StarterKit from "@tiptap/starter-kit";
import "katex/dist/katex.min.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BlockBoundaries, WritingTab } from "./blocks/boundaries";
import { CodeBlock, revealCodeColumn } from "./blocks/code";
import { Drawing } from "./blocks/drawing";
import { HtmlBlock } from "./blocks/html";
import { ImageBlock } from "./blocks/image";
import { MathBlock, MathInline } from "./blocks/math";
import { typography, lineSpacing } from "./typography";
import { FormatTools, type FormatPanel } from "./FormatTools";
import { LINK_EVENT, LinkShortcuts } from "./links";
import { safeUrl } from "./render";
import { Outline, OutlineReturn, WordCount } from "./Outline";
import { Find, FindHighlights, revealMatch } from "./Find";
import "./writing.css";
import { SuggestionPreview } from "./Review";
import { Starters } from "./Starters";
import { insertDrawing, SlashCommand, SlashMenu } from "./slash";

export const extensions = [
  StarterKit.configure({
    codeBlock: false,
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
  }),
  Placeholder.configure({
    includeChildren:true,
    // Only an empty page gets a hint; the sample and the / menu teach the rest.
    placeholder: ({ editor, node }) => (node.type.name === "heading" ? `Heading ${node.attrs.level}` : editor.isEmpty ? "Start writing, or type / for blocks" : ""),
  }),
  TextAlign.configure({ types: ["heading", "paragraph"] }),
  ...typography, lineSpacing,
  ...tableExtensions,
  TaskList,
  TaskItem.configure({ nested: true }),
  BlockBoundaries,
  WritingTab,
  CodeBlock,
  ImageBlock,
  MathInline,
  MathBlock,
  Drawing,
  HtmlBlock,
  SlashCommand,
  SuggestionPreview,
  FindHighlights,
  OutlineReturn,
  LinkShortcuts,
];

export type WritingPosition = { head: number; scroll: number; y?: number };
export type ReadingPosition = WritingPosition | {
  block: number; offset: number; scroll: number; y?: number;
  type: string; text: string; before?: string; after?: string;
};

function signature(node: ProseNode | null) {
  return node ? node.type.name + "/" + node.textContent : undefined;
}

function visibleBounds(pane: Element) {
  const rect = pane.getBoundingClientRect();
  const viewport = window.visualViewport;
  const top = viewport?.offsetTop ?? 0;
  return {
    top: Math.max(rect.top, top),
    bottom: Math.min(rect.bottom, top + (viewport?.height ?? innerHeight)),
  };
}

function placeLine(editor: TiptapEditor, pane: Element, offset?: number) {
  const line = editor.view.coordsAtPos(editor.state.selection.head);
  const { top, bottom } = visibleBounds(pane);
  const desired = offset == null ? line.top : pane.getBoundingClientRect().top + offset;
  const target = Math.max(top, Math.min(desired, bottom - (line.bottom - line.top) - 20));
  pane.scrollTop += line.top - target;
}

// pagehide can run after the viewport shrinks but before the resize listener.
const lastViewport = new WeakMap<Element,ReturnType<typeof visibleBounds>>();

export function readingPosition(editor: TiptapEditor): ReadingPosition {
  const { $head } = editor.state.selection;
  const doc = editor.state.doc;
  const block = Math.min($head.index(0), doc.childCount - 1);
  const current = doc.child(block);
  const offset = $head.depth ? $head.pos - $head.before(1) : 0;
  const pane = editor.view.dom.closest(".write-pane")!;
  const line = editor.view.coordsAtPos($head.pos);
  const { top, bottom } = visibleBounds(pane);
  const last = lastViewport.get(pane);
  const limit = Math.max(bottom,last?.bottom ?? bottom);
  const y = line.bottom > top && line.top < limit ? line.top - pane.getBoundingClientRect().top : undefined;
  return {
    block, offset, scroll: pane.scrollTop, type: current.type.name, text: current.textContent, y,
    before: signature(doc.maybeChild(block - 1)), after: signature(doc.maybeChild(block + 1)),
  };
}

// Find the same passage even if the other writer inserted or deleted blocks.
// Neighbouring passages disambiguate repeated lines or an edited paragraph.
function matchingPosition(doc: ProseNode, from: ReadingPosition) {
  if ("head" in from) return Math.max(1, Math.min(from.head, doc.content.size - 1));
  let best = -Infinity;
  let position = 1;
  doc.forEach((node, pos, index) => {
    if (node.type.name !== from.type) return;
    let score = node.textContent === from.text ? 6 : 0;
    if (from.before === signature(doc.maybeChild(index - 1))) score += 4;
    if (from.after === signature(doc.maybeChild(index + 1))) score += 4;
    if (from.text && node.textContent && (node.textContent.startsWith(from.text) || from.text.startsWith(node.textContent))) score += 3;
    score += 1 / (1 + Math.abs(index - from.block));
    if (score <= best) return;
    best = score;
    position = pos + Math.min(from.offset, node.nodeSize - 1);
  });
  return position;
}

type Props = { jump?:React.MutableRefObject<string>; ask?:()=>void; resumeAt?: ReadingPosition; instance: React.MutableRefObject<TiptapEditor | null>; pinned: boolean; initial: JSONContent; onChange: (doc: JSONContent, change?:{before:JSONContent; size:number; from:number; index:number; removed:number}) => void; active: boolean; showSample: () => void;
  outline: boolean; closeOutline: () => void; focus: boolean;
  search: boolean; closeSearch: () => void; find: () => void;
  /** Block titles the / menu lists first when nothing is typed. Defaults to the app's own order. */
  slashFirst?: string[];
  collaboration?: {
    extensions: import("@tiptap/core").AnyExtension[];
    readOnly: boolean;
    ready: (editor:TiptapEditor | null)=>void;
  };
};

export function Editor({ jump, ask, resumeAt, instance, pinned, initial, onChange, active, showSample, outline, closeOutline, search, closeSearch, find, focus, slashFirst, collaboration }: Props) {
  const editor = useEditor({
    editable: !collaboration?.readOnly,
    extensions: collaboration ? [...extensions, ...collaboration.extensions] : slashFirst ? extensions.map(extension => extension === SlashCommand ? SlashCommand.configure({ first: slashFirst }) : extension) : extensions,
    content: initial,
    immediatelyRender: false,
    onSelectionUpdate: ({editor}) => {
      // Native arrow navigation uses scroll-padding. Some browsers and
      // programmatic selections can still leave the caret under the header.
      const selection = editor.state.selection;
      if (selection.$head.parent.type.name !== "codeBlock") return;
      requestAnimationFrame(() => {
        if (editor.isDestroyed || editor.state.selection !== selection || !editor.view.hasFocus()) return;
        const node = editor.view.nodeDOM(selection.$head.before());
        const tools = node instanceof Element && node.querySelector(".code-tools");
        const pane = editor.view.dom.closest(".write-pane");
        if (!tools || !pane) return;
        const line = editor.view.coordsAtPos(selection.head);
        const edge = tools.getBoundingClientRect().bottom;
        if (line.top < edge + 3) pane.scrollTop -= edge + 5 - line.top;
        const listing = tools.nextElementSibling;
        if (listing instanceof HTMLPreElement) revealCodeColumn(editor, listing);
      });
    },
    autofocus: collaboration?.readOnly || jump?.current || resumeAt || !active ? false : "end",
    onUpdate: ({ editor, transaction, appendedTransactions }) => {
      // Moving away from provisional formatting must not create a revision.
      if (!transaction.docChanged && appendedTransactions.some(tr => tr.getMeta("discardCaption"))) return;
      const next=editor.getJSON();
      if(transaction.getMeta("replaceDocument") || !transaction.docChanged) return onChange(next);
      const before=transaction.before;
      const size=editor.state.doc.content.size;
      const removed=before.content.size-size;
      let start=0;
      transaction.steps[0]?.getMap().forEach(pos=>{start=pos;});
      const index=editor.state.selection.$head.index(0);
      onChange(next,{
        before:removed>=16?before.toJSON():next, size, removed, index,
        from:before.resolve(start).index(0),
      });
    },
    editorProps: {
      attributes: { class: "prose", spellcheck: "true" },
      scrollThreshold: { top:18, bottom:42, left:0, right:0 },
      scrollMargin: { top:42, bottom:80, left:0, right:0 },
      // A null parser result delegates ordinary text to ProseMirror.
      clipboardTextParser:(text,context,plain)=>(plain?null:spreadsheet(text,context)??markdownPaste(text,context)) as import("@tiptap/pm/model").Slice,
      handleKeyDown(view, event) {
        if ((event.ctrlKey || event.metaKey) && ["b","i","u"].includes(event.key.toLowerCase())) startCaption(view, true);
        return false;
      },
      handleDOMEvents: {
        beforeinput(view, event) {
          if (event.inputType.startsWith("insert")) startCaption(view);
          return false;
        },
      },
    },
  });

  useEffect(() => {
    instance.current = editor;
    collaboration?.ready(editor);
    return () => { instance.current = null; collaboration?.ready(null); };
  }, [instance, editor]);

  useLayoutEffect(() => {
    if (!resumeAt || !editor) return;
    const restore = () => {
      if (editor.isDestroyed) return;
      const pane = editor.view.dom.closest(".write-pane");
      if (!pane) return;
      editor.commands.setTextSelection(matchingPosition(editor.state.doc, resumeAt));
      pane.scrollTop = resumeAt.scroll;
      // A deliberately scrolled reading position has no visible caret.
      if (("head" in resumeAt && resumeAt.y == null) || !pane.clientHeight) return;
      editor.view.focus();
      placeLine(editor, pane, resumeAt.y);
    };
    restore();
    // EditorContent can reattach the same view after the layout effect.
    // Retry only if focus was lost during mounting, never after user input.
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === document.body) restore();
    });
    const cancel = () => cancelAnimationFrame(frame);
    window.addEventListener("pointerdown", cancel, {once:true,capture:true});
    window.addEventListener("keydown", cancel, {once:true,capture:true});
    return () => {
      cancel();
      window.removeEventListener("pointerdown", cancel, true);
      window.removeEventListener("keydown", cancel, true);
    };
  }, [editor, resumeAt]);

  // A soft keyboard may shrink just the visual viewport. Follow the caret
  // only when the line was visible before the resize.
  useLayoutEffect(() => {
    const pane = editor?.view.dom.closest<HTMLElement>(".write-pane");
    if (!active || !editor || !pane) return;
    const viewport = window.visualViewport;
    let bounds = visibleBounds(pane);
    const resize = () => {
      const previous = bounds;
      bounds = visibleBounds(pane);
      lastViewport.set(pane,bounds);
      pane.style.setProperty("--keyboard-space", Math.max(0, innerHeight - bounds.bottom) + "px");
      if (!pane.clientHeight || !editor.view.hasFocus() || !editor.state.selection.empty) return;
      const line = editor.view.coordsAtPos(editor.state.selection.head);
      if (line.top < previous.bottom && line.bottom > previous.top) placeLine(editor, pane);
    };
    resize();
    viewport?.addEventListener("resize", resize);
    window.addEventListener("resize", resize);
    return () => {
      viewport?.removeEventListener("resize", resize);
      window.removeEventListener("resize", resize);
      lastViewport.delete(pane);
      pane.style.removeProperty("--keyboard-space");
    };
  }, [editor, active]);

  // SVGs, fonts and HTML embeds can settle after the browser restores scroll.
  // Keep the initial writing line visible until the writer interacts with it.

  useEffect(() => {
    if (!editor) return;
    const pane = editor.view.dom.closest(".write-pane");
    if (!pane) return;
    const reveal = () => {
      if (!editor.view.hasFocus() || !pane.clientHeight || pane.querySelector(".find-hit.current")) return;
      if (resumeAt) {
        if (resumeAt.y != null || "block" in resumeAt) placeLine(editor, pane, resumeAt.y);
        return;
      }
      const line = editor.view.coordsAtPos(editor.state.selection.head);
      const bounds = pane.getBoundingClientRect();
      const overflow = line.bottom - bounds.bottom;
      if (overflow > -16) pane.scrollTop += overflow + Math.min(100, bounds.height * .2);
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(editor.view.dom);
    const events = ["pointerdown", "wheel", "keydown", "touchstart"];
    const stop = () => {
      observer.disconnect();
      editor.off("focus", reveal);
      for (const event of events) window.removeEventListener(event, stop, true);
    };
    editor.on("focus", reveal);
    for (const event of events) window.addEventListener(event, stop, { capture: true, passive: true });
    return stop;
  }, [editor]);

  // Returning from the library puts the cursor back where it was.
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) editor?.view.focus();
    wasActive.current = active;
  }, [active, editor]);

  useLayoutEffect(() => {
    if (!editor || !active) return;
    const pane = editor.view.dom.closest(".write-pane")!;
    if (editor.view.hasFocus()) placeLine(editor, pane);
    if (!focus) return;
    let frame = 0;
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (editor.view.composing || !editor.view.hasFocus() || !editor.state.selection.empty) return;
        const { top, bottom } = visibleBounds(pane);
        const line = editor.view.coordsAtPos(editor.state.selection.head);
        const limit = top + (bottom - top) * .58;
        if (line.top > limit + 1) pane.scrollTop += line.top - limit;
      });
    };
    follow();
    editor.on("update", follow);
    return () => {
      cancelAnimationFrame(frame);
      editor.off("update", follow);
    };
  }, [editor, active, focus, outline]);

  useEffect(()=>{
    if (!active || !editor || !jump?.current) return;
    const query=jump.current;
    // Let mounting, tab focus and bookmark restoration complete first.
    const frame=requestAnimationFrame(()=>{
      jump.current="";
      if(!editor.isDestroyed) revealMatch(editor,query);
    });
    return ()=>cancelAnimationFrame(frame);
  },[active,editor,jump]);

  if (!editor) return null;
  const startJournal = () => {
    // Chrome may keep targeting the old empty paragraph's DOM range when
    // the editor reuses that paragraph below the newly inserted date.
    editor.view.dom.ownerDocument.getSelection()?.removeAllRanges();
    const date = new Date().toLocaleDateString(undefined, { dateStyle: "full" });
    insertBlock(editor, editor.state.selection, [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: date }] },
      { type: "paragraph" },
    ]);
    editor.view.focus();
  };
  return (<div className="writing-area" hidden={!active}>
    {active && outline && <Outline editor={editor} close={closeOutline} find={find} />}
    <div className="writing-column">
      {active && search && <Find editor={editor} close={closeSearch} />}
      <main className="write-pane">
        {!search && pinned && <SelectionMenu ask={ask} editor={editor} pinned />}
        <div
          className="editor-surface"
          onMouseDown={(e) => {
            if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains("editor")) return;
            e.preventDefault();
            editor.commands.setTextSelection(editor.state.doc.content.size - 1);
            editor.view.focus();
          }}
        >
          <div className="editor">
            <EditorContent editor={editor} />
            {!collaboration?.readOnly && !focus && initial.content?.length === 1 && initial.content[0].type === "paragraph" &&
              <div className="starter-slot">
                <Starters visible={!initial.content[0].content?.length} journal={startJournal}
                  draw={() => insertDrawing(editor, editor.state.selection)} sample={showSample} sampleLabel={collaboration ? "Research note" : undefined} />
              </div>}
            {!collaboration?.readOnly && !search && !pinned && <SelectionMenu ask={ask} editor={editor} pinned={false} />}
            {!collaboration?.readOnly && !search && <TableTools editor={editor} ask={ask}/>}
            <SlashMenu />
          </div>
        </div>
      </main>
      {active && focus && <div className="focus-count"><WordCount editor={editor}/></div>}
    </div>
  </div>);
}

function SelectionMenu({ ask, editor, pinned }: { ask?:()=>void; editor: TiptapEditor; pinned: boolean }) {
  const [format, setFormat] = useState<FormatPanel>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      link: editor.getAttributes("link").href as string | undefined,
      empty: editor.state.selection.empty,
    }),
  });

  const isLinking = linking !== null;
  // The browser stops painting its selection when focus moves into a text
  // field. Show the same range without changing the underlying document.
  useEffect(()=>{
    if(!CSS.highlights || active.empty) return;
    const name="inkwrite-passage";
    const mark=()=>{
      CSS.highlights.delete(name);
      if(editor.isDestroyed || editor.view.hasFocus()) return;
      const selection=editor.state.selection;
      // Node selections contain the controls inside the React node view.
      // Highlighting those would paint the math, HTML and drawing toolbars.
      if (!(selection instanceof TextSelection || selection instanceof AllSelection) || selection.empty) return;
      const {from,to}=selection;
      const range=document.createRange();
      const left=editor.view.domAtPos(from),right=editor.view.domAtPos(to);
      range.setStart(left.node,left.offset);
      range.setEnd(right.node,right.offset);
      CSS.highlights.set(name,new Highlight(range));
    };
    mark();
    editor.on("blur",mark);
    editor.on("focus",mark);
    editor.on("selectionUpdate",mark);
    return ()=>{
      CSS.highlights.delete(name);
      editor.off("blur",mark);
      editor.off("focus",mark);
      editor.off("selectionUpdate",mark);
    };
  },[editor,active.empty]);
  // Keep the selection menu near the ink. Use the visible ends of long
  // selections, and let a pinned toolbar stay put during ordinary typing.
  useLayoutEffect(() => {
    const pane = editor.view.dom.closest<HTMLElement>(".write-pane")!;
    const viewport = window.visualViewport;
    let frame = 0;
    const position = () => {
      const bubble = pane.querySelector<HTMLElement>(".bubble");
      if (!bubble || !pane.clientHeight || editor.isDestroyed) return;
      const {top, bottom} = visibleBounds(pane);
      const bounds = pane.getBoundingClientRect();
      const height = bubble.offsetHeight;
      const selection = editor.state.selection;
      const line = editor.view.coordsAtPos(selection.head);
      const first = editor.view.coordsAtPos(selection.from);
      const last = editor.view.coordsAtPos(selection.to);
      const minY = top + 5, maxY = bottom - height - 8;
      // Preserve the whole short paragraph as context, including wrapped lines.
      const block=editor.view.domAtPos(selection.from).node;
      const rect=(block instanceof Element ? block : block.parentElement)?.closest("p,h1,h2,h3")?.getBoundingClientRect();
      const whole = rect && rect.height<Math.min(125,(bottom-top)*.24) && rect.bottom>=last.bottom;
      const above = (whole ? rect.top : first.top) - height - 10;
      const below = (whole ? rect.bottom : last.bottom) + 10;
      const preferAbove = above >= minY && above <= maxY;
      const canFloat = !pinned && (preferAbove || (below <= maxY && below >= minY));
      const edge = line.top - top > bottom - line.bottom;
      const useTop = pinned ? bounds.width >= 680 : canFloat ? !preferAbove : edge;
      const y = canFloat ? (preferAbove ? above : below) : useTop ? minY : maxY;
      const mid = pinned || first.bottom < last.top ? bounds.left + bounds.width/2 : (first.left + last.right)/2;
      const half = bubble.offsetWidth/2 + 6;
      const x = Math.min(bounds.right - half, Math.max(bounds.left + half,mid));
      bubble.style.setProperty("--dock-x", x + "px");
      bubble.style.setProperty("--dock-y", Math.max(minY, y) + "px");
      bubble.classList.toggle("edge-dock", !canFloat);
      bubble.classList.toggle("off-page", !pinned && !isLinking && (last.bottom < top || first.top > bottom));
      pane.style.setProperty("--tools-height", height + "px");
      pane.style.setProperty("--tools-start", top + "px");
      pane.style.setProperty("--tools-end", Math.max(0,innerHeight-bottom) + "px");
      pane.style.setProperty("--tools-left", bounds.left + "px");
      pane.style.setProperty("--tools-width", bounds.width + "px");
      bubble.classList.toggle("near-bottom", useTop);
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(position); };
    // Keep the pin still during scroll. Only reveal the insertion point
    // when the writer actually edits, selects, or opens a taller tool.
    let revealFrame = 0;
    const reveal = () => {
      if (!pinned) return;
      cancelAnimationFrame(revealFrame);
      revealFrame = requestAnimationFrame(() => {
        const tools = pane.querySelector<HTMLElement>(".docked");
        if (editor.isDestroyed || !tools || getComputedStyle(tools).visibility==="hidden") return;
        const box = tools.getBoundingClientRect();
        const line = editor.view.coordsAtPos(editor.state.selection.head);
        const {top,bottom} = visibleBounds(pane);
        if (line.bottom < top || line.top > bottom) return;
        if (tools.classList.contains("near-bottom")) {
          pane.scrollTop += Math.min(0, line.top - box.bottom - 12);
        } else {
          pane.scrollTop += Math.max(0, line.bottom - box.top + 12);
        }
      });
    };
    const size = new ResizeObserver(() => { position(); reveal(); });
    editor.on("selectionUpdate", reveal);
    size.observe(pane);
    const bubble = pane.querySelector(".bubble");
    if (bubble) size.observe(bubble);
    position();
    schedule();
    editor.on("selectionUpdate", schedule);
    editor.on("transaction", schedule);
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    pane.addEventListener("scroll", schedule);
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      cancelAnimationFrame(revealFrame);
      editor.off("selectionUpdate", reveal);
      editor.off("selectionUpdate", schedule);
      editor.off("transaction", schedule);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      pane.removeEventListener("scroll", schedule);
    };
  }, [editor, pinned, isLinking, active.empty, active.link, format]);

  // The toolbar can still be appearing when Ctrl+K opens the link box, so keep
  // trying to focus the box until it is on screen.
  const linkInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!isLinking) return;
    let tries = 0;
    const timer = setInterval(() => {
      linkInput.current?.focus();
      if (document.activeElement === linkInput.current || ++tries > 20) clearInterval(timer);
    }, 25);
    return () => clearInterval(timer);
  }, [isLinking]);

  useEffect(() => {
    const open = () => {
      if (!pinned) editor.commands.setMeta("selectionMenu", "show");
      flushSync(() => setLinking(editor.getAttributes("link").href ?? ""));
      linkInput.current?.focus();
    };
    window.addEventListener(LINK_EVENT, open);
    return () => window.removeEventListener(LINK_EVENT, open);
  }, [editor]);

  useEffect(() => {
    if ((active.empty && !pinned) || isLinking) setFormat(null);
    if (pinned) return;
    const frame = requestAnimationFrame(() => {
      if (editor.isDestroyed) return;
      const {selection} = editor.state;
      // During a development remount, the previous plugin's deferred cleanup
      // can detach the new toolbar while it still considers itself visible.
      if (editor.view.hasFocus() && !editor.isActive("codeBlock") &&
          (selection instanceof TextSelection || selection instanceof AllSelection) &&
          (!selection.empty || editor.isActive("link")) && !editor.view.dom.parentElement?.querySelector(".bubble")) {
        editor.commands.setMeta("selectionMenu","hide");
        editor.commands.setMeta("selectionMenu","show");
      }
      editor.commands.setMeta("selectionMenu","updatePosition");
    });
    return () => cancelAnimationFrame(frame);
  }, [active.empty, isLinking, format, editor]);

  useEffect(() => {
    if (!format) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape" || (pinned && e.key.length === 1)) setFormat(null);
    };
    const away = (e: Event) => {
      if (pinned && e.target instanceof Element && !e.target.closest(".format-dock")) setFormat(null);
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", away);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", away);
    };
  }, [format, pinned]);

  const saveLink = () => {
    const href = (linking ?? "").trim();
    const chain = editor.chain().focus().extendMarkRange("link");
    if (!href) chain.unsetLink().run();
    else chain.setLink({ href: /^[a-z]+:|^[/#]/i.test(href) ? href : `https://${href}` }).run();
    // Continue after the link: typing next must not replace it or extend it.
    const { to } = editor.state.selection;
    editor
      .chain()
      .setTextSelection(to)
      .command(({ tr }) => (tr.removeStoredMark(editor.schema.marks.link), true))
      .run();
    setLinking(null);
    editor.view.focus();
  };

  const keepSelection = (e: React.MouseEvent) => {
    if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) e.preventDefault();
  };
  const controls = (
    <>
      {linking !== null ? (
        <input
          autoFocus
          ref={linkInput}
          className="bubble-input"
          placeholder="Paste a link…"
          value={linking}
          onChange={(e) => setLinking(e.target.value)}
          onBlur={() => setLinking(null)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              saveLink();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setLinking(null);
              editor.commands.focus();
            }
          }}
        />
      ) : !pinned && active.empty && active.link ? (
        <>
          <a className="bubble-url" href={safeUrl(active.link)} target="_blank" rel="noopener noreferrer">
            {active.link.replace(/^https?:\/\//, "")}
          </a>
          <button type="button" onClick={() => setLinking(active.link ?? "")}>Edit</button>
          <button type="button" onClick={() => editor.chain().focus().extendMarkRange("link").unsetLink().run()}>Remove</button>
        </>
      ) : (
        <FormatTools ask={ask} editor={editor} pinned={pinned} panel={format} toggle={next => setFormat(format === next ? null : next)}
          link={() => setLinking(active.link ?? "")} />
      )}
    </>
  );
  if (pinned) return <div className="format-dock"><div className="bubble docked" onMouseDown={keepSelection}>{controls}</div></div>;
  return (
    <BubbleMenu
      editor={editor}
      pluginKey="selectionMenu"
      updateDelay={0}
      options={{
        offset: 8,
        flip: { padding: { top: 64, bottom: 8 } },
        shift: { padding: 8 },
        scrollTarget: document.querySelector<HTMLElement>(".write-pane") ?? undefined,
        onHide: () => setFormat(null),
      }}
      className="bubble"
      shouldShow={({ editor, state }) => {
        if (!editor.isEditable || editor.isActive("codeBlock") || !(state.selection instanceof TextSelection || state.selection instanceof AllSelection)) return false;
        return !state.selection.empty || editor.isActive("link");
      }}
      onMouseDown={keepSelection}
    >
      {controls}
    </BubbleMenu>
  );
}
