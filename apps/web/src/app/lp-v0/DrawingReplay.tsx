import { useLayoutEffect, useRef, useState } from "react";
import DrawingEditor, { type DrawingHandle } from "@/editor/blocks/DrawingEditor";
import desk from "./desk-scene.json";
import { clickOut, penRate, penStart } from "./recording";
import { strokes } from "./strokes";
import styles from "./drawing.module.css";

type Point = number[];
const noop = () => {};

// Travel at a constant speed along each polyline, including its corners.
function trace(points:Point[], fraction:number) {
  if (fraction >= 1) return points;
  const lengths = points.slice(1).map(([x,y],i)=>Math.hypot(x-points[i][0], y-points[i][1]));
  let left = lengths.reduce((a,b)=>a+b,0)*fraction;
  for (const [i,length] of lengths.entries()) {
    if (left <= length) {
      const tip = points[i].map((v,k)=>v+(points[i+1][k]-v)*left/length);
      return [...points.slice(0,i+1),tip];
    }
    left -= length;
  }
  return points;
}

function atTime(time:number,width:number) {
  const scale = width/638;
  const elements = [];
  for (const [index, at, duration] of strokes) {
    const f = Math.min(1, ((time-penStart)/penRate-at)/duration);
    if (f <= 0) break;
    const el = desk.scene.elements[index];
    const shape = {
      ...el, x:(el.x+2)*scale, y:el.y*scale, width:el.width*scale, height:el.height*scale,
      version:el.version + Math.round(f*1000), strokeWidth:el.strokeWidth*Math.max(.64,scale),
    };
    if (el.points) shape.points = trace(el.points,f).map(pt=>pt.map(c=>c*scale));
    if (el.fontSize && el.text) {
      shape.fontSize = el.fontSize*scale;
      shape.text = shape.originalText = el.text.slice(0,Math.ceil(f*el.text.length));
    }
    elements.push(shape);
  }
  return elements.sort((a,b)=>a.index.localeCompare(b.index,"en",{caseFirst:"upper"}));
}

export default function DrawingReplay({time,prepared}:{time:number;prepared:()=>void}) {
  const surface = useRef<HTMLDivElement>(null);
  const handle = useRef<DrawingHandle>(null);
  const [preparedWidth,setPreparedWidth] = useState(0);
  const [width,setWidth] = useState(0);
  const ready=width>0 && width===preparedWidth;
  useLayoutEffect(()=>{
    const element = surface.current!;
    const resize = () => setWidth(element.clientWidth);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => observer.disconnect();
  },[]);
  useLayoutEffect(()=>{
    if(!ready) return;
    // The first mark has been sent to the editor. Allow a full paint
    // before releasing the transport, even on a cold jump from the header.
    let raf=requestAnimationFrame(()=>{raf=requestAnimationFrame(prepared)});
    return ()=>cancelAnimationFrame(raf);
  },[ready,prepared]);
  useLayoutEffect(()=>{
    if (!ready || !handle.current) return;
    // addInk restores arbitrary Excalidraw elements, although its public
    // type describes just the pen strokes captured during editor startup.
    type Ink = Parameters<DrawingHandle["addInk"]>[0];
    handle.current.addInk(atTime(Math.max(time,penStart+75),width) as unknown as Ink);
  },[time,ready,width]);
  return <div className={styles.stage} data-done={time>=clickOut} inert>
    <div ref={surface} className="drawing-editor">
      {width>0 && <DrawingEditor key={width} ref={handle} onReady={()=>setPreparedWidth(width)}
        scene={null} expanded={false} toggle={noop} changed={noop} write={noop}
        initialHeight={Math.ceil(width*300/638)} />}
    </div>
  </div>;
}
