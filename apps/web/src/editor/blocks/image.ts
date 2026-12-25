import type { Editor } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import { NodeSelection, Plugin, TextSelection, type Transaction } from "@tiptap/pm/state";
import { Fragment, Slice } from "@tiptap/pm/model";
import { closeHistory } from "@tiptap/pm/history";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { Photo } from "./Photo";
import { readCrop } from "./imageGeometry";
import { exitAfter, insertBlock } from "./shared";

export const imageUpload=new WeakMap<Editor,(src:string)=>Promise<string>>();

const MAX_SIDE = 1600;
// Formats every browser shows; anything else is converted to PNG or JPEG.
export const WEB_IMAGE = /^image\/(png|jpeg|gif|webp|svg\+xml)$/;

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

// Images are stored inside the document, so large photos are shrunk first.
async function toDataUrl(file: File) {
  if (file.type === "image/svg+xml") {
    const source = new window.Image();
    source.src = await readAsDataUrl(file);
    await source.decode();
    return { src: source.src, ratio: source.naturalWidth / source.naturalHeight };
  }
  const bitmap = await createImageBitmap(file);
  const ratio = bitmap.width / bitmap.height;
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  if (WEB_IMAGE.test(file.type) && scale === 1 && file.size < 400_000) {
    bitmap.close();
    return { src: await readAsDataUrl(file), ratio };
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
  return { src: canvas.toDataURL(file.type === "image/jpeg" ? "image/jpeg" : "image/png", 0.85), ratio };
}

const notice = (message: string) => window.dispatchEvent(new CustomEvent("inkwrite:notice", { detail: message }));

// Inserts the images together, in order, then puts the cursor after them so
// the next keystroke starts a new line instead of replacing the last image.
export async function insertImages(editor: Editor, files: File[], pos?: number) {
  // Pin the insertion point while the browser decodes the files. Someone
  // already writing a caption must not have the image split their sentence.
  let anchor = pos ?? editor.state.selection.from;
  let moved = false;
  let replaced = false;
  const track = ({ transaction: tr }: { transaction: Transaction }) => {
    if (tr.getMeta("replaceDocument")) replaced = true;
    if (tr.docChanged || tr.selectionSet) moved = true;
    anchor = tr.mapping.map(anchor, -1);
  };
  editor.on("transaction", track);
  const content = [];
  try {
    for (const file of files.filter((f) => f.type.startsWith("image/"))) {
      try {
        const data = await toDataUrl(file);
        const upload=imageUpload.get(editor);
        if(upload) data.src=await upload(data.src);
        content.push({ type: "image", attrs: { ...data, alt: file.name.replace(/\.[^.]+$/, "") } });
      } catch {
        notice("Couldn’t read the image “" + file.name + "”.");
      }
    }
  } finally {
    editor.off("transaction", track);
  }
  if (!content.length || editor.isDestroyed || replaced) return;
  if (moved || pos !== undefined) {
    const nodes = content.map((item) => editor.schema.nodeFromJSON(item));
    const tr = closeHistory(editor.state.tr);
    tr.replaceRange(anchor, anchor, new Slice(Fragment.fromArray(nodes), 0, 0));
    editor.view.dispatch(editor.view.hasFocus() ? tr.scrollIntoView() : tr);
    return;
  }
  const { from, to } = editor.state.selection;
  insertBlock(editor, { from, to }, content);
  const { selection } = editor.state;
  if (selection instanceof NodeSelection) exitAfter(editor, selection.from);
  else if (selection.from > 0 && editor.state.doc.nodeAt(selection.from - 1)?.type.name === "image")
    exitAfter(editor, selection.from - 1);
  // Wait for the React node views to mount before revealing the writing line.
  const caret = editor.state.selection;
  requestAnimationFrame(() => {
    if (!editor.isDestroyed && editor.state.selection.eq(caret)) editor.commands.scrollIntoView();
  });
}

export function pickImages(editor: Editor) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.multiple = true;
  input.onchange = () => insertImages(editor, Array.from(input.files ?? []));
  input.click();
}

