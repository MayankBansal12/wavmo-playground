import { useRef, type PointerEvent } from "react";
import type { ExcalidrawFreeDrawElement } from "@excalidraw/excalidraw/element/types";

type Point = ExcalidrawFreeDrawElement["points"][number];
export const graphite = "#252931";

// The drawing engine is lazy-loaded. Capture the first strokes as vectors
// synchronously, including gestures which straddle the import boundary.
export function FirstStroke({ink, release}: {
  ink: ExcalidrawFreeDrawElement[];
  release: () => void;
}) {
  const pointer = useRef<number | null>(null);
  const trace = useRef({points:[] as Point[], left:0, right:0, top:0, bottom:0});
  const point = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  const start = (event: PointerEvent<SVGSVGElement>) => {
    if (!event.isPrimary || event.button !== 0 || pointer.current !== null) return;
    event.preventDefault();
    const el = event.currentTarget;
    pointer.current = event.pointerId;
    el.setPointerCapture(event.pointerId);
    el.dataset.drawing = "true";
    const [x, y] = point(event);
    const id = crypto.getRandomValues(new Uint32Array(3)).join("-");
    trace.current = {points:[[0,0] as Point], left:0, right:0, top:0, bottom:0};
    ink.push({
      type:"freedraw", id, x, y, width:0, height:0, points:trace.current.points, pressures:[],
      simulatePressure:true, lastCommittedPoint:null, strokeColor:graphite, strokeWidth:2,
      backgroundColor:"transparent", fillStyle:"solid", strokeStyle:"solid", roundness:null,
      angle:0 as ExcalidrawFreeDrawElement["angle"], roughness:1, opacity:100, updated:Date.now(),
      seed:Math.floor(Math.random()*1e9), version:1, versionNonce:1, index:null,
      frameId:null, isDeleted:false, groupIds:[], boundElements:null, link:null, locked:false,
    });
    const line = document.createElementNS(el.namespaceURI, "polyline");
    line.setAttribute("points", x + "," + y);
    el.appendChild(line);
  };
  const move = (event: PointerEvent<SVGSVGElement>) => {
    if (pointer.current !== event.pointerId) return;
    const [x, y] = point(event);
    const last = ink[ink.length - 1];
    const dx = x - last.x, dy = y - last.y;
    const stroke = trace.current;
    stroke.points.push([dx,dy] as Point);
    stroke.left = Math.min(stroke.left,dx);
    stroke.right = Math.max(stroke.right,dx);
    stroke.top = Math.min(stroke.top,dy);
    stroke.bottom = Math.max(stroke.bottom,dy);
    ink[ink.length - 1] = {...last, width:stroke.right-stroke.left, height:stroke.bottom-stroke.top};
    const line = event.currentTarget.lastElementChild as SVGPolylineElement;
    const next = event.currentTarget.createSVGPoint();
    next.x = x;
    next.y = y;
    line.points.appendItem(next);
  };
  const finish = (event: PointerEvent<SVGSVGElement>) => {
    if (event.pointerId !== pointer.current) return;
    pointer.current = null;
    delete event.currentTarget.dataset.drawing;
    release();
  };
  return <svg className="first-stroke" aria-label="Draw" fill="none" stroke={graphite} strokeWidth="5"
    strokeLinecap="round" strokeLinejoin="round" onPointerDown={start} onPointerMove={move}
    onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}/>;
}
