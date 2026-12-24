"use client";

import dynamic from "next/dynamic";
import { memo, useCallback, useEffect, useRef, useState, type ReactNode, type CSSProperties } from "react";
import type { Editor as Instance, JSONContent } from "@tiptap/react";
import { Ink } from "@/components/Ink";
import { PenLine } from "lucide-react";
import { Opinion } from "./Opinion";
import { decision, draft, pages, type Moment } from "./recording";
import { useTransport } from "./transport";
import { soon } from "./soon";
import styles from "./player.module.css";

const WritingPage=memo(dynamic(()=>import("./WritingPage").catch(()=>()=>null),{ssr:false}));
const ramp=(t:number,start:number,length:number)=>Math.max(0,Math.min(1,(t-start)/length));

// A shared boundary gives the outgoing layer its full 150 ms before
// the incoming layer starts its 200 ms fade, even after a skipped frame.
function replay(time:number, start:number, finish:number) {
  return {
    original:1-ramp(time,start,150)+ramp(time,finish+150,200),
    temporary:ramp(time,start+150,200)-ramp(time,finish,150),
  };
}

function positionAt(time:number) {
  return Math.cos(Math.PI*ramp(time,950,2200))**2;
}

type Note = { label:string; assistant:boolean; at:number; line:1|2 };
const history:Record<Moment,Note[]> = {
  lamp:[
    {label:"drew the desk", assistant:false, at:0, line:1},
    {label:"model inserted", assistant:true, at:950, line:2},
  ],
  equation:[
    {label:"typed $$", assistant:false, at:0, line:1},
    {label:"→ maths", assistant:true, at:1410, line:1},
    {label:"typed [ ]", assistant:false, at:1910, line:2},
    {label:"→ task", assistant:true, at:2520, line:2},
  ],
  opinion:[
    {label:"suggested", assistant:true, at:0, line:1},
    {label:"kept my ending", assistant:false, at:1800, line:2},
  ],
};

function Marks({id,time}:{id:Moment;time:number}) {
  const change=id==="lamp"?1720:id==="equation"?1170:1600;
  const nextLine={lamp:950,equation:2060,opinion:1850}[id];
  const travel=1-ramp(time,60,300)+ramp(time,nextLine,300);
  const glow=ramp(time,change-80,160)-ramp(time,change+480,240)+
    (id==="equation"?ramp(time,2260,120)-ramp(time,2800,260):0);
  const tip=ramp(time,90,660);
  return <div aria-hidden className={styles.marks} style={{
    "--line-position":travel*travel*(3-2*travel),"--light":glow,
  } as CSSProperties}>
    {[1,2].map(line=><div key={line} className={styles.notes} data-line={line}>
      {history[id].filter(note=>note.line===line).map(note=>
        <span key={note.label} data-assistant={note.assistant}
          data-current={note===history[id].findLast(item=>item.at<=time)}>
          {note.assistant ? <Ink size={14}/> : <PenLine size={12}/>}{note.label}
        </span>)}
    </div>)}
    {id==="opinion" && time>1860 && time<3000 &&
      <b className={styles.pen} style={{opacity:ramp(time,1860,170)-ramp(time,2770,230)}}><PenLine size={14}/></b>}
    <b className={styles.marker}><Ink size={16}/></b>
    <i className={styles.light}/>
    {id==="lamp" && time<980 && <svg className={styles.reink} viewBox="0 0 638 299.465"
      style={{opacity:ramp(time,0,90)-ramp(time,750,230)}}>
      <path d="M128 139C111 183 97 228 87 256C117 253 149 254 220 253C206 217 194 181 178 139L128 139"
        fill="none" stroke="var(--ink)" strokeWidth="2.6" pathLength="1" strokeDasharray={tip+" 1"}/>
      <g transform={`translate(${151+tip*3} ${144+tip*92})`}>
        <path d={`M0 0v${-tip*92}`} stroke="var(--ink)" strokeWidth="2" strokeDasharray="8 9"/>
      </g>
    </svg>}
  </div>;
}

