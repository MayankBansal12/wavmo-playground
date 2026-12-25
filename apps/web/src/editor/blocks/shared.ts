import type { Editor, Range } from "@tiptap/core";
import { closeHistory, isHistoryTransaction } from "@tiptap/pm/history";
import { GapCursor } from "@tiptap/pm/gapcursor";
import type { EditorView } from "@tiptap/pm/view";
import { Plugin, PluginKey, TextSelection, NodeSelection, type Transaction } from "@tiptap/pm/state";
import { useEffect, useState } from "react";

// ProseMirror needs a text selection to store formatting before typing.
// A provisional caption belongs to the caret until the writer adds content.
const caption = new PluginKey<number | null>("caption");

export const captionPlugin = new Plugin<number | null>({
  key: caption,
  state: {
    init: () => null,
    apply(tr, previous) {
      if (tr.getMeta("discardCaption")) return null;
      if (tr.getMeta(caption) != null) return tr.getMeta(caption);
      if (previous == null) return null;
      const pos = tr.mapping.map(previous, -1);
      const node = tr.doc.nodeAt(pos);
      return node?.isTextblock && !node.content.size && tr.doc.resolve(pos).nodeBefore?.type.name === "drawing"
        ? pos : null;
    },
  },
  appendTransaction(transactions, previous, state) {
    // History may resolve a gap bookmark at the start of the next heading.
    // If undo removed the caption in front of that block, restore the gap.
    const { $head } = state.selection;
    if (transactions.some(isHistoryTransaction) && $head.depth === 1 && $head.parentOffset === 0 &&
        previous.doc.childCount === state.doc.childCount + 1) {
      const index = $head.index(0);
      if (state.doc.maybeChild(index - 1)?.type.name === "drawing" &&
          previous.doc.child(index).isTextblock && previous.doc.child(index + 1).eq($head.parent)) {
        return state.tr.setSelection(new GapCursor(state.doc.resolve($head.before())));
      }
    }
    const pos = caption.getState(state);
    if (pos == null || state.selection.head === pos + 1) return null;
    return state.tr.delete(pos, pos + 2).setMeta("addToHistory", false).setMeta("discardCaption", true);
  },
});

export function startCaption(view: EditorView, formatting = false) {
  const pending = caption.getState(view.state);
  if (pending != null && !formatting) {
    // The format-only paragraph was kept out of history. Reinsert it as the
    // first part of typing so undo restores the gap, and redo keeps the marks.
    const { tr, storedMarks, doc } = view.state;
    const empty = doc.nodeAt(pending)!;
    tr.delete(pending, pending + empty.nodeSize);
    tr.setSelection(new GapCursor(tr.doc.resolve(pending)));
    view.dispatch(tr.setMeta("addToHistory", false).setMeta("discardCaption", true).setMeta("preventUpdate", true));
    const insert = closeHistory(view.state.tr).insert(pending, empty);
    insert.setSelection(TextSelection.create(insert.doc, pending + 1));
    view.dispatch(insert.setStoredMarks(storedMarks));
    return;
  }
  const { selection, schema } = view.state;
  if (!(selection instanceof GapCursor) || selection.$from.nodeBefore?.type.name !== "drawing") return;
  const pos = selection.from;
  const tr = view.state.tr.insert(pos, schema.nodes.paragraph.create());
  if (formatting) tr.setMeta(caption, pos).setMeta("preventUpdate", true).setMeta("addToHistory", false);
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)));
}

// Put the cursor right after a block or inline node so writing can continue.
export function exitAfter(editor: Editor, pos: number) {
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return editor.view.focus();
  const after = pos + node.nodeSize;
  const chain=editor.chain();
  if (!node.isInline && !editor.state.doc.nodeAt(after)?.isTextblock) {
    chain.insertContentAt(after, { type: "paragraph" });
  }
  // The source field is about to unmount. Tiptap’s focus command waits
  // for an animation frame and can drop the first characters after Enter.
  chain.setTextSelection(node.isInline ? after : after + 1).scrollIntoView().run();
  editor.view.focus();
}

// A newly inserted canvas should open only for the writer who inserted it.
// Object identity stays local, even when the transaction is broadcast.
export const newDrawings = new WeakSet<import("@tiptap/pm/model").Node>();

// A new block starts its own undo step, so undoing it never takes the
// writing just before it along (typing within half a second shares one step).
export function insertBlock(editor: Editor, range: Range, content: Record<string, unknown> | Record<string, unknown>[]) {
  editor.chain().focus().deleteRange(range).run();
  editor
    .chain()
    .command(({ tr }) => (closeHistory(tr), true))
    .insertContent(content)
    .command(({ tr }) => {
      if (!Array.isArray(content) && content.type === "drawing") {
        tr.mapping.maps.at(-1)?.forEach((_a, _b, from, to) => {
          tr.doc.nodesBetween(from, to, node => {
            if (node.type.name === "drawing") newDrawings.add(node);
          });
        });
      }
      return true;
    })
    .run();
}

// Saves a block's attributes. A block's first save is kept out of the undo
// history, so one Ctrl+Z removes the whole new block instead of leaving an
// empty one behind. Later edits are undone one at a time.
export function setBlockAttrs(editor: Editor, pos: number, attrs: Record<string, unknown>, firstSave: boolean) {
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return;
  const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
  editor.view.dispatch(firstSave ? tr.setMeta("addToHistory", false) : tr);
}

// Enter on a selected block opens its editor.
const EDIT_EVENT = "inkwrite:edit";

export function editSelectedNode(editor: Editor, typeName: string) {
  const { selection } = editor.state;
  if (!(selection instanceof NodeSelection) || selection.node.type.name !== typeName) return false;
  window.dispatchEvent(new CustomEvent(EDIT_EVENT, { detail: selection.from }));
  return true;
}

export function useEditRequest(getPos: () => number | undefined, open: () => void) {
  useEffect(() => {
    const onEdit = (e: Event) => {
      if ((e as CustomEvent<number>).detail === getPos()) open();
    };
    window.addEventListener(EDIT_EVENT, onEdit);
    return () => window.removeEventListener(EDIT_EVENT, onEdit);
  }, [getPos, open]);
}

export function useDebounced<T>(value: T, ms = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

// Attribute changes don't shift positions. Build one undispatched transaction
// per checkpoint so every active block contributes to the same snapshot.
export function checkpointAttrs(event: Event, editor: Editor, pos: number, attrs: Record<string, unknown>) {
  const detail = (event as CustomEvent<{ tr?: Transaction }>).detail;
  const tr = detail.tr ??= editor.state.tr;
  tr.setNodeMarkup(pos, undefined, { ...tr.doc.nodeAt(pos)?.attrs, ...attrs });
}

// Capture an unblurred source edit on reload without adding undo steps
// for each keystroke or changing the editor's selection.
export function useSourceBackup(editor:Editor, getPos:()=>number|undefined, key:"html"|"latex", value:string|null) {
  useEffect(()=>{
    if(value===null) return;
    const save = (event:Event) => {
      const pos=getPos();
      if (editor.isDestroyed || pos==null) return;
      const node=editor.state.doc.nodeAt(pos);
      if(!node || node.attrs[key]===value.trim()) return;
      checkpointAttrs(event, editor, pos, { [key]: value.trim() });
    };
    window.addEventListener("inkwrite:checkpoint",save);
    return ()=>window.removeEventListener("inkwrite:checkpoint",save);
  },[editor,getPos,key,value]);
}
