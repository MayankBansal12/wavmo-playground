import { useEffect, useRef, useState, type RefObject } from "react";
import type { Editor as Instance, JSONContent } from "@tiptap/react";
import { Editor } from "@/editor/Editor";
import { Arrow } from "./Wordmark";
import { navigating } from "./navigation";
import { docFromText, draftKey, positionAt, slashFirst } from "./draft";
import { starters, type Starter } from "./starters";
import styles from "./turn.module.css";

const noop = () => {};
type Saved = { doc?: JSONContent; text?: string; head?: number; scroll?: number; starter?: Starter };
const blank: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };
function saved(): Saved | null {
  try { return JSON.parse(localStorage.getItem(draftKey) || "null"); } catch { return null; }
}
function textOf(editor: Instance) {
  return editor.getText({ blockSeparator: "\n" });
}
// What the editor opens with: the saved document if the plain field still
// holds its text, otherwise the field's text as paragraphs.
function initialDraft(text: string) {
  const last = saved();
  if (last?.doc?.type === "doc" && last.text === text) {
    return { doc: last.doc, text, head: last.head ?? 1, scroll: last.scroll ?? 0 };
  }
  return { doc: docFromText(text) as JSONContent, text, head: positionAt(text, text.length), scroll: 0 };
}

// Round 10. The editor mounts unseen beside the plain field (Ending.tsx) while
// the field stays live, focused and typed into. Once the editor exists it takes
// over in one go, inside one frame: the field's latest text and caret, then the
// swap, then focus and any keys the page held (pen.ts). From then on it saves
// the draft itself, on every change.
export function Draft({ field, instance, shown, takeOver }: {
  field: RefObject<HTMLTextAreaElement | null>;
  instance: RefObject<Instance | null>;
  shown: boolean;
  takeOver: () => void;
}) {
  const [draft] = useState(() => initialDraft(field.current?.value ?? window.__pen?.text ?? ""));
  const done = useRef(false);
  // The way to start on the page, and that start as the editor holds it, so
  // any edit (theirs) can be told apart from it (round 11).
  const starter = useRef<Starter | undefined>(undefined);
  const untouched = useRef("");

  useEffect(() => {
    let frame = 0;
    function arrive() {
      const editor = instance.current, pen = window.__pen;
      // Not while a word is being composed in the field.
      if (done.current) return;
      if (!editor || editor.isDestroyed || pen?.composing) {
        frame = requestAnimationFrame(arrive);
        return;
      }
      const plain = field.current;
      const text = plain?.value ?? pen?.text ?? draft.text;
      const focused = !!plain && document.activeElement === plain;
      if (text !== draft.text) editor.commands.setContent(docFromText(text), { emitUpdate: false });
      if (plain) {
        const from = positionAt(text, plain.selectionStart), to = positionAt(text, plain.selectionEnd);
        editor.commands.setTextSelection({ from, to });
      }
      done.current = true;
      // A way to start chosen before the editor was in charge (pen.ts); the
      // field then holds nothing of theirs.
      const chosen = pen?.starter as Starter | undefined;
      if (chosen && starters[chosen]) begin(editor, chosen);
      const keys = pen ? pen.take() : [];
      // Focus moves to the editor if it was in the field, if keys were held,
      // or if the draft was asked for and focus is on nothing editable.
      const where = document.activeElement as HTMLElement | null;
      const elsewhere = !!where && (where.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(where.tagName)) && where !== plain;
      const wanted = focused || keys.length > 0 || (!!pen?.armed && !elsewhere);
      takeOver();
      if (wanted) editor.view.focus();
      // "\b" is a held Backspace (pen.ts).
      for (const run of keys.join("").split(/(\n|\x08)/)) {
        if (run === "\n") editor.commands.splitBlock();
        else if (run === "\b") editor.commands.keyboardShortcut("Backspace");
        else if (run) editor.view.dispatch(editor.view.state.tr.insertText(run));
      }
      judge(editor);
      preserve(editor);
    }
    frame = requestAnimationFrame(arrive);
    return () => cancelAnimationFrame(frame);
  }, [draft, field, instance, takeOver]);

  useEffect(() => {
    if (!shown) return;
    const editor = () => instance.current;
    function focus() {
      const current = editor();
      if (current && !current.isDestroyed) current.view.focus();
    }
    function typeDuringScroll(event: InputEvent) {
      const current = editor();
      if (!navigating() || !current || current.isDestroyed || !event.cancelable ||
          event.isComposing || event.inputType !== "insertText" || !event.data) return;
      const { view } = current;
      if (event.target !== view.dom) return;
      // Native insertion would scroll the caret into view and cancel the
      // smooth jump. Use the same input rules without requesting a scroll.
      event.preventDefault();
      const { from, to } = view.state.selection;
      const text = event.data;
      const insert = () => view.state.tr.insertText(text, from, to);
      if (!view.someProp("handleTextInput", fn => fn(view, from, to, text, insert))) view.dispatch(insert());
    }
    // A way to start, chosen once the editor is in charge (pen.ts sends it).
    function choose(event: Event) {
      const current = editor(), name = (event as CustomEvent<Starter>).detail;
      if (!current || current.isDestroyed || !starters[name] || target.hasAttribute("data-written")) return;
      if (starter.current === name) {
        current.commands.setContent(blank, { emitUpdate: false });
        current.view.dispatch(current.state.tr);
        starter.current = undefined;
      } else begin(current, name);
      const pane = current.view.dom.closest(".write-pane");
      if (pane) pane.scrollTop = 0;
      judge(current);
      preserve(current);
    }
    const target = document.getElementById("your-turn")!;
    target.addEventListener("take-pen", focus);
    target.addEventListener("beforeinput", typeDuringScroll, true);
    target.addEventListener("starter", choose);
    return () => {
      target.removeEventListener("take-pen", focus);
      target.removeEventListener("beforeinput", typeDuringScroll, true);
      target.removeEventListener("starter", choose);
    };
  }, [shown, instance]);

  function begin(editor: Instance, name: Starter) {
    editor.commands.setContent(starters[name], { emitUpdate: false });
    // The placeholder decides on the state before setContent; one more
    // (empty) transaction lets it see the page is no longer empty.
    editor.view.dispatch(editor.state.tr);
    starter.current = name;
    untouched.current = JSON.stringify(editor.getJSON());
  }
  // The choices step back once the page holds anything the visitor wrote,
  // and return when it is empty again (CSS on the section's marks).
  function judge(editor: Instance) {
    const section = document.getElementById("your-turn");
    if (starter.current && JSON.stringify(editor.getJSON()) !== untouched.current) starter.current = undefined;
    const name = editor.isEmpty ? undefined : starter.current;
    if (!section) return;
    if (name) section.dataset.starter = name;
    else delete section.dataset.starter;
    section.toggleAttribute("data-written", !name && !editor.isEmpty);
    for (const b of Array.from(section.querySelectorAll("[data-start]"))) b.setAttribute("aria-pressed", String(b.getAttribute("data-start") === name));
  }

  function preserve(editor: Instance) {
    const scroll = editor.view.dom.closest(".write-pane")?.scrollTop ?? 0;
    try {
      localStorage.setItem(draftKey, JSON.stringify({ doc: editor.getJSON(), text: textOf(editor), head: editor.state.selection.head, scroll, starter: starter.current }));
    } catch {}
  }

  // Unseen, and out of the field's way, until it takes over.
  return <div className="app" aria-hidden={!shown || undefined}
    style={shown ? undefined : { position: "absolute", inset: 0, visibility: "hidden" }}>
    <Editor instance={instance as React.MutableRefObject<Instance | null>} initial={draft.doc} resumeAt={draft} active
      onChange={() => { const editor = instance.current; if (editor && done.current) { judge(editor); preserve(editor); } }} pinned={false} focus={false}
      outline={false} closeOutline={noop} search={false} closeSearch={noop} find={noop} showSample={noop} slashFirst={slashFirst}/>
  </div>;
}