export function Player({id,children}:{id:Moment;children:ReactNode}) {
  const root=useRef<HTMLDivElement>(null);
  const [live,setLive]=useState(false);
  const [painted,setPainted]=useState(false);
  const {time,ready,onReady,resting}=useTransport(root,live || id!=="lamp" || painted,live);
  const [restored,setRestored]=useState<JSONContent>();
  // The opinion card's editor, for its decision (Opinion.tsx).
  const [editor,setEditor]=useState<Instance>();
  // The editor (and KaTeX) loads after the page, once near or idle; until
  // then the resting HTML stands in. A restored draft needs it at once.
  const [wanted,setWanted]=useState(false);
  useEffect(()=>soon(root.current!,()=>setWanted(true)),[]);
  const key="wavmo.v4d."+id;
  const lamp=useRef<Window|null>(null);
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
  // Read line positions from the real editor so a wrap or font change also
  // moves the corresponding note, pool and marker.
  useEffect(()=>{
    if(!ready || live)return;
    const player=root.current!;
    const selectors={
      lamp:[".drawing-node","iframe"],
      equation:[".math-render","li label"],
      opinion:[".prose p:first-child",".prose p:last-child"],
    }[id];
    const lines=selectors.map(q=>player.querySelector<HTMLElement>(".app "+q));
    const observer=new ResizeObserver(()=>{
      const y=player.getBoundingClientRect().top;
      lines.forEach((line,i)=>{
        if(!line)return;
        const rect=line.getBoundingClientRect();
        if(id==="opinion" && i===1){
          const range=document.createRange();
          range.selectNodeContents(line);
          player.style.setProperty("--pen-x",range.getBoundingClientRect().right-player.getBoundingClientRect().left+3+"px");
        }
        const offset=id==="opinion" ? 13 : rect.height/2;
        player.style.setProperty(i?"--second":"--first",rect.top-y+offset+"px");
      });
    });
    lines.forEach(line=>{if(line)observer.observe(line);});
    return ()=>observer.disconnect();
  },[ready,live,id]);

  const revision=replay(time,0,1450);
  const formula=replay(time,80,1260);
  const task=replay(time,1760,2370);
  const effects={
    "--draft":revision.temporary, "--accepted":revision.original,
    "--source":formula.temporary, "--render":formula.original,
    "--brackets":task.temporary, "--check":task.original,
  } as CSSProperties;
  return <div ref={root} className={styles.player} id={id+"-player"} data-id={id} data-time={time}
    data-live={live} data-resting={resting} data-ready={ready}>
    <div className={styles.card}>
      <div className={styles.sheet} style={effects}>
        {/* Keep the model under the sandbox when Chrome culls an offscreen iframe. */}
        <div data-rest hidden={!resting && (id!=="lamp" || live)} aria-hidden={!resting}>{children}</div>
        {(wanted || live) && <WritingPage key={restored?"restored":"original"} doc={pages[id]} live={live} ready={onReady}
          interactive={live || (id==="lamp" && !resting)} restored={restored} save={save}
          liveDoc={id==="opinion"?decision:undefined} onEditor={id==="opinion"?setEditor:undefined}/>}
        {id==="equation" && formula.temporary>0 && <code aria-hidden className={styles.source}>{"$$ "+pages.equation.content![2].attrs!.latex+" $$"}</code>}
        {id==="opinion" && revision.temporary>0 && <div aria-hidden className={styles.draft}>{draft}</div>}
      </div>
      {id==="opinion" && <Opinion editor={live?editor:undefined}/>}
    </div>
    {!live && <Marks id={id} time={time}/>}
    {!live && <button className={styles.try} disabled={!ready} onClick={()=>setLive(true)}>try it</button>}
  </div>;
}
