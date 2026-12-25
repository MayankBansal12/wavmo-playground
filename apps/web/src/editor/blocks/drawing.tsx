import { GapCursor } from "@tiptap/pm/gapcursor";
import { Node } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { GripVertical, Maximize2, Pencil } from "lucide-react";
import { svgDataUrl } from "../render";
import type { ExcalidrawFreeDrawElement } from "@excalidraw/excalidraw/element/types";
import { FirstStroke } from "./FirstStroke";
import type { DrawingHandle } from "./DrawingEditor";
import { captionPlugin, newDrawings, checkpointAttrs, editSelectedNode, exitAfter, setBlockAttrs, useEditRequest } from "./shared";

export const loadDrawingEditor = () => import("./DrawingEditor");
const DrawingEditor = lazy(loadDrawingEditor);

// Draw the halo into a temporary preview only. Copy, export, undo and
// history must always use the untouched SVG and editable scene.
function markedPreview(svg:string,label?:string) {
  if(!label || !svg) return svg;
  const image=new DOMParser().parseFromString(svg,"image/svg+xml");
  if(image.documentElement.localName!=="svg") return svg;
  for(const text of image.querySelectorAll("text")) {
    if(!text.textContent?.toLocaleLowerCase().includes(label.toLocaleLowerCase())) continue;
    text.setAttribute("paint-order","stroke");
    text.setAttribute("stroke","#ffda7b");
    text.setAttribute("stroke-width","0.42em");
    text.setAttribute("stroke-linejoin","round");
    text.setAttribute("fill","#221d15");
  }
  return new XMLSerializer().serializeToString(image.documentElement);
}

