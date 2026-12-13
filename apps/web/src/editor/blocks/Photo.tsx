import { closeHistory } from "@tiptap/pm/history";
import { NodeSelection } from "@tiptap/pm/state";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  CornerDownLeft,
  Crop as CropIcon,
  RotateCcw,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointer } from "react";
import { clamp, frameAtHeight, pictureLayout, pictureOffset, readCrop, type Crop } from "./imageGeometry";
import { exitAfter } from "./shared";
import "./photo.css";

type Change = { heightBase?: Crop | null; crop?: Crop | null; size?: number; align?: string };
type Direction = "nw" | "ne" | "sw" | "se" | "n" | "e" | "s" | "w" | "move";
const directions: Record<Direction, string> = {
  nw: "top left",
  ne: "top right",
  se: "bottom right",
  sw: "bottom left",
  w: "left",
  e: "right",
  n: "top",
  s: "bottom",
  move: "area",
};

function adjust(box: Crop, direction: Direction, dx: number, dy: number): Crop {
  const { x, y, w, h, ratio } = box;
  if (direction === "move") return { ...box, x: clamp(x + dx, 0, 1 - w), y: clamp(y + dy, 0, 1 - h) };
  const left = direction.includes("w") ? clamp(x + dx, 0, x + w - 0.08) : x;
  const top = direction.includes("n") ? clamp(y + dy, 0, y + h - 0.08) : y;
  const right = direction.includes("e") ? clamp(x + w + dx, x + 0.08, 1) : x + w;
  const bottom = direction.includes("s") ? clamp(y + h + dy, y + 0.08, 1) : y + h;
  return { x: left, y: top, w: right - left, h: bottom - top, ratio };
}

