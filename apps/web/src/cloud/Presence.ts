import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import type { FunctionReturnType } from "convex/server";
import { cursorInk } from "./Avatar";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";

type Peers = FunctionReturnType<typeof api.presence.peers>;
const cursors = new PluginKey<DecorationSet>("inkwritePresence");
export function presence(readOnly: boolean) {
  return Extension.create({
    name: "inkwritePresence",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: cursors,
          // Node views can dispatch transactions even with contenteditable off.
          filterTransaction: (tr) => !readOnly || !tr.docChanged || tr.getMeta("rebased") !== undefined,
          state: {
            init: () => DecorationSet.empty,
            apply(tr, old) {
              const peers: Peers | undefined = tr.getMeta(cursors);
              if (!peers) return old.map(tr.mapping, tr.doc);
              const items: Decoration[] = [];
              for (const { key, anchor, head, name, avatar } of peers) {
                if (![anchor, head].every((p) => Number.isInteger(p) && p >= 0 && p <= tr.doc.content.size))
                  continue;
                if (head !== anchor)
                  items.push(
                    Decoration.inline(Math.min(head, anchor), Math.max(head, anchor), {
                      style: "background-color:" + cursorInk(avatar ?? 0) + "30",
                    }),
                  );
                items.push(
                  Decoration.widget(
                    head,
                    () => {
                      const caret = document.createElement("span");
                      caret.className = "cloud-caret";
                      caret.style.color = cursorInk(avatar ?? 0);
                      const tag = document.createElement("span");
                      tag.textContent = name;
                      tag.style.background = cursorInk(avatar ?? 0);
                      caret.append(tag);
                      return caret;
                    },
                    { key: key + name + avatar, side: -1 },
                  ),
                );
              }
              return DecorationSet.create(tr.doc, items);
            },
          },
          props: { decorations: (state) => cursors.getState(state) },
        }),
      ];
    },
  });
}

export function usePeers(id: Id<"documents">, editor: Editor | null) {
  const update = useMutation(api.presence.update);
  const peers = useQuery(api.presence.peers, editor ? { id } : "skip");
  const [online, setOnline] = useState<Peers>([]);
  useEffect(() => {
    if (!editor) return;
    let timer: number | undefined;
    const send = () => {
      timer = undefined;
      if (editor.isDestroyed || document.hidden || !navigator.onLine) return;
      const { anchor, head } = editor.state.selection;
      void update({ id, anchor, head }).catch(() => {
        /* Recheck on heartbeat. */
      });
    };
    const queue = () => {
      timer ??= window.setTimeout(send, 400);
    };
    queue();
    const heartbeat = window.setInterval(queue, 12000);
    editor.on("selectionUpdate", queue);
    document.addEventListener("visibilitychange", queue);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(heartbeat);
      editor.off("selectionUpdate", queue);
      document.removeEventListener("visibilitychange", queue);
    };
  }, [id, editor, update]);
  useEffect(() => {
    if (!editor || !peers) return;
    const refresh = () => {
      if (editor.isDestroyed) return;
      const visible = peers.filter((p) => Date.now() - p.time < 35000);
      setOnline(visible);
      editor.view.dispatch(editor.state.tr.setMeta(cursors, visible).setMeta("addToHistory", false));
    };
    refresh();
    const timer = setInterval(refresh, 12000);
    return () => clearInterval(timer);
  }, [peers, editor]);
  return editor && peers ? online : [];
}
