import { Extension, InputRule, type Editor } from "@tiptap/core";
import { safeUrl } from "./render";

// A key such as End can move the native selection before the browser sends
// selectionchange. Capture it before a toolbar or link input takes focus.
export function syncTextSelection(editor: Editor | null) {
  if (!editor?.view.hasFocus() || editor.view.composing) return;
  const range = window.getSelection();
  const { dom } = editor.view;
  if (!range?.anchorNode || !range.focusNode ||
      !dom.contains(range.anchorNode) || !dom.contains(range.focusNode)) return;
  const from = editor.view.posAtDOM(range.anchorNode, range.anchorOffset);
  const to = editor.view.posAtDOM(range.focusNode, range.focusOffset);
  if (editor.state.selection.anchor !== from || editor.state.selection.head !== to) {
    editor.commands.setTextSelection({ from, to });
  }
}

export const LINK_EVENT = "inkwrite:link";

// Ctrl/Cmd+K opens the link box for the selected text, and typing
// [text](url) turns into a link, as in Markdown.
export const LinkShortcuts = Extension.create({
  name: "linkShortcuts",
  addKeyboardShortcuts() {
    return {
      "Mod-k": ({ editor }) => {
        syncTextSelection(editor);
        if (editor.state.selection.empty && !editor.isActive("link")) return false;
        window.dispatchEvent(new CustomEvent(LINK_EVENT));
        return true;
      },
    };
  },
  addInputRules() {
    return [
      new InputRule({
        find: /(^|[^!])\[([^\]]+)\]\((\S+)\)$/,
        handler: ({ state, range, match }) => {
          const href = safeUrl(/^[a-z]+:|^[/#]/i.test(match[3]) ? match[3] : `https://${match[3]}`);
          const link = state.schema.marks.link;
          if (!href || !link) return null;
          const from = range.from + match[1].length;
          state.tr.replaceWith(from, range.to, state.schema.text(match[2], [link.create({ href })])).removeStoredMark(link);
        },
      }),
    ];
  },
});