export function Photo({ node, editor, getPos, selected }: NodeViewProps) {
  const { src, alt, title, align, size } = node.attrs;
  const [cropMode, showCrop] = useState(false);
  const [preview, paint] = useState<Change>();
  const [ratio, measure] = useState<number>(Number(node.attrs.ratio) || 1);
  const [amount, setAmount] = useState(100);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const discardHeight = useRef(false);
  const firstPreset = useRef<HTMLButtonElement>(null);
  const [heightText, setHeightText] = useState<string>();
  const frame = useRef<HTMLDivElement>(null);
  const pointerWidth = useRef(false);
  const returnBefore = useRef(false);
  const drag = useRef<{
    move: (x: number, y: number) => Change | undefined;
    pointer: number;
    bottom?: number;
    pane: Element | null;
    scroll: number;
  } | null>(null);
  const cropping = selected && cropMode;
  const savedCrop = readCrop(node.attrs.crop);
  const crop = preview?.crop ?? savedCrop;
  const full = { x: 0, y: 0, w: 1, h: 1, ratio };
  const area = crop ?? full;
  const heightBase = readCrop(node.attrs.heightBase);
  function resizeHeight(rect: DOMRect, parent: number, next: number): Change {
    const base = heightBase ?? savedCrop ?? full;
    const height = clamp(next, Math.min(48, rect.height), Math.max(4096, rect.height));
    return { size: (100 * rect.width) / parent, heightBase: base, crop: frameAtHeight(base, rect.width, height) };
  }
  function setHeight(next: number) {
    const el = frame.current;
    if (!el?.parentElement || !Number.isFinite(next) || next <= 0) return;
    const rect = el.getBoundingClientRect();
    if (next !== Math.round(rect.height)) commit(resizeHeight(rect, el.parentElement.clientWidth, next));
  }
  function autoHeight() {
    if (!heightBase) return;
    commit({ crop: heightBase.w === 1 && heightBase.h === 1 ? null : heightBase, heightBase: null });
  }
  // Reveal the source at the scale chosen by the writer. A live handle
  // drag must not resize its own coordinate space.
  const sourceSize = savedCrop && size ? size / savedCrop.w : size;
  const layout = pictureLayout(cropping ? sourceSize : (preview?.size ?? size), align, cropping ? null : crop);
  const fit = layout.width && !cropping ? undefined : "min(100%, " + ratio * 68 + "dvh)";
  const naturalAspect = node.attrs.ratio ? String(ratio) : undefined;

  function select() {
    const pos = getPos();
    if (pos == null || editor.isDestroyed) return;
    editor.commands.setNodeSelection(pos);
    editor.view.focus();
  }
  // Pointer movement is a local preview. One drag produces one undo step,
  // and the document keeps the imported image intact.
  function commit(change: Change) {
    const pos = getPos();
    if (pos == null || editor.isDestroyed) return;
    const { tr, doc } = editor.state;
    const current = doc.nodeAt(pos);
    if (current?.type.name !== "image") return;
    const attrs = { ...current.attrs, ...change };
    if ("crop" in change && !("heightBase" in change)) {
      attrs.heightBase = null;
      // Preserve the displayed scale of the source when trimming the frame.
      const oldWidth = readCrop(current.attrs.crop)?.w ?? 1;
      const el = frame.current;
      const measured = el?.parentElement?.clientWidth
        ? (el.getBoundingClientRect().width * 100) / el.parentElement.clientWidth
        : amount;
      attrs.size = clamp(((current.attrs.size ?? measured) * (change.crop?.w ?? 1)) / oldWidth, 10, 100);
    }
    if (current.hasMarkup(current.type, attrs)) return;
    tr.setNodeMarkup(pos, undefined, attrs);
    tr.setSelection(NodeSelection.create(tr.doc, pos));
    editor.view.dispatch(closeHistory(tr));
    editor.view.dispatch(closeHistory(editor.state.tr));
  }
  function write() {
    const pos = getPos();
    if (pos != null && returnBefore.current && editor.state.doc.resolve(pos).nodeBefore?.isTextblock) {
      editor
        .chain()
        .setTextSelection(pos - 1)
        .scrollIntoView()
        .run();
      editor.view.focus();
    } else if (pos != null) exitAfter(editor, pos);
  }
  useLayoutEffect(() => {
    if (!selected) {
      setHeightText(undefined);
      returnBefore.current = false;
      showCrop(false);
      paint(undefined);
      return;
    }
    const el = frame.current;
    if (!el?.parentElement) return;
    if (cropping) {
      // Show the entire source and its handles when the original was
      // partly offscreen. The crop workspace fits in 68% of the viewport.
      const pane = el.closest(".write-pane");
      if (pane) {
        const bounds = pane.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        const bottom = Math.min(bounds.bottom, window.visualViewport?.height ?? innerHeight);
        const top = bounds.top + 64;
        if (box.top < top) pane.scrollTop += box.top - top;
        else if (box.bottom + 20 > bottom) pane.scrollTop += Math.min(box.top - top, box.bottom + 20 - bottom);
      }
    }
    // A grip owns its gesture. Otherwise Chrome can treat a fast drag as
    // a fling and consume the first tap on the controls after release.
    const claimGrip = (event: TouchEvent) => {
      if (event.cancelable && event.target instanceof Element && event.target.closest(".photo-grip,.crop-mask")) {
        event.preventDefault();
      }
    };
    el.addEventListener("touchstart", claimGrip, { passive: false });
    const observe = new ResizeObserver(() => {
      if (!cropping && el.parentElement?.clientWidth) {
        setAmount(Math.round((100 * el.offsetWidth) / el.parentElement.clientWidth));
        setDimensions({ width: el.offsetWidth, height: el.offsetHeight });
      }
    });
    observe.observe(el);
    observe.observe(el.parentElement);
    return () => {
      observe.disconnect();
      el.removeEventListener("touchstart", claimGrip);
    };
  }, [selected, cropping]);
  useEffect(() => {
    if (!selected) return;
    const keys = (e: KeyboardEvent) => {
      if (e.isComposing || editor.isDestroyed || !(editor.state.selection instanceof NodeSelection)) return;
      const target = e.target as HTMLElement;
      if (!editor.view.dom.contains(target)) return;
      if (e.key === "Escape" && drag.current) {
        e.preventDefault();
        e.stopPropagation();
        drag.current.pane?.scrollTo({ top: drag.current.scroll });
        drag.current = null;
        paint(undefined);
        return;
      }
      if (target instanceof HTMLInputElement) return;
      if (e.key === "Escape" || (e.key === "Enter" && target === editor.view.dom)) {
        e.preventDefault();
        e.stopPropagation();
        if (cropping) {
          showCrop(false);
          editor.view.focus();
        } else write();
      }
    };
    document.addEventListener("keydown", keys, true);
    return () => document.removeEventListener("keydown", keys, true);
  });
  function begin(event: ReactPointer<HTMLElement>, direction: Direction) {
    if (event.button !== 0 || drag.current) return;
    event.preventDefault();
    event.stopPropagation();
    const el = frame.current;
    if (!el?.parentElement) return;
    const rect = el.getBoundingClientRect();
    const parent = el.parentElement.clientWidth;
    const factor = align === "center" ? 2 : 1;
    const x0 = event.clientX;
    const y0 = event.clientY;
    const vertical = direction === "n" || direction === "s";
    const north = direction.includes("n");
    const west = direction.includes("w");
    const move = (x: number, y: number): Change | undefined => {
      const dx = (x - x0) * (west ? -1 : 1);
      const dy = (y - y0) * (north ? -1 : 1);
      if (cropping) return { crop: adjust(area, direction, (x - x0) / rect.width, (y - y0) / rect.height) };
      if (vertical) return dy ? resizeHeight(rect, parent, rect.height + dy) : undefined;
      // Project corner drags onto the diagonal so switching direction
      // mid-gesture changes the scale smoothly.
      const radius = rect.width / factor;
      const change =
        direction.length === 2
          ? (rect.width * (dx * radius + dy * rect.height)) / (radius ** 2 + rect.height ** 2)
          : dx * factor;
      if (!change) return;
      return {
        size: clamp(
          Math.round((100 * (rect.width + change)) / parent),
          Math.min(40, Math.round(9600 / parent)),
          100,
        ),
      };
    };
    const pane = el.closest(".write-pane");
    drag.current = {
      move,
      pointer: event.pointerId,
      pane,
      scroll: pane?.scrollTop ?? 0,
      bottom: !cropping && north ? rect.bottom : undefined,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  // Hold the lower edge in place as the top grip moves. At the beginning
  // of a short draft the pane may not have enough room to scroll.
  useLayoutEffect(() => {
    const active = drag.current;
    const el = frame.current;
    if (!el) return;
    el.style.translate = "";
    el.style.marginBottom = "";
    if (!preview || active?.bottom == null || !active.pane) return;
    active.pane.scrollTop += el.getBoundingClientRect().bottom - active.bottom;
    const offset = active.bottom - el.getBoundingClientRect().bottom;
    el.style.translate = "0 " + offset + "px";
    el.style.marginBottom = Math.max(0, offset) + "px";
  }, [preview]);
  function finish(event: ReactPointer<HTMLElement>) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    drag.current = null;
    const change = active.move(event.clientX, event.clientY);
    if (event.type === "pointerup" && change) commit(change);
    else if (active.bottom != null) active.pane?.scrollTo({ top: active.scroll });
    paint(undefined);
  }
  function aspect(shape: number) {
    const fraction = shape / ratio;
    const w = Math.min(1, fraction);
    const h = Math.min(1, 1 / fraction);
    commit({ crop: { x: (1 - w) / 2, y: (1 - h) / 2, w, h, ratio } });
  }
  const matches = (shape: number) => !!crop && Math.abs((crop.ratio * crop.w) / crop.h - shape) < 0.001;
  const handles: Direction[] = ["nw", "ne", "sw", "se", "w", "e", "n", "s"];
  const grips = handles.map((direction) => (
    <button
      type="button"
      key={direction}
      className="photo-grip"
      data-dir={direction}
      aria-label={(cropping ? "Crop " : "Resize image ") + directions[direction]}
      title={
        cropping
          ? "Adjust crop"
          : direction === "n" || direction === "s"
            ? "Adjust height · Double-click to restore"
            : "Resize proportionally"
      }
      onDoubleClick={() => {
        if (!cropping && (direction === "s" || direction === "n")) autoHeight();
      }}
      onPointerDown={(e) => begin(e, direction)}
      onKeyDown={(e) => {
        if (!e.key.startsWith("Arrow")) return;
        e.preventDefault();
        const step = e.shiftKey ? 0.05 : 0.01;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        if (cropping) commit({ crop: adjust(area, direction, dx, dy) });
        else if (direction === "n" || direction === "s") {
          if (dy) setHeight(dimensions.height + dy * 100 * (direction === "n" ? -1 : 1));
        } else {
          const delta = dx
            ? dx * (direction.includes("w") ? -1 : 1)
            : direction.length === 2
              ? dy * (direction.includes("n") ? -1 : 1)
              : 0;
          if (delta) commit({ size: clamp(amount + 100 * delta, 10, 100) });
        }
      }}
    />
  ));
  return (
    <NodeViewWrapper
      as="figure"
      className="photo-node"
      contentEditable={false}
      data-selected={selected || undefined}
      data-resizing={(!!preview && !cropping) || undefined}
    >
      {selected && (
        <div className="photo-dock">
          <div
            className="photo-tools"
            role="toolbar"
            aria-label="Image tools"
            onMouseDown={(e) => {
              if (!(e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement)) {
                e.preventDefault();
                if (
                  document.activeElement instanceof HTMLInputElement &&
                  e.currentTarget.contains(document.activeElement)
                )
                  editor.view.focus();
              }
            }}
          >
            {cropping ? (
              <>
                <button
                  type="button"
                  aria-label="Back to image"
                  title="Back to image"
                  onClick={() => showCrop(false)}
                >
                  <ArrowLeft />
                </button>
                <span>Crop</span>
                <button type="button" ref={firstPreset} aria-pressed={matches(1)} onClick={() => aspect(1)}>
                  1:1
                </button>
                <button type="button" aria-pressed={matches(4 / 3)} onClick={() => aspect(4 / 3)}>
                  4:3
                </button>
                <button type="button" aria-pressed={matches(16 / 9)} onClick={() => aspect(16 / 9)}>
                  16:9
                </button>
                <button
                  type="button"
                  title="Reset crop"
                  aria-label="Reset crop"
                  disabled={!crop}
                  onClick={() => commit({ crop: null })}
                >
                  <RotateCcw />
                  Reset
                </button>
              </>
            ) : (
              <>
                <select
                  aria-label="Image width"
                  value={amount}
                  onPointerDown={() => {
                    pointerWidth.current = true;
                  }}
                  onKeyDown={() => {
                    pointerWidth.current = false;
                  }}
                  onChange={(e) => {
                    commit({ size: Number(e.target.value) });
                    if (pointerWidth.current) editor.view.focus();
                  }}
                >
                  {Array.from(new Set([25, 50, 75, 100, amount]))
                    .sort((a, b) => a - b)
                    .map((n) => (
                      <option key={n} value={n}>
                        {n}%
                      </option>
                    ))}
                </select>
                <span className="size-cross" aria-hidden="true">
                  ×
                </span>
                <label className="height-field" title="Image height in pixels">
                  <input
                    aria-label="Image height"
                    inputMode="numeric"
                    value={heightText ?? String(dimensions.height)}
                    onFocus={(e) => {
                      discardHeight.current = false;
                      e.target.select();
                    }}
                    onChange={(e) => {
                      if (/^\d{0,5}$/.test(e.target.value)) setHeightText(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape" || e.key === "Enter") {
                        e.preventDefault();
                        e.stopPropagation();
                        discardHeight.current = e.key === "Escape";
                        editor.view.focus();
                      }
                    }}
                    onBlur={() => {
                      if (!discardHeight.current && heightText != null) setHeight(Number(heightText));
                      setHeightText(undefined);
                    }}
                  />
                  px
                </label>
                {heightBase && (
                  <button
                    type="button"
                    className="auto-height"
                    title="Restore automatic height"
                    aria-label="Restore automatic height"
                    onClick={autoHeight}
                  >
                    <RotateCcw />
                  </button>
                )}
                {(
                  [
                    ["left", AlignLeft],
                    ["center", AlignCenter],
                    ["right", AlignRight],
                  ] as const
                ).map(([name, Icon]) => (
                  <button
                    type="button"
                    key={name}
                    aria-label={"Align image " + name}
                    title={"Align image " + name}
                    aria-pressed={align === name}
                    onClick={() => commit({ align: name })}
                  >
                    <Icon />
                  </button>
                ))}
                <button
                  type="button"
                  aria-label="Crop image"
                  title="Crop image"
                  onClick={(e) => {
                    showCrop(true);
                    if (e.detail === 0)
                      requestAnimationFrame(() => firstPreset.current?.focus({ preventScroll: true }));
                  }}
                >
                  <CropIcon />
                  Crop
                </button>
                <button type="button" aria-label="Back to writing" title="Back to writing" onClick={write}>
                  <CornerDownLeft />
                </button>
              </>
            )}
          </div>
        </div>
      )}
      <div
        className="photo-frame"
        ref={frame}
        data-cropping={cropping || undefined}
        style={{ ...layout, maxWidth: fit, aspectRatio: layout.aspectRatio ?? naturalAspect }}
        onPointerMove={(e) => {
          if (drag.current?.pointer === e.pointerId) paint(drag.current.move(e.clientX, e.clientY));
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
      >
        <button
          type="button"
          className="photo-window"
          aria-label={alt ? "Edit image " + alt : "Edit image"}
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
            const printable = e.key.length === 1 && e.key !== " ";
            if (!printable && e.key !== "Escape" && e.key !== "Tab") return;
            e.preventDefault();
            e.stopPropagation();
            editor.view.focus();
            if (e.key === "Tab" && !e.shiftKey)
              editor.view.dispatch(closeHistory(editor.state.tr).insertText("\t").scrollIntoView());
            if (printable) editor.view.dispatch(editor.state.tr.insertText(e.key).scrollIntoView());
          }}
          onClick={(e) => {
            if (cropping) return;
            returnBefore.current = e.detail === 0 && editor.state.selection.to + 1 === getPos();
            select();
            // Keyboard activation lands on the first available control.
            if (e.detail === 0)
              requestAnimationFrame(() => frame.current?.parentElement?.querySelector("select")?.focus());
          }}
          onDoubleClick={() => showCrop(true)}
        >
          {/* biome-ignore lint/performance/noImgElement: Imported files are local data URLs whose natural dimensions drive cropping. */}
          <img
            src={src}
            alt={alt || ""}
            title={title || undefined}
            data-drag-handle={!cropping || undefined}
            draggable={false}
            onLoad={(e) => {
              const image = e.currentTarget;
              if (image.naturalHeight) measure(image.naturalWidth / image.naturalHeight);
            }}
            style={!cropping && crop ? { position: "absolute", ...pictureOffset(crop) } : undefined}
          />
          {cropping && (
            <span
              className="crop-shade"
              style={{
                left: area.x * 100 + "%",
                top: area.y * 100 + "%",
                width: area.w * 100 + "%",
                height: area.h * 100 + "%",
              }}
            />
          )}
        </button>
        {preview && !cropping && (
          <span className="photo-measure">
            {dimensions.width} × {dimensions.height}
          </span>
        )}
        {selected &&
          (cropping ? (
            <div
              className="crop-mask"
              style={{
                left: area.x * 100 + "%",
                top: area.y * 100 + "%",
                width: area.w * 100 + "%",
                height: area.h * 100 + "%",
              }}
              onPointerDown={(e) => begin(e, "move")}
            >
              {grips}
            </div>
          ) : (
            grips
          ))}
      </div>
    </NodeViewWrapper>
  );
}
