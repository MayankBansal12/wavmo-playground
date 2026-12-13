import { Extension } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Plugin, PluginKey, TextSelection, NodeSelection, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

// Reuse the automatic final paragraph. Never insert prose into an existing
// heading or overwrite the beginning of the paragraph after a block.
function paragraphAfter(view: EditorView, tr: Transaction, after: number) {
  const next = tr.doc.nodeAt(after);
  if (next?.type.name !== "paragraph" || next.content.size) {
    tr.insert(after, view.state.schema.nodes.paragraph.create());
  }
  tr.setSelection(TextSelection.create(tr.doc, after + 1));
  view.dispatch(closeHistory(tr).scrollIntoView());
  view.focus();
  return true;
}

export function leaveCode(view: EditorView, pos: number, trim = 0) {
  const node = view.state.doc.nodeAt(pos);
  if (node?.type.name !== "codeBlock") return false;
  const tr = view.state.tr;
  if (!node.content.size || trim === node.content.size) {
    const next = tr.doc.nodeAt(pos + node.nodeSize);
    if (next?.type.name === "paragraph" && !next.content.size) {
      tr.delete(pos, pos + node.nodeSize);
      view.dispatch(
        closeHistory(tr)
          .setSelection(TextSelection.create(tr.doc, pos + 1))
          .scrollIntoView(),
      );
      view.focus();
      return true;
    }
    if (trim) tr.delete(pos + 1, pos + 1 + trim);
    tr.setBlockType(pos, pos + 1, view.state.schema.nodes.paragraph);
    view.dispatch(
      closeHistory(tr)
        .setSelection(TextSelection.create(tr.doc, pos + 1))
        .scrollIntoView(),
    );
    view.focus();
    return true;
  }
  const end = pos + node.nodeSize - 1;
  if (trim) tr.delete(end - trim, end);
  return paragraphAfter(view, tr, end + 1 - trim);
}

// Keep the caret in place until a second deliberate press joins different
// block types. Typing or navigation cancels the hint.
const joinHint = new PluginKey<string | null>("joinHint");