export const ImageBlock = Image.extend({
  draggable: true,
  addAttributes() {
    return {
      ...this.parent?.(),
      ratio: {
        default: null,
        parseHTML: (el) => Number(el.getAttribute("data-ratio")) || null,
        renderHTML: (attrs) => (attrs.ratio ? { "data-ratio": attrs.ratio } : {}),
      },
      size: {
        default: null,
        parseHTML: (el) => Number(el.getAttribute("data-size")) || null,
        renderHTML: (attrs) => (attrs.size ? { "data-size": attrs.size } : {}),
      },
      align: {
        default: "center",
        parseHTML: (el) => el.getAttribute("data-align") || "center",
        renderHTML: (attrs) => ({ "data-align": attrs.align }),
      },
      heightBase: {
        default: null,
        parseHTML: (el) => readCrop(el.getAttribute("data-height-base")),
        renderHTML: (attrs) => (attrs.heightBase ? { "data-height-base": JSON.stringify(attrs.heightBase) } : {}),
      },
      crop: {
        default: null,
        parseHTML: (el) => readCrop(el.getAttribute("data-crop")),
        renderHTML: (attrs) => (attrs.crop ? { "data-crop": JSON.stringify(attrs.crop) } : {}),
      },
    };
  },
  addNodeView: () => ReactNodeViewRenderer(Photo),
  addProseMirrorPlugins() {
    const editor = this.editor;
    const images = (list?: FileList | null) => Array.from(list ?? []).filter((f) => f.type.startsWith("image/"));
    return [
      new Plugin({
        props: {
          // Arrow navigation only needs the near edge of a tall figure.
          // Keep the adjacent paragraph and the side grips in view instead
          // of pulling a full image height through the viewport at once.
          handleScrollToSelection(view) {
            const { selection } = view.state;
            if (!(selection instanceof NodeSelection) || selection.node.type.name !== "image") return false;
            const pane = view.dom.closest(".write-pane");
            const figure = view.nodeDOM(selection.from);
            if (!pane || !(figure instanceof Element)) return false;
            const box = figure.getBoundingClientRect();
            const bounds = pane.getBoundingClientRect();
            const top = bounds.top + 64;
            const bottom =
              Math.min(
                bounds.bottom,
                (window.visualViewport?.offsetTop ?? 0) + (window.visualViewport?.height ?? innerHeight),
              ) - 32;
            if (bottom <= top) return false;
            const reveal = Math.min(box.height, box.height / 2 + 32, (bottom - top) * 0.72);
            const up = box.bottom - reveal - top;
            const down = box.top + reveal - bottom;
            if (up < 0) pane.scrollTop += up;
            else if (down > 0) pane.scrollTop += down;
            return true;
          },
          handleTextInput(view, _from, _to, text) {
            const { selection, doc, tr, schema } = view.state;
            if (!(selection instanceof NodeSelection) || selection.node.type.name !== "image") return false;
            const after = selection.to;
            const next = doc.nodeAt(after);
            if (next?.type.name !== "paragraph" || next.content.size)
              tr.insert(after, schema.nodes.paragraph.create());
            tr.setSelection(TextSelection.create(tr.doc, after + 1));
            view.dispatch(closeHistory(tr).insertText(text).scrollIntoView());
            return true;
          },
          handleDOMEvents: {
            beforeinput(view, event) {
              const { selection } = view.state;
              if (
                event.inputType.startsWith("insert") &&
                selection instanceof NodeSelection &&
                selection.node.type.name === "image"
              )
                exitAfter(editor, selection.from);
              return false;
            },
          },
          handlePaste: (_view, event) => {
            const files = images(event.clipboardData?.files);
            if (!files.length) return false;
            insertImages(editor, files);
            return true;
          },
          handleDrop: (view, event) => {
            const files = images(event.dataTransfer?.files);
            if (!files.length) return false;
            const drop = view.posAtCoords({ left: event.clientX, top: event.clientY });
            if (drop) insertImages(editor, files, drop.pos);
            return true;
          },
        },
      }),
    ];
  },
}).configure({ allowBase64: true });
