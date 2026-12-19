"use client";

import dynamic from "next/dynamic";
import { memo, useCallback, useEffect, useRef, useState, type ReactNode, type CSSProperties } from "react";
import type { JSONContent } from "@tiptap/react";
import { Character } from "./Character";
import { Opinion } from "./Opinion";
import { canvasStart,clickOut,decide,draft,dragStart,dragEnd,runStart,frameAt,recordings,type Moment,type Note } from "./recording";
import { useTransport } from "./transport";
import styles from "./player.module.css";

const DrawingReplay=dynamic(()=>import("./DrawingReplay").catch(()=>()=>null),{ssr:false});
const WritingPage=memo(dynamic(()=>import("./WritingPage").catch(()=>()=>null),{ssr:false}));

function Notes({notes,time}:{notes:Note[];time:number}) {
  const active=notes.findLast(note=>note.at<=time);
  return <div className={styles.history}>
    {Array.from(new Set(notes.map(note=>note.line))).map(line=>
      <div key={line} data-line={line}>
        {notes.filter(note=>note.line===line).map(note=>
          <span key={note.at} data-orb={note.orb} data-past={time>=note.at && active!==note}
            hidden={time<note.at} style={{opacity:Math.min(1,Math.max(0,(time-note.at)/200))}}>
            <Character orb={note.orb}/>{note.label}
          </span>
        )}
      </div>
    )}
  </div>;
}

function positionAt(time:number) {
  const t=Math.min(1,Math.max(0,(time-dragStart)/(dragEnd-dragStart)));
  return t*t*(3-2*t);
}

export function Player({id,children}:{id:Moment;children:ReactNode}) {
  const recording=recordings[id];
  const {duration,notes}=recording;
  const root=useRef<HTMLDivElement>(null);
  const [live,setLive]=useState(false);
  const [warm,setWarm]=useState(false);
  const [canvasReady,setCanvasReady]=useState(false);
  const prepared=useCallback(()=>setCanvasReady(true),[]);
  const [painted,setPainted]=useState(false);
  const {time,ready,onReady,resting,opacity}=useTransport(root,duration,live || id!=="lamp" || (canvasReady && painted),live);
  useEffect(()=>{
    if(id!=="lamp")return;
    let idle=0;
    const frame=requestAnimationFrame(()=>{
      if(window.requestIdleCallback) idle=window.requestIdleCallback(()=>setWarm(true),{timeout:350});
      else setWarm(true);
    });
    return ()=>{
      cancelAnimationFrame(frame);
      if(idle)window.cancelIdleCallback(idle);
    };
  },[id]);
  const [restored,setRestored]=useState<JSONContent>();
  const key="wavmo.v4d."+id;
  const lamp=useRef<Window|null>(null);
  useEffect(()=>{
    if(!ready || !live || id==="opinion") return;
    const pane=root.current!.querySelector<HTMLElement>(".write-pane")!;
    const card=root.current!.querySelector<HTMLElement>("."+styles.card)!;
    const align=()=>card.style.setProperty("--offset",pane.scrollTop+"px");
    pane.addEventListener("scroll",align,{passive:true});
    align();
    return ()=>pane.removeEventListener("scroll",align);
  },[ready,live,id]);

  const save=useCallback((doc:JSONContent)=>{
    try {sessionStorage.setItem(key,JSON.stringify(doc));} catch {}
  },[key]);
  useEffect(()=>{
    try {
      const previous=JSON.parse(sessionStorage.getItem(key)||"null");
      if (previous?.type==="doc") {
        setRestored(previous);
        setLive(true);
      }
    } catch {}
  },[key]);

  useEffect(()=>{
    if(id!=="lamp") return;
    function receive(event:MessageEvent) {
      const win=root.current?.querySelector("iframe")?.contentWindow;
      if (!win || event.source!==win) return;
      if (event.data?.lampDrag) {
        // The iframe already owns the pointer and ignores any queued clock
        // messages once the visitor has grabbed the range input.
        setLive(true);
      } else if (event.data?.lampReady) {
        lamp.current=win;
        win.postMessage({lampPosition:1},"*");
        setPainted(true);
      }
    }
    window.addEventListener("message",receive);
    return ()=>window.removeEventListener("message",receive);
  },[id]);
  useEffect(()=>{
    if(!lamp.current)return;
    lamp.current.postMessage({lampPosition:positionAt(time),offer:live},"*");
  },[time,live]);
  const frame=frameAt(recording,time);
  const shortcut=time<canvasStart ? "/dr".slice(0,1+Math.floor(time/75)) :
    time>=6800 && time<runStart ? "html"+"/ht".slice(0,1+Math.floor((time-6800)/92)) : "";
  const sketch=id==="lamp" && time>=canvasStart && !live && !resting;
  const showModel=time>=runStart && painted;
  const mixing=id==="opinion" && time>=decide && time<decide+280 && !live && !resting;
  const tokens={
    "--paper-fade":opacity,
    "--draft":mixing?Math.max(0,1-(time-decide)/140):0,
    "--replacement":mixing?Math.max(0,(time-decide-100)/180):1,
  } as CSSProperties;

  return <div ref={root} className={styles.player} id={id+"-player"} data-id={id} data-time={time}
    data-live={live} data-resting={resting} data-ready={ready} style={tokens}>
    <div className={styles.card}>
      <div className={styles.sheet} data-mode={frame.mode} data-model={showModel}
        data-sketch={sketch?"canvas":time>=clickOut?"page":"hidden"} data-writing={time>=7000 && time<12600}>
        <div data-rest hidden={!resting}>{children}</div>
        <WritingPage frame={frame} live={live} ready={onReady} interactive={live || (id==="lamp" && showModel && !resting)}
          restored={restored} save={save} command={id==="lamp"?shortcut:undefined}/>
        {warm && !live && <DrawingReplay time={Math.min(clickOut,time)} prepared={prepared}/>}
        {mixing && <div className={styles.original}>{draft}</div>}
      </div>
      {id==="opinion" && <Opinion frame={frame} time={time} reduced={resting}/>}
      <Notes notes={notes} time={time} />
    </div>
    {!live && <button className={styles.try} disabled={!ready} onClick={()=>setLive(true)}>try it</button>}
  </div>;
}