export const BlockBoundaries = Extension.create({
  name: "blockBoundaries",
  priority: 1100,
  addProseMirrorPlugins() {
    const editor = this.editor;
    function handle(view: EditorView, key: string, soft = false, explicit = false) {
      const { selection, tr, doc } = view.state;
      if (view.composing || !(selection instanceof TextSelection)) return false;
      const { $from: at, $to, empty } = selection;
      const block = at.parent;
      const enter = key === "Enter";
      const back = key === "Backspace";
      if (!enter && !back && key !== "Escape" && key !== "Delete") return false;
      if (empty && at.depth === 1 && block.isTextblock) {
        const edge =
          back && at.parentOffset === 0
            ? at.before()
            : key === "Delete" && at.parentOffset === block.content.size
              ? at.after()
              : null;
        if (edge !== null) {
          const neighbor = back ? doc.resolve(edge).nodeBefore : doc.resolve(edge).nodeAfter;
          if (
            !back &&
            block.type.name === "paragraph" &&
            (neighbor?.type.name === "blockquote" || neighbor?.type.name === "codeBlock")
          ) {
            // Delete from the prose above a block must not silently strip
            // the next quote or turn a whole listing into ordinary text.
            if (!block.content.size) {
              tr.delete(at.before(), edge);
              view.dispatch(
                closeHistory(tr)
                  .setSelection(TextSelection.near(tr.doc.resolve(at.before())))
                  .scrollIntoView(),
              );
              return true;
            }
            if (!joinHint.getState(view.state)) {
              const label = neighbor.type.name === "codeBlock" ? "first code line" : "quote";
              view.dispatch(tr.setMeta(joinHint, "Delete again to join " + label + " as prose"));
              return true;
            }
            if (neighbor.type.name === "codeBlock") {
              // One press joins one line. The remaining listing retains
              // its language, exact indentation and Wrap setting.
              const text = neighbor.textContent;
              const end = text.indexOf("\n");
              if (end < 0) tr.delete(edge, edge + neighbor.nodeSize);
              else tr.delete(edge + 1, edge + 2 + end);
              const firstLine = end < 0 ? text : text.slice(0, end);
              // Preserve a single separator if the listing was indented.
              const joined = firstLine.replace(
                /^[ \t]+/,
                /\s$/.test(block.textContent) || !firstLine.trim() ? "" : " ",
              );
              if (joined) tr.insertText(joined, at.pos);
            } else {
              const first = neighbor.firstChild;
              if (!first?.isTextblock) return false;
              if (neighbor.childCount === 1) tr.delete(edge, edge + neighbor.nodeSize);
              else tr.delete(edge + 1, edge + 1 + first.nodeSize);
              tr.insert(at.pos, first.content);
            }
            view.dispatch(closeHistory(tr).setSelection(TextSelection.create(tr.doc, at.pos)).scrollIntoView());
            return true;
          }
          if (neighbor?.type.name === "image") {
            const pos = back ? edge - neighbor.nodeSize : edge;
            view.dispatch(tr.setSelection(NodeSelection.create(doc, pos)).scrollIntoView());
            return true;
          }
        }
      }
      if (key === "Delete") {
        if (!empty || at.parentOffset !== block.content.size) return false;
        const lastQuoteLine =
          at.depth === 2 && at.node(1).type.name === "blockquote" && at.index(1) === at.node(1).childCount - 1;
        if (!lastQuoteLine && !(at.depth === 1 && block.type.name === "codeBlock")) return false;
        return joinProse(view, at.after(1), "Delete");
      }
      if (block.type.name === "codeBlock" && at.sameParent($to)) {
        const pos = at.before();
        if (back) {
          if (!empty || at.parentOffset !== 0) return false;
          if (!block.content.size) return leaveCode(view, pos);
          // Strip the code style before Backspace can join it to prose.
          return editor.commands.setParagraph();
        }
        if (explicit || key === "Escape") return leaveCode(view, pos);
        const text = block.textContent;
        if (!soft && empty && at.parentOffset === text.length) {
          const fence = text.match(/(?:^|\n)[ \t]*\x60{3}[ \t]*$/);
          if (fence) return leaveCode(view, pos, fence[0].length);
          const trailing = text.match(/\n[ \t]*\n[ \t]*$/);
          if (trailing) return leaveCode(view, pos, trailing[0].length);
        }
        // Shift+Enter always makes a literal newline, even at the end.
        const before = text.slice(0, at.parentOffset);
        const line = before.slice(before.lastIndexOf("\n") + 1);
        const indent = line.match(/^[ \t]*/)?.[0] ?? "";
        view.dispatch(tr.insertText("\n" + indent).scrollIntoView());
        return true;
      }
      if (!empty || block.type.name !== "paragraph") return false;
      const container = at.node(-1);
      if (container.type.name === "blockquote") {
        const index = at.index(-1);
        const last = index === container.childCount - 1;
        const blank = !block.content.size;
        if ((back || (enter && !soft)) && blank && !index && last && at.depth === 2) {
          const next = doc.nodeAt(at.after(1));
          if (next?.type.name === "paragraph" && !next.content.size) {
            tr.delete(at.before(1), at.after(1));
            view.dispatch(
              closeHistory(tr)
                .setSelection(TextSelection.create(tr.doc, at.before(1) + 1))
                .scrollIntoView(),
            );
            return true;
          }
        }
        if (back && at.parentOffset === 0) {
          if (index === 0) return editor.commands.lift("blockquote");
          // Join paragraphs inside the quote without lifting the second.
          const prev = container.child(index - 1);
          if (prev.type.name !== "paragraph") return false;
          const boundary = at.before();
          tr.join(boundary);
          view.dispatch(
            closeHistory(tr)
              .setSelection(TextSelection.create(tr.doc, boundary - 1))
              .scrollIntoView(),
          );
          return true;
        }
        if (!enter || soft || (!blank && !explicit)) return false;
        if (!last && !explicit) return editor.commands.lift("blockquote");
        if (blank && !index && last) return editor.commands.lift("blockquote");
        const end = at.after(at.depth - 1);
        if (blank && last) tr.delete(at.before(), at.after());
        return paragraphAfter(view, tr, tr.mapping.map(end));
      }
      if (back && !at.parentOffset && at.depth === 1) {
        return joinProse(view, at.before(), "Backspace");
      }
      return false;
    }
    function joinProse(view: EditorView, boundary: number, key: "Backspace" | "Delete") {
      const { doc, tr } = view.state;
      const block = doc.nodeAt(boundary);
      if (block?.type.name !== "paragraph") return false;
      const after = boundary + block.nodeSize;
      const previous = doc.resolve(boundary).nodeBefore;
      if (!previous || !["blockquote", "codeBlock"].includes(previous.type.name)) return false;
      const target = TextSelection.findFrom(doc.resolve(boundary), -1, true);
      if (!target) return false;
      if (!block.content.size) {
        // Remove a stray blank line. The final automatic paragraph is
        // always present, so just return to the block in that case.
        if (after < doc.content.size) tr.delete(boundary, after);
        else tr.setSelection(target);
        view.dispatch(closeHistory(tr).scrollIntoView());
        return true;
      }
      const code = previous.type.name === "codeBlock";
      if (!code && target.$from.parent.type.name !== "paragraph") return false;
      // Never coerce a formula, inline object or link into source code.
      if (code && block.children.some((child) => !child.isText || child.marks.length)) {
        view.dispatch(tr.setMeta(joinHint, "Keep rich text outside code"));
        return true;
      }
      if (!joinHint.getState(view.state)) {
        view.dispatch(tr.setMeta(joinHint, key + " again to join " + (code ? "code" : "quote")));
        return true;
      }
      tr.delete(boundary, after).insert(target.from, block.content);
      view.dispatch(closeHistory(tr).setSelection(TextSelection.create(tr.doc, target.from)).scrollIntoView());
      return true;
    }
    return [
      new Plugin<string | null>({
        key: joinHint,
        state: {
          init: () => null,
          apply(tr, current) {
            if (tr.docChanged || tr.selectionSet || tr.getMeta("blur")) return null;
            return tr.getMeta(joinHint) === undefined ? current : tr.getMeta(joinHint);
          },
        },
        appendTransaction(transactions, previous, state) {
          if (!transactions.some((tr) => tr.docChanged) || previous.doc.childCount !== state.doc.childCount) return;
          const at = state.selection.$from;
          if (at.depth !== 2 || at.node(1).type.name !== "blockquote") return;
          const index = at.index(0);
          if (previous.doc.maybeChild(index)?.type.name === "blockquote") return;
          const tr = state.tr;
          if (state.doc.maybeChild(index + 1)?.type.name === "blockquote") tr.join(at.after(1));
          if (index && state.doc.child(index - 1).type.name === "blockquote") tr.join(at.before(1));
          return tr.docChanged ? tr : null;
        },
        props: {
          decorations(state) {
            const at = state.selection.$from;
            const decorations = [];
            if (at.parent.type.name === "codeBlock") {
              decorations.push(Decoration.node(at.before(), at.after(), { class: "editing-code" }));
            }
            const hint = joinHint.getState(state);
            if (hint) {
              const pos = at.node(1).type.name === "paragraph" ? at.before(1) : at.after(1);
              const paragraph = state.doc.nodeAt(pos);
              if (paragraph?.type.name === "paragraph")
                decorations.push(
                  Decoration.node(pos, pos + paragraph.nodeSize, {
                    class: pos === at.before(1) && at.parentOffset > 0 ? "join-hint below" : "join-hint",
                    "data-join": hint,
                  }),
                );
            }
            return decorations.length ? DecorationSet.create(state.doc, decorations) : null;
          },
          handleKeyDown(view, event) {
            if (joinHint.getState(view.state)) {
              if (!["Backspace", "Delete"].includes(event.key))
                view.dispatch(view.state.tr.setMeta(joinHint, null));
              else if (event.repeat) return true;
            }
            if (
              event.repeat &&
              view.state.selection instanceof NodeSelection &&
              view.state.selection.node.type.name === "image" &&
              ["Delete", "Backspace"].includes(event.key)
            )
              return true;
            if (
              event.isComposing ||
              event.altKey ||
              (event.key === "Backspace" && (event.metaKey || event.ctrlKey))
            )
              return false;
            return handle(view, event.key, event.shiftKey, event.metaKey || event.ctrlKey);
          },
          handleDOMEvents: {
            pointerdown(view) {
              if (joinHint.getState(view.state)) view.dispatch(view.state.tr.setMeta(joinHint, null));
              return false;
            },
            beforeinput(view, event) {
              if (event.isComposing) return false;
              // Dictation and text expansion can send a whole multiline
              // insertion. Do not let Chrome create nested divs in <code>.
              const { $from, $to } = view.state.selection;
              if (
                event.inputType === "insertText" &&
                event.data &&
                /[\r\n]/.test(event.data) &&
                $from.parent.type.name === "codeBlock" &&
                $from.sameParent($to) &&
                event.cancelable
              ) {
                event.preventDefault();
                view.dispatch(view.state.tr.insertText(event.data.replace(/\r\n?/g, "\n")).scrollIntoView());
                return true;
              }
              const key =
                event.inputType === "deleteContentBackward"
                  ? "Backspace"
                  : event.inputType === "deleteContentForward"
                    ? "Delete"
                    : event.inputType === "insertParagraph" || event.inputType === "insertLineBreak"
                      ? "Enter"
                      : "";
              if (!key || !handle(view, key, event.inputType === "insertLineBreak")) return false;
              event.preventDefault();
              return true;
            },
          },
        },
      }),
    ];
  },
});

