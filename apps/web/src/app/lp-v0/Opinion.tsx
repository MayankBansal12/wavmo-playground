import { useEffect, useRef, useState } from "react";
import type { Editor as Instance } from "@tiptap/react";
import type { Transaction } from "@tiptap/pm/state";
import { Slice } from "@tiptap/pm/model";
import { closeHistory } from "@tiptap/pm/history";
import { Character } from "./Character";
import { question, answer } from "./recording";
import styles from "./opinion.module.css";

// Round 11. After "try it" the long paragraph is on the page and the panel
// offers the shorter one. "use this" swaps that paragraph for the answer, word
// for word, in one undo step; "keep mine" leaves the page alone. Either way a
// short line says what happened, with a way back to the choice.
//
// The paragraph is followed through every edit as a range of the document
// (mapped through each change), so the visitor's own edits hold until they
// choose, and a paragraph they deleted is never mistaken for another one.
// The choice, the range and what "use this" replaced survive a reload in
// sessionStorage, beside the page itself (Player.tsx).

type Choice = "used" | "kept" | null;
type Kept = { choice: Choice; from: number; to: number; before: unknown | null; added: boolean; gone?: boolean };
const key = "wavmo.v4d.opinion.choice";

function load(editor: Instance): Kept {
  try {
    const kept = JSON.parse(sessionStorage.getItem(key) || "null");
    if (kept && typeof kept.from === "number") return kept;
  } catch {}
  // The page's first paragraph, as "try it" put it there.
  const first = editor.state.doc.firstChild;
  return { choice: null, from: 1, to: 1 + (first?.content.size ?? 0), before: null, added: false };
}

export function Opinion({ editor }: { editor?: Instance }) {
  const [choice, setChoice] = useState<Choice>(null);
  const [intact, setIntact] = useState(true);
  const state = useRef<Kept | null>(null);
  const after = useRef<HTMLButtonElement>(null);
  const before = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<"after" | "before" | null>(null);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const kept = state.current = load(editor);
    const text = () => {
      const { from, to } = state.current!, size = editor.state.doc.content.size;
      return to > from && to <= size ? editor.state.doc.textBetween(from, to, "\n") : "";
    };
    const store = () => { try { sessionStorage.setItem(key, JSON.stringify(state.current)); } catch {} };
    const sync = () => { setChoice(state.current!.choice); setIntact(text() === answer); };
    function follow({ transaction }: { transaction: Transaction }) {
      if (!transaction.docChanged) return;
      const s = state.current!, { mapping } = transaction;
      // The paragraph itself deleted (its start went with it, as when all is
      // selected and typed over): from then on only where it was is kept, so
      // nothing written there later is taken for it.
      if (!s.gone && s.choice !== "used" && mapping.mapResult(s.from, -1).deletedBefore) s.gone = true;
      if (s.gone) s.to = s.from = mapping.map(s.from, -1);
      else {
        s.from = mapping.map(s.from, -1);
        s.to = Math.max(s.from, mapping.map(s.to, 1));
      }
      // Undo or redo in the editor itself moves the decision with it.
      if (transaction.getMeta("history$")) {
        if (s.choice === "used" && text() !== answer) s.choice = null;
        else if (s.choice !== "used" && text() === answer) s.choice = "used";
      }
      store();
      sync();
    }
    editor.on("transaction", follow);
    setChoice(kept.choice);
    setIntact(text() === answer);
    return () => { editor.off("transaction", follow); };
  }, [editor]);

  useEffect(() => {
    if (focusNext.current === "after") after.current?.focus();
    if (focusNext.current === "before") before.current?.focus();
    focusNext.current = null;
  }, [choice]);

  function decide(next: "used" | "kept") {
    const s = state.current;
    if (!editor || editor.isDestroyed || !s) return;
    if (next === "used") {
      const { doc, schema } = editor.state;
      const tr = closeHistory(editor.state.tr);
      const from = Math.min(s.from, doc.content.size), to = Math.min(s.to, doc.content.size);
      const $from = doc.resolve(from);
      if (!s.gone && to > from && doc.textBetween(from, to).length) {
        // The paragraph, with any edits of theirs: replaced, and kept for "undo".
        s.before = doc.slice(from, to).toJSON();
        s.added = false;
        tr.insertText(answer, from, to);
        s.to = s.from + answer.length;
      } else if ($from.parent.isTextblock && !$from.parent.content.size) {
        // An empty line where it was (emptied, or all of it deleted): the
        // answer goes there, over nothing.
        s.before = null;
        s.added = false;
        tr.insertText(answer, $from.pos);
        s.from = $from.pos;
        s.to = $from.pos + answer.length;
      } else {
        // They deleted it: add the answer as its own paragraph where it was,
        // before whatever is there now, never over it.
        const at = $from.depth ? $from.before(1) : from;
        tr.insert(at, schema.nodes.paragraph.create(null, schema.text(answer)));
        s.before = null;
        s.added = true;
        s.from = at + 1;
        s.to = at + 1 + answer.length;
      }
      s.gone = false;
      s.choice = "used";
      // The step is dispatched first so it maps nothing it just placed.
      const placed = { from: s.from, to: s.to };
      editor.view.dispatch(closeHistory(tr));
      s.from = placed.from;
      s.to = placed.to;
    } else s.choice = "kept";
    try { sessionStorage.setItem(key, JSON.stringify(s)); } catch {}
    focusNext.current = "after";
    setChoice(s.choice);
    setIntact(s.choice === "used");
  }

  function back() {
    const s = state.current;
    if (!editor || editor.isDestroyed || !s) return;
    if (s.choice === "used") {
      const { schema } = editor.state;
      const tr = closeHistory(editor.state.tr);
      if (s.added) {
        tr.delete(s.from - 1, s.to + 1);
        s.to = s.from = Math.max(1, s.from - 1);
        s.gone = true;
      } else if (s.before) {
        const slice = Slice.fromJSON(schema, s.before);
        tr.replace(s.from, s.to, slice);
        s.to = s.from + slice.size;
      } else {
        tr.delete(s.from, s.to);
        s.to = s.from;
      }
      const placed = { from: s.from, to: s.to };
      s.choice = null;
      editor.view.dispatch(closeHistory(tr));
      s.from = placed.from;
      s.to = placed.to;
    } else s.choice = null;
    try { sessionStorage.setItem(key, JSON.stringify(s)); } catch {}
    focusNext.current = "before";
    setChoice(null);
  }

  return <aside className={styles.panel} aria-label="Assistant">
    <div><Character />you</div>
    <p>{question}</p>
    <div><Character orb />wavmo</div>
    <p>{answer}</p>
    {editor && <div className={styles.decide} role="status">
      {choice === null ? <>
        <button ref={before} className={styles.use} onClick={() => decide("used")}>use this</button>
        <button className={styles.keep} onClick={() => decide("kept")}>keep mine</button>
      </> : <>
        <span>{choice === "used" ? "Used wavmo's version." : "Kept yours."}</span>
        {(choice === "kept" || intact) && <button ref={after} className={styles.undo} onClick={back}>undo</button>}
      </>}
    </div>}
  </aside>;
}
