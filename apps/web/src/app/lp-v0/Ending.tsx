"use client";

import { Arrow } from "./Wordmark";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Editor as Instance } from "@tiptap/react";
import { Footer } from "./Footer";
import player from "./player.module.css";
import Image from "next/image";
import { Character } from "./Character";
import pool from "./pool.webp";
import { Ambient } from "./Ambient";
import { useGaze } from "./gaze";
import { soon } from "./soon";
import styles from "./ending.module.css";
import turn from "./turn.module.css";
import moment from "./moment.module.css";
import { starterLabels, starterNames } from "./starters";

function Takeaway(){
  // The server's plain field stays mounted, live and focused, until the
  // editor has taken over from it (Takeaway.tsx), including text entered
  // before hydration. Until then the page's inline script keeps every key
  // meant for the draft (pen.ts).
  const field=useRef<HTMLTextAreaElement>(null);
  const instance=useRef<Instance|null>(null);
  const [loaded,setLoaded]=useState<typeof import("./Takeaway")>();
  const [live,setLive]=useState(false);
  const takeOver=useCallback(()=>flushSync(()=>setLive(true)),[]);
  useEffect(()=>{
    const input=field.current!;
    const target=document.getElementById("your-turn")!;
    const focus=()=>{ if(input.isConnected)input.focus({preventScroll:true}); };
    target.addEventListener("take-pen",focus);
    let active=true;
    // A way to start chosen before the editor is here (pen.ts) loads it now.
    const chosen=()=>start();
    // The editor loads after the page, once near or idle, or at once when
    // someone starts writing in the plain field.
    const start=()=>{
      cancel();
      input.removeEventListener("focus",start);
      import("./Takeaway").then(module=>{
        if(active)setLoaded(module);
      }).catch(()=>{ /* Keep the draft accessible if the chunk failed. */ });
    };
    const cancel=soon(target,start);
    input.addEventListener("focus",start);
    target.addEventListener("starter-pending",chosen);
    if(document.activeElement===input||input.value||window.__pen?.starter)start();
    return ()=>{
      active=false;
      cancel();
      input.removeEventListener("focus",start);
      target.removeEventListener("starter-pending",chosen);
      target.removeEventListener("take-pen",focus);
    };
  },[]);
  return <>
    <div className={`${player.sheet} ${turn.page}`}>
      {!live && <textarea ref={field} className={turn.initial} aria-label="Your draft" placeholder="Start with anything…"/>}
      {loaded && <loaded.Draft field={field} instance={instance} shown={live} takeOver={takeOver}/>}
    </div>
    {loaded && live ? <loaded.Open instance={instance}/> : <button className={turn.open} disabled>open in wavmo <Arrow/></button>}
  </>;
}

function Pair() {
  const pair=useRef<HTMLDivElement>(null);
  useGaze(pair);
  return <div ref={pair} className={styles.pair} aria-hidden="true">
    <Character />
    <div><Image alt="" src={pool} unoptimized /><Character orb /></div>
  </div>;
}
export function Ending() {
  return <>
    <section id="why" className={moment.moment} suppressHydrationWarning>
      <Ambient band="note" />
      <h2>why we made this</h2>
      <div className={styles.note}>
        <p>I love writing, but I haven't been writing much lately. When I open editor online I found myself staring at the blank page and that made me want to write less.</p>
        <p>I could never really find an editor that made me want to write more so built my own.</p>
        <p>If you feel the need to brain dump your thoughts or write a big research paper or a work document - Wavmo could be a place to start.</p>
        <p>— Mayank</p>
      </div>
    </section>
    <section id="your-turn" className={moment.moment} suppressHydrationWarning>
      <Ambient band="turn" />
      <h2>your turn</h2>
      <p>This page is a real editor. Write something, then take it with you.</p>
      {/* Round 11. Quiet choices; the page's inline script and the editor
          handle them (pen.ts, Takeaway.tsx), so they work from first paint. */}
      <p className={turn.starters}>Or start from {starterNames.map((name,i)=><span key={name}>
        <button type="button" data-start={name} aria-pressed="false" suppressHydrationWarning>{starterLabels[name]}</button>
        {i===0?", ":i===1?" or ":"."}
      </span>)}</p>
      <div className={turn.turn}><Pair /><Takeaway /></div>
    </section>
    <Footer/>
  </>;
}