// Run after the slash menu, list nesting and code indentation keymaps.
// Tab should never scroll to an unrelated control in a different chapter.
export const WritingTab = Extension.create({
  name: "writingTab",
  priority: 1,
  addProseMirrorPlugins() {
    let escapeTab = false;
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            pointerdown() {
              escapeTab = false;
              return false;
            },
            blur() {
              escapeTab = false;
              return false;
            },
          },
          handleKeyDown(view, event) {
            const escaped = escapeTab;
            if (event.key !== "Shift") escapeTab = event.key === "Escape";
            if (
              event.key !== "Tab" ||
              escaped ||
              event.isComposing ||
              event.altKey ||
              event.ctrlKey ||
              event.metaKey ||
              event.target !== view.dom
            )
              return false;
            const { selection, doc, tr } = view.state;
            if (selection instanceof NodeSelection && selection.node.type.name === "image") {
              const node = view.nodeDOM(selection.from);
              if (node instanceof Element)
                node.querySelector<HTMLElement>(".photo-tools :is(select,button)")?.focus();
              return true;
            }
            if (!(selection instanceof TextSelection)) return false;
            const { $from: at } = selection;
            if (!["heading", "paragraph"].includes(at.parent.type.name)) return false;
            if (selection.empty && !event.shiftKey && at.depth === 1) {
              const prev = at.parentOffset === 0 ? doc.resolve(at.before()).nodeBefore : null;
              const next = at.parentOffset === at.parent.content.size ? doc.resolve(at.after()).nodeAfter : null;
              const pos =
                prev?.type.name === "image"
                  ? at.before() - prev.nodeSize
                  : next?.type.name === "image"
                    ? at.after()
                    : null;
              const figure = pos == null ? null : view.nodeDOM(pos);
              const image = figure instanceof Element && figure.querySelector<HTMLButtonElement>(".photo-window");
              if (image) {
                image.focus({ preventScroll: true });
                return true;
              }
            }
            if (selection.empty && !event.shiftKey) {
              tr.insertText("\t");
            } else {
              doc.nodesBetween(selection.from, selection.to, (node, pos) => {
                if (node.type.name !== "paragraph" && node.type.name !== "heading") return;
                const start = tr.mapping.map(pos + 1);
                if (event.shiftKey) {
                  if (selection.empty && at.nodeBefore?.text?.endsWith("\t")) tr.delete(at.pos - 1, at.pos);
                  else if (node.firstChild?.text?.startsWith("\t")) tr.delete(start, start + 1);
                } else tr.insertText("\t", start);
                return false;
              });
            }
            if (!tr.docChanged) return true;
            view.dispatch(closeHistory(tr).scrollIntoView());
            return true;
          },
        },
      }),
    ];
  },
});