function DrawingView({ node, editor, getPos, deleteNode, selected, decorations }: NodeViewProps) {
  const svg = String(node.attrs.svg ?? "");
  const label=decorations.find(mark=>mark.spec.label)?.spec.label;
  const previewUrl=useMemo(()=>svgDataUrl(markedPreview(svg,label)),[svg,label]);
  const [open, setOpen] = useState(() => editor.isEditable && !svg && !node.attrs.scene &&
    (newDrawings.has(node) || !editor.extensionManager.extensions.some(ext => ext.name === "inkwritePresence")));
  const [expanded, setExpanded] = useState(false);
  const handle = useRef<DrawingHandle>(null);
  const container = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const startup = useRef<ExcalidrawFreeDrawElement[]>([]);
  const [starting, setStarting] = useState(!svg && !node.attrs.scene);
  const dirty = useRef(false);
  const backedUp = useRef(false);
  const finishedLabel = useRef(false);
  const saved = useRef(false);
  const timer = useRef<number>(undefined);
  const generation = useRef(0);
  const wrapper = useRef<HTMLDivElement>(null);
  const initialHeight = useRef(304);
  const layoutStart = useRef<number | null>(null);
  const anchor = useRef<{ element: Element; y: number } | null>(null);
  const from = useRef<DOMRect | null>(null);
  const edit = useCallback(() => {
    if (!editor.isEditable) return;
    const preview = wrapper.current?.querySelector("img")?.getBoundingClientRect();
    if (preview) {
      layoutStart.current = wrapper.current?.clientHeight ?? null;
      from.current = preview;
      initialHeight.current = Math.max(156, layoutStart.current ? layoutStart.current - 2 : preview.height - 2);
    }
    dirty.current = false;
    saved.current = false;
    backedUp.current = false;
    finishedLabel.current = false;
    setOpen(true);
  }, []);
  useEditRequest(getPos, edit);

  function expand() {
    if (container.current && stage.current) {
      from.current = container.current.getBoundingClientRect();
      if (!expanded) stage.current.style.height = from.current.height + "px";
    }
    setExpanded(!expanded);
  }

  useLayoutEffect(() => {
    const el = container.current;
    if (!expanded && stage.current) stage.current.style.removeProperty("height");
    const start = from.current;
    from.current = null;
    if (expanded && start && stage.current && !stage.current.style.height) stage.current.style.height = start.height + "px";
    const before = layoutStart.current;
    const parent = wrapper.current?.parentElement;
    if (before && parent && before > parent.clientHeight && !expanded && !anchor.current && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const delta = before - parent.clientHeight;
      // Move only visible neighbours, leaving the live canvas coordinate space intact.
      for (let n = parent.nextElementSibling; n && n.getBoundingClientRect().top < innerHeight + Math.abs(delta); n = n.nextElementSibling) {
        n.animate([{transform: `translateY(${delta}px)`}, {transform: "none"}],
          { duration: 200, easing: "cubic-bezier(.23,1,.32,1)" });
      }
    }
    layoutStart.current = null;
    if (!open && anchor.current) {
      const { element, y } = anchor.current;
      anchor.current = null;
      const pane = element.closest(".write-pane");
      if (pane) pane.scrollTop += element.getBoundingClientRect().top - y;
    }
    if (!el || !start || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const end = el.getBoundingClientRect();
    // A transform on the canvas would distort Excalidraw's pointer coordinates.
    const inset = [start.top-end.top, end.right-start.right, end.bottom-start.bottom, start.left-end.left]
      .map(n => Math.max(0, n) + "px").join(" ");
    el.animate([{ clipPath: `inset(${inset} round 16px)`, opacity: expanded ? .84 : .5 },
      { clipPath: "inset(0px round 16px)", opacity: 1 }], { duration: 240, easing: "cubic-bezier(.23,1,.32,1)" });
  }, [expanded, open]);

  // Only the first change to an existing diagram creates an undo step. Later
  // checkpoints update that same node without splitting one drawing session.
  const closing = useRef(false);
  const exporting = useRef(false);
  const commit = async (finish: boolean, moveCursor = false, write = false) => {
    if (closing.current) return;
    closing.current = finish;
    clearTimeout(timer.current);
    const token = ++generation.current;
    try {
      // Committing a label restores focus to the canvas. Finish that step
      // before taking the snapshot and moving the caret back into the page.
      const label = finish && container.current?.querySelector<HTMLTextAreaElement>("textarea.excalidraw-wysiwyg");
      if (label) {
        label.blur();
        dirty.current = true;
      }
      const needsExport = !svg || dirty.current || exporting.current;
      exporting.current = true;
      dirty.current = false;
      // Give the next keystroke to the document immediately. Rendering the SVG
      // can take several frames, particularly for a large, freshly drawn scene.
      const pending = startup.current.length ? {elements:startup.current, files:{}} : null;
      const exportTask = pending
        ? loadDrawingEditor().then(async module => ({scene:pending, svg:await module.drawingSvg(pending)}))
        : needsExport ? handle.current?.save() : null;
      const before = getPos();
      if (finish && moveCursor && before !== undefined && (svg || pending || handle.current?.snapshot()?.elements.length)) {
        const next = editor.state.doc.nodeAt(before + 1);
        if (write && next?.isTextblock && next.content.size) {
          // Keep the document untouched until input arrives between blocks.
          const gap = new GapCursor(editor.state.doc.resolve(before + 1));
          editor.view.dispatch(editor.state.tr.setSelection(gap));
        } else if (next?.isTextblock) {
          editor.commands.setTextSelection(before + 2);
        } else exitAfter(editor, before);
        editor.view.focus();
        editor.commands.scrollIntoView();
      }
      let result = exportTask ? await exportTask : null;
      while (finish) {
        if (needsExport && !result && node.attrs.scene) throw new Error("Canvas unavailable");
        // Decode first so the SVG has its final height when we restore the
        // position of the paragraph the writer clicked.
        if (result?.svg && result.svg !== svg) {
          const img = new Image();
          img.src = svgDataUrl(result.svg);
          await img.decode().catch(() => {});
        }
        if (editor.isDestroyed || token !== generation.current) return;
        // The canvas is still interactive during export and decode. Close only
        // when the exported scene includes every change accepted meanwhile.
        if (!dirty.current) break;
        dirty.current = false;
        result = await handle.current?.save() ?? null;
      }
      const pos = getPos();
      if (pos === undefined || editor.isDestroyed || token !== generation.current) return;
      if (finish) {
        if (write) layoutStart.current = stage.current?.clientHeight ?? null;
        if (!(result ? result.svg : svg)) {
          deleteNode();
          if (moveCursor) editor.view.focus();
          return;
        }
      }
      if (!finish && result && !result.svg) dirty.current = true;
      if (result?.svg && result.svg !== svg) {
        const selection = editor.state.selection;
        setBlockAttrs(editor, pos, result, !svg || saved.current);
        if (selection instanceof GapCursor && selection.head === pos + 1) {
          editor.view.dispatch(editor.state.tr.setSelection(new GapCursor(editor.state.doc.resolve(pos + 1))));
        }
        saved.current = true;
      }
      if (finish) {
        setOpen(false);
        setExpanded(false);
      }
    } catch {
      dirty.current = true;
      window.dispatchEvent(new CustomEvent("inkwrite:notice", { detail: "Couldn’t save this drawing. Press Escape to retry." }));
    } finally {
      if (generation.current === token) exporting.current = false;
      if (finish) closing.current = false;
    }
  };
  const changed = () => {
    if (!backedUp.current && svg && !saved.current) {
      const pos = getPos();
      if (pos != null) {
        backedUp.current = true;
        editor.view.dom.dispatchEvent(new CustomEvent("inkwrite:before-drawing", {
          bubbles:true, detail:{doc:editor.getJSON(),index:editor.state.doc.resolve(pos).index(0)}
        }));
      }
    }
    dirty.current = true;
    if (closing.current) return;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => commit(false), 300);
  };

  const takeOver = useCallback(() => {
    const canvas = handle.current;
    if (!canvas || !container.current?.querySelector(".drawing-paper") || container.current.querySelector(".first-stroke[data-drawing]")) return;
    if (startup.current.length) {
      canvas.addInk(startup.current);
      startup.current = [];
      changed();
    }
    setStarting(false);
  }, []);

  useEffect(() => {
    if (open && !expanded) container.current?.scrollIntoView({ block: "nearest" });
    return () => { clearTimeout(timer.current); generation.current++; };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // SVG export is asynchronous. Capture the current vectors before the document
    // saver handles pagehide so even a reload during a stroke can be recovered.
    const checkpoint = (event: Event) => {
      if (!dirty.current && !closing.current && !exporting.current && !startup.current.length) return;
      const pos = getPos();
      const scene = startup.current.length ? {elements:startup.current, files:{}} : handle.current?.snapshot();
      if (pos === undefined || !scene || editor.isDestroyed) return;
      checkpointAttrs(event, editor, pos, { scene, svg: "" });
    };
    const outside = (e: Event) => {
      finishedLabel.current = false;
      const target = e.target;
      if (target instanceof Element && !container.current?.contains(target) && !target.closest(".excalidraw")) {
        if (expanded) expand();
        else {
          const block = target.closest(".prose > *");
          if (block && block !== wrapper.current?.parentElement) {
            anchor.current = { element: block, y: block.getBoundingClientRect().top };
          }
          void commit(true);
        }
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && container.current?.querySelector(".drawing-palette")) return;
      if (e.isComposing) return;
      // The canvas can take a frame to clear its automatic label selection.
      // A second Escape belongs to the writer even during that frame.
      const afterLabel = finishedLabel.current;
      finishedLabel.current = false;
      if (e.key === "Escape" && !afterLabel && (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement)) {
        if (e.target.matches(".excalidraw-wysiwyg")) {
          // Excalidraw commits the label and selects it in the same event.
          // Clear that automatic selection before the next key arrives.
          finishedLabel.current = true;
          window.setTimeout(()=>{ if(finishedLabel.current) handle.current?.deselect(); },0);
        }
        return;
      }
      if (e.key === "Escape" || ((e.metaKey || e.ctrlKey) && e.key === "Enter")) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key==="Escape" && !afterLabel && handle.current?.deselect()) return;
        void commit(true, true, expanded || e.key === "Enter");
      }
    };
    window.addEventListener("inkwrite:checkpoint", checkpoint);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("inkwrite:checkpoint", checkpoint);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", key, true);
    };
  });

  return (
    <NodeViewWrapper ref={wrapper} className={`drawing-node${selected && !open ? " is-selected" : ""}`} contentEditable={false}
      onClick={(event:React.MouseEvent)=>{if (!open && event.target===event.currentTarget) edit();}}>
      {open ? (
        <div ref={stage} className="drawing-stage">
          {expanded && <div className="canvas-shade" onPointerDown={e => e.preventDefault()} />}
          <div key="canvas" ref={container} className={`drawing-editor${expanded ? " expanded" : ""}`}>
            {starting && <FirstStroke ink={startup.current} release={takeOver}/>}
            <Suspense fallback={<div className={svg ? "drawing-loading":"drawing-loading new-sketch"} style={{height:svg ? initialHeight.current : undefined}} role="status">
              {svg ? <img src={svgDataUrl(svg)} alt="Loading drawing" /> : <span>Preparing canvas…</span>}
            </div>}>
              <DrawingEditor ref={handle} onReady={takeOver} scene={node.attrs.scene} expanded={expanded} toggle={expand} changed={changed} initialHeight={initialHeight.current} write={() => commit(true, true, true)} />
            </Suspense>
          </div>
        </div>
      ) : (
        <>
          <button className="drawing-grip" title="Select or drag drawing" data-drag-handle
            onClick={() => { const pos = getPos(); if (pos !== undefined) editor.chain().focus().setNodeSelection(pos).run(); }}>
            <GripVertical size={16} />
          </button>
          {!svg && <span className="cloud-drawing-pending">Drawing in progress…</span>}
          {svg && <img src={previewUrl} alt="Drawing" onPointerEnter={loadDrawingEditor} draggable={false} onClick={edit} />}
          <div className="drawing-actions" onPointerEnter={loadDrawingEditor}
            style={svg ? undefined : { position: "static", opacity: 1 }}>
            <button title="Edit drawing" onClick={edit}><Pencil size={14}/> Edit</button>
            <button title="Open expanded" onClick={() => {
              edit(); setExpanded(true);
            }}><Maximize2 size={15}/></button>
          </div>
        </>
      )}
    </NodeViewWrapper>
  );
}

