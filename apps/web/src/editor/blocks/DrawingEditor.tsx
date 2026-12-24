import { graphite } from "./FirstStroke";
import type { ExcalidrawFreeDrawElement } from "@excalidraw/excalidraw/element/types";
import { restoreElements, CaptureUpdateAction, Excalidraw, exportToSvg, getCommonBounds, hashElementsVersion, newElementWith } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import { Minus, Plus, Ellipsis, Circle, CornerDownLeft, Diamond, Eraser, Hand, Maximize2, Minimize2, MousePointer2, MoveUpRight, Pencil, Square, Type, Undo2, Redo2, Scan, PanelsTopLeft } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

type Api = Parameters<NonNullable<React.ComponentProps<typeof Excalidraw>["excalidrawAPI"]>>[0];
type Paper = { x:number; y:number; width:number; height:number; inset:number };
export type Scene = { elements: readonly unknown[]; files: Record<string, unknown>; paper?:Paper };
export type DrawingHandle = { deselect: () => boolean; addInk: (ink: ExcalidrawFreeDrawElement[]) => void; snapshot: () => Scene | null; save: () => Promise<{ scene: Scene; svg: string } | null> };

(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH = "/excalidraw-assets/";

const tools = [
  ["selection", "Select", MousePointer2], ["freedraw", "Pen", Pencil],
  ["rectangle", "Rectangle", Square], ["ellipse", "Ellipse", Circle],
  ["arrow", "Arrow", MoveUpRight], ["text", "Text", Type], ["eraser", "Eraser", Eraser],
  ["diamond", "Diamond", Diamond], ["hand", "Pan", Hand],
] as const;
const colors = [graphite, "#177765", "#345cbd", "#b33150", "#ac6415", "#7846ba"];

export async function drawingSvg(scene: Scene) {
  const svg = await exportToSvg({
    elements: scene.elements as never, files: scene.files as never,
    appState: { exportBackground: false, exportWithDarkMode: false }, exportPadding: 16,
  });
  // A new inline sketch has a paper origin. Preserve the author's margins
  // instead of cropping and recentering a short line or a single shape.
  if (scene.paper && scene.elements.length) {
    const {x,y,width,height,inset}=scene.paper;
    const [left,top]=getCommonBounds(scene.elements as never);
    svg.setAttribute("viewBox",[x-left+16,y-top+16-inset,width,height+inset].join(" "));
    svg.setAttribute("width",String(width));
    svg.setAttribute("height",String(height+inset));
  }
  return svg.outerHTML;
}

type Props = {
  ref: Ref<DrawingHandle>;
  onReady: () => void;
  scene: Scene | null;
  expanded: boolean;
  toggle: () => void;
  changed: () => void;
  write: () => void;
  initialHeight: number;
};

export default function DrawingEditor({ ref, onReady, scene, expanded, toggle, changed, write, initialHeight }: Props) {
  const api = useRef<Api | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [tool, setTool] = useState("selection");
  const [height, setHeight] = useState(initialHeight);
  const existing = useRef(!!scene);
  const paper = useRef(scene?.paper);
  const [advanced, setAdvanced] = useState(false);
  const [more,setMore] = useState(false);
  const [palette, setPalette] = useState(false);
  const [color, setColor] = useState(colors[0]);
  const [weight, setWeight] = useState(2);
  const previous = useRef<number | null>(null);
  const native = expanded && advanced;
  const focus = () => host.current?.querySelector<HTMLElement>(".excalidraw")?.focus({ preventScroll: true });
  const fit = (editing=false) => {
    const a = api.current;
    if (!a?.getSceneElements().length) return;
    const narrow = (host.current?.clientWidth ?? innerWidth) < 520;
    const {width,height,selectedElementIds,zoom}=a.getAppState();
    if (editing && !expanded && paper.current) {
      const page=paper.current;
      const value=Math.min(1,width/page.width,height/page.height) as typeof zoom.value;
      a.updateScene({appState:{zoom:{value},scrollX:(width/value-page.width)/2-page.x,
        scrollY:(height/value-page.height)/2-page.y},captureUpdate:CaptureUpdateAction.NEVER});
      return;
    }
    if (narrow && expanded && editing && !native) {
      const elements=a.getSceneElements();
      const selected=elements.filter(el=>selectedElementIds[el.id]);
      // Only zoom into a part of the drawing when the writer selected it.
      const [x,y,right,bottom]=getCommonBounds(selected.length ? selected : elements);
      const scale=Math.min((width-20)/Math.max(1,right-x),(height-20)/Math.max(1,bottom-y));
      const value=Math.min(1.65,Math.max(.1,scale*(selected.length ? .8 : 1))) as typeof zoom.value;
      a.updateScene({appState:{zoom:{value},scrollX:width/(2*value)-(right+x)/2,
        scrollY:height/(2*value)-(bottom+y)/2},captureUpdate:CaptureUpdateAction.NEVER});
      return;
    }
    a.scrollToContent(undefined, { fitToContent:true, viewportZoomFactor:narrow ? .98 : expanded ? .92 : .8 });
  };

  const capture = (a:Api):Scene => {
    const elements=a.getSceneElements();
    const files=a.getFiles();
    if (!elements.length) return {elements,files};
    const {scrollX,scrollY,width,height,zoom}=a.getAppState();
    if (!existing.current && !expanded && zoom.value===1 && width && height && !paper.current) {
      paper.current={x:-scrollX,y:-scrollY,width,height,inset:host.current?.offsetTop || 52};
    }
    // A pan or expanded edit can extend beyond the original paper. Include
    // those marks as well, keeping the origin fixed during ordinary edits.
    if (paper.current) {
      const old=paper.current;
      const [left,top,right,bottom]=getCommonBounds(elements);
      const x=Math.min(old.x,left-5), y=Math.min(old.y,top-5);
      paper.current={...old,x,y,width:Math.max(old.x+old.width,right+5)-x,height:Math.max(old.y+old.height,bottom+5)-y};
    }
    return {elements,files,paper:paper.current};
  };
  useImperativeHandle(ref, () => ({
    deselect() {
      const a=api.current;
      if (!a || !a.getSceneElements().some(el=>a.getAppState().selectedElementIds[el.id])) return false;
      a.updateScene({appState:{selectedElementIds:{},selectedGroupIds:{}},captureUpdate:CaptureUpdateAction.NEVER});
      focus();
      return true;
    },
    addInk(ink) {
      const a = api.current!;
      const {scrollX, scrollY} = a.getAppState();
      const elements = restoreElements(ink.map(el => ({...el, x:el.x-scrollX, y:el.y-scrollY})), null);
      a.updateScene({elements, captureUpdate:CaptureUpdateAction.IMMEDIATELY});
    },
    snapshot() {
      const a = api.current;
      if (!a || a.getAppState().isLoading) return null;
      return capture(a);
    },
    async save() {
      const a = api.current;
      if (!a || a.getAppState().isLoading) return null;
      const snapshot = structuredClone(capture(a));
      if (!snapshot.elements.length) return { scene: snapshot, svg: "" };
      return { scene: snapshot, svg: await drawingSvg(snapshot) };
    },
  }));

  useEffect(() => {
    if (ready) onReady();
  }, [ready, onReady]);

  // Excalidraw can suppress the compatibility click just after a touch
  // gesture. Activate a released tool directly and consume the duplicate click.
  const toolbar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = toolbar.current!;
    const activate = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      const button = (event.target as Element).closest("button");
      if (!button || event.touches.length || !touch || !event.cancelable) return;
      if (!button.contains(document.elementFromPoint(touch.clientX, touch.clientY))) return;
      event.preventDefault();
      button.click();
    };
    el.addEventListener("touchend", activate, { passive: false });
    return () => el.removeEventListener("touchend", activate);
  }, []);

  useEffect(() => {
    if (!more && !palette) return;
    const close = (e:KeyboardEvent) => {
      if(e.key==="Escape") {e.preventDefault(); e.stopPropagation(); setMore(false); setPalette(false); focus();}
    };
    document.addEventListener("keydown",close,true);
    return ()=>document.removeEventListener("keydown",close,true);
  },[more,palette]);

  const fittedWidth = useRef(0);
  useEffect(() => {
    if (!expanded) setAdvanced(false);
    focus();
  }, [expanded, native]);

  const strokeVersion = useRef(0);
  const grow = () => {
    const a = api.current;
    if (!a || expanded || !a.getSceneElements().length || strokeVersion.current === hashElementsVersion(a.getSceneElements())) return;
    const { zoom, scrollY } = a.getAppState();
    const bottom = (getCommonBounds(a.getSceneElements())[3] + scrollY) * zoom.value;
    if (bottom > (host.current?.clientHeight ?? height) - 36) setHeight(Math.min(960, height + 144));
  };

  function zoomBy(factor:number) {
    const a=api.current;
    if (!a) return;
    const { zoom, scrollX, scrollY, width, height }=a.getAppState();
    const value=Math.min(8, Math.max(.1,zoom.value*factor)) as typeof zoom.value;
    const delta=(1/value-1/zoom.value)/2;
    a.updateScene({appState:{
      zoom:{value}, scrollX:scrollX+width*delta, scrollY:scrollY+height*delta,
    },captureUpdate:CaptureUpdateAction.NEVER});
    // After zooming in, a single finger can move between labels.
    if (factor>1 && tool==="selection") a.setActiveTool({type:"hand"});
    focus();
  }

  function stroke(strokeColor: string, strokeWidth: number) {
    const a = api.current;
    if (!a) return;
    const { selectedElementIds } = a.getAppState();
    a.updateScene({
      elements: a.getSceneElementsIncludingDeleted().map(el => selectedElementIds[el.id]
        ? newElementWith(el, { strokeColor, strokeWidth }) : el),
      appState: { currentItemStrokeColor: strokeColor, currentItemStrokeWidth: strokeWidth },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    focus();
  }

  // Route undo through the focused Excalidraw instance, keeping document history separate.
  function history(redo: boolean) {
    focus();
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {
      key: "z", code: "KeyZ", ctrlKey: true, metaKey: /Mac/.test(navigator.platform), shiftKey: redo, bubbles: true, cancelable: true,
    }));
  }

  return (
    <>
      <div ref={toolbar} className="drawing-tools" aria-hidden={!ready} role="toolbar" aria-label="Drawing tools" onMouseDown={e => e.preventDefault()}>
        {!native && <>
          {tools.slice(0,6).map(([type, label, Icon]) => (
            <button className={"pick-"+type} key={type} title={label} aria-label={label} aria-pressed={tool === type} onClick={() => {
              setMore(false); setPalette(false);
              api.current?.setActiveTool({ type });
              focus();
            }}><Icon size={17} /></button>
          ))}
          <span className="rule"/>
          <button title="Stroke color and width" aria-expanded={palette} onClick={() => {setMore(false); setPalette(!palette);}}>
            <i className="ink-dot" style={{ background: color }}/>
          </button>
          <button title="More drawing tools" aria-expanded={more} className={tools.slice(6).some(([t])=>t===tool)?"more-active":""}
            onClick={()=>{setPalette(false);setMore(!more);}}><Ellipsis size={17}/></button>
          {more && <div className="drawing-palette more-options">
            {expanded && <button className="phone-advanced" onClick={()=>{setMore(false);setAdvanced(true);}}><PanelsTopLeft size={16}/>All tools</button>}
            {tools.filter(([type],i)=>type==="ellipse" || i>=6).map(([type,label,Icon])=><button className={"more-"+type} key={type} aria-pressed={tool===type}
              onClick={()=>{api.current?.setActiveTool({type});setMore(false);focus();}}><Icon size={16}/>{label}</button>)}
            <button title="Fit drawing" onClick={()=>{fit();setMore(false);}}><Scan size={16}/>Fit drawing</button>
            <button title="Undo drawing" onClick={() => history(false)}><Undo2 size={16} />Undo drawing</button>
            <button title="Redo drawing" onClick={() => history(true)}><Redo2 size={16} />Redo drawing</button>
          </div>}
        </>}
        {expanded && <button className={native ? "advanced":"advanced full-tools"} title={native ? "Simple tools" : "All tools"} aria-pressed={native} onClick={() => { setMore(false); setAdvanced(!native); setPalette(false); }}>
          <PanelsTopLeft size={16}/><span>{native ? "Simple" : "All tools"}</span>
        </button>}
        <button title={expanded ? "Return to page" : "Expand drawing"} onClick={() => { setPalette(false); setMore(false); toggle(); }}>
          {expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
        </button>
        <button className="return-write" title="Back to writing" aria-label="Back to writing" onClick={write}>
          <CornerDownLeft size={15}/><span>To text</span>
        </button>
        {palette && <div className="drawing-palette">
          {colors.map((c,i) => <button key={c} aria-pressed={color === c} title={["Graphite","Teal","Blue","Red","Ochre","Violet"][i]} onClick={() => stroke(c,weight)}>
            <i className="ink-dot" style={{background:c}}/>
          </button>)}
          <span className="rule"/>
          {[1,2,4].map(w => <button key={w} title={`Stroke ${w}`} aria-pressed={weight === w} onClick={() => stroke(color,w)}>
            <i style={{height:w, width:15, background:"currentColor", borderRadius:3}}/>
          </button>)}
        </div>}
      </div>
      {expanded && ready && !native && <div className="sketch-zoom" onMouseDown={e=>e.preventDefault()}>
        <button title="Zoom out" onClick={()=>zoomBy(1/1.5)}><Minus size={16}/></button>
        <button title="Fit to screen" onClick={()=>{fit(); if(tool==="hand") api.current?.setActiveTool({type:"selection"});focus();}}><Scan size={16}/></button>
        <button title="Zoom in" onClick={()=>zoomBy(1.5)}><Plus size={16}/></button>
      </div>}
      <div aria-busy={!ready} className={`drawing-host${ready ? " drawing-paper" : ""}${native ? " native" : ""}`} ref={host}
        style={{ height: expanded ? undefined : existing.current ? "calc("+height+"px - var(--tools-size,52px))" : height }}
        onPointerDownCapture={() => {
          strokeVersion.current = hashElementsVersion(api.current?.getSceneElements() ?? []);
          setPalette(false); setMore(false);
        }}
        onTouchStartCapture={event => {
          // The Text tool already starts editing on pointerdown. A preceding
          // stroke can make this tap look like a double-tap, opening a second
          // label editor which steals focus from the first.
          if (event.touches.length === 1 && event.target instanceof HTMLCanvasElement &&
              (tool === "text" || host.current?.querySelector("textarea.excalidraw-wysiwyg"))) {
            event.stopPropagation();
          }
        }}
        onWheelCapture={e => {
          // Plain scrolling should carry the reader down the page, even over a sketch.
          if (!expanded && !e.ctrlKey && !e.metaKey && !e.shiftKey) e.stopPropagation();
        }}
        onMouseDown={e => { if (e.target instanceof HTMLCanvasElement) e.preventDefault(); }}
      >
        <Excalidraw
          autoFocus detectScroll handleKeyboardGlobally={false}
          excalidrawAPI={a => { api.current = a; }}
          onChange={(elements, state) => {
            if (state.isLoading || !state.width || !state.height) return;
            if (!ready) setReady(true);
            setTool(state.activeTool.type);
            const selected = elements.find(e => state.selectedElementIds[e.id]);
            setColor(selected?.strokeColor ?? state.currentItemStrokeColor);
            setWeight(selected?.strokeWidth ?? state.currentItemStrokeWidth);
            const version = hashElementsVersion(elements);
            if (previous.current !== null && version !== previous.current) changed();
            previous.current = version;
            if (state.width === fittedWidth.current) return;
            fittedWidth.current = state.width;
            fit(true);
          }}
          onPointerUp={grow}
          initialData={{
            elements: (scene?.elements ?? []) as never, files: (scene?.files ?? {}) as never,
            appState: {
              viewBackgroundColor: "transparent", currentItemStrokeColor: colors[0],
              activeTool: { type: scene ? "selection" : "freedraw", lastActiveTool: null, locked: false, customType: null },
            }, scrollToContent: !scene?.paper,
          }}
          UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false, changeViewBackgroundColor: false } }}
        />
      </div>
    </>
  );
}
