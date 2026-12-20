"use client";

import { Arrow } from "./Wordmark";
import { useEffect, useRef, useState } from "react";
import { Footer } from "./Footer";
import player from "./player.module.css";
import Image from "next/image";
import { Character } from "./Character";
import pool from "./pool.webp";
import { Ambient } from "./Ambient";
import { useGaze } from "./gaze";
import styles from "./ending.module.css";
import turn from "./turn.module.css";
import moment from "./moment.module.css";

function Takeaway(){
  // Keep the server textarea mounted until we can pass its current value
  // and focus to the editor, including text entered before hydration.
  const field=useRef<HTMLTextAreaElement>(null);
  const [loaded,setLoaded]=useState<{
    Editor:typeof import("./Takeaway").default;
    text:string;
    focused:boolean;
  }>();
  useEffect(()=>{
    const input=field.current!;
    const target=document.getElementById("your-turn")!;
    const focus=()=>input.focus({preventScroll:true});
    target.addEventListener("take-pen",focus);
    let active=true;
    import("./Takeaway").then(({default:Editor})=>{
      if(active)setLoaded({Editor,text:input.value,focused:document.activeElement===input});
    }).catch(()=>{ /* Keep the draft accessible if the chunk failed. */ });
    return ()=>{
      active=false;
      target.removeEventListener("take-pen",focus);
    };
  },[]);
  if(loaded)return <loaded.Editor early={loaded.text} focused={loaded.focused}/>;
  return <>
    <div className={player.sheet}>
      <textarea ref={field} className={turn.initial} aria-label="Your draft" placeholder="Start with anything…"/>
    </div>
    <button className={turn.open} disabled>open in wavmo <Arrow/></button>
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
      <div className={turn.turn}><Pair /><Takeaway /></div>
    </section>
    <Footer/>
  </>;
}
