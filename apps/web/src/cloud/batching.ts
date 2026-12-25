import type { AnyExtension } from "@tiptap/core";

// Coalesce keystrokes before the sync extension reads sendableSteps. Server
// subscriptions, rebases and the extension's teardown flush remain immediate.
export function batchUpdates(extension: AnyExtension) {
  const timers = new WeakMap<object, ReturnType<typeof setTimeout>>();
  return extension.extend({
    onUpdate(event) {
      const editor = event.editor;
      if (timers.has(editor)) return;
      const sync = this.parent;
      timers.set(
        editor,
        setTimeout(() => {
          timers.delete(editor);
          if (!editor.isDestroyed) sync?.call(this, event);
        }, 320),
      );
    },
    onDestroy() {
      clearTimeout(timers.get(this.editor));
      timers.delete(this.editor);
      this.parent?.();
    },
  });
}