// Round 11. The page opens in the app as it looked here: Lora on cream
// becomes the app's Serif on Sepia, at the size and nearest line spacing
// the draft was written in. Only when this browser has no appearance saved;
// an existing preference is never changed.
const appearanceKey = "wavmo.appearance";
const spacings: Record<string, number> = { Tight: 1.4, Normal: 1.7, Loose: 2 };
function keepTheLook(editor: Instance) {
  try {
    if (localStorage.getItem(appearanceKey) !== null) return;
    const style = getComputedStyle(editor.view.dom.querySelector("p") ?? editor.view.dom);
    const size = Math.round(parseFloat(style.fontSize)) || 18;
    const ratio = (parseFloat(style.lineHeight) || size * 1.6) / size;
    const spacing = Object.keys(spacings).reduce((a, b) => Math.abs(spacings[b] - ratio) < Math.abs(spacings[a] - ratio) ? b : a);
    localStorage.setItem(appearanceKey, JSON.stringify({ font: "Serif", size: Math.min(32, Math.max(14, size)), spacing, theme: "Sepia" }));
  } catch { /* Storage off: the app keeps its defaults. */ }
}

export function Open({ instance }: { instance: RefObject<Instance | null> }) {
  const [busy, setBusy] = useState(false);
  async function open() {
    const editor = instance.current;
    if (!editor || busy) return;
    setBusy(true);
    try {
      const doc = editor.getJSON();
      keepTheLook(editor);
      const { createFile } = await import("@/editor/store");
      const id = await createFile(doc);
      sessionStorage.setItem("wavmo.current", id);
      window.location.assign("/playground");
    } catch {
      setBusy(false);
      window.alert("Inkwrite couldn't save this document. Check that browser storage is enabled and try again.");
    }
  }
  return <button className={styles.open} disabled={busy} onClick={open}>open in inkwrite <Arrow /></button>;
}