export const Drawing = Node.create({
  name: "drawing",
  group: "block",
  atom: true,
  draggable: true,
  // The scene and SVG travel in data attributes so copy and paste keep the drawing.
  addAttributes: () => ({
    scene: {
      default: null,
      parseHTML: (el) => {
        try {
          return JSON.parse(el.getAttribute("data-scene") ?? "null");
        } catch {
          return null;
        }
      },
      renderHTML: (a) => (a.scene ? { "data-scene": JSON.stringify(a.scene) } : {}),
    },
    svg: {
      default: "",
      parseHTML: (el) => el.getAttribute("data-svg") ?? "",
      renderHTML: (a) => (a.svg ? { "data-svg": a.svg } : {}),
    },
  }),
  parseHTML: () => [{ tag: "figure[data-drawing]" }],
  renderHTML: ({ HTMLAttributes }) => ["figure", { ...HTMLAttributes, "data-drawing": "" }],
  addNodeView: () => ReactNodeViewRenderer(DrawingView, {
    update({oldNode,newNode,oldDecorations,newDecorations,updateProps}) {
      if(oldNode!==newNode || oldDecorations!==newDecorations) updateProps();
      return true;
    },
    stopEvent: ({ event }) => !!(event.target as Element).closest(".drawing-editor"),
  }),
  addProseMirrorPlugins: () => [captionPlugin],
  addKeyboardShortcuts() {
    return { Enter: () => editSelectedNode(this.editor, "drawing") };
  },
});
