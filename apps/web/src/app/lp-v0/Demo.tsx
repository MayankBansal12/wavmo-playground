"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Pause, Play, X } from "lucide-react";
import { films, startFilm } from "./film";
import styles from "./demo.module.css";

const cues: [number,string][] = [
  [0,"Start with a note."],
  [7.167,"Type /drawing to sketch right on the page."],
  [18.1,"Type /html and paste in a working model."],
  [22.267,"Move the lamp. Watch the light on the page."],
  [27.167,"Type $$ to write the equation."],
  [34.033,"Write down what changed."],
  [38.833,"Select the passage and ask for a shorter version."],
  [46.233,"The suggestion stays on the side.  ·  Example reply"],
  [49.433,"Take one sentence. Keep the ending yours."],
];

export function Demo() {
  const modal=useRef<HTMLDialogElement>(null);
  const video=useRef<HTMLVideoElement>(null);
  const [playing,setPlaying]=useState(false);
  const [duration,setDuration]=useState(59);
  const [elapsed,setElapsed]=useState(0);
  // Asked to play but no frame moving yet: show the buffering ring.
  const [waiting,setWaiting]=useState(false);
  const link=useRef<HTMLAnchorElement>(null);
  // Until now the page's early handler (pen.ts) opened the film. From here
  // on this does, and picks up wherever that left it.
  useEffect(()=>{
    link.current!.dataset.live="true";
    const player=video.current!;
    if(player.readyState>=1)setDuration(player.duration);
    if(!player.paused){setPlaying(true);setWaiting(player.readyState<3);}
  },[]);
  function toggle() {
    const player=video.current!;
    if(player.paused)player.play().catch(()=>{});
    else player.pause();
  }

  return <>
    <a ref={link} className={styles.link} href={films.wide} aria-haspopup="dialog" onClick={event=>{
      event.preventDefault();
      const player=video.current!;
      const phone=matchMedia("(max-width: 650px)").matches;
      modal.current!.dataset.phone=String(phone);
      modal.current!.showModal();
      setWaiting(player.readyState<3);
      startFilm(player,films,phone).catch(()=>setWaiting(false));
    }}>▸ watch the 1-minute demo</a>
    <dialog ref={modal} aria-label="Watch Inkwrite in action" className={styles.modal}
      onClick={e=>{if(e.target===e.currentTarget)e.currentTarget.close()}}
      onClose={()=>video.current?.pause()}>
      <button className={styles.close} type="button" aria-label="Close demo" onClick={()=>modal.current!.close()}><X size={19}/></button>
      <div className={styles.bar}>
        <button type="button" aria-label={playing?"Pause":"Play"} onClick={toggle}>
          {playing?<Pause size={18}/>:<Play size={18}/>}
        </button>
        <span>{cues.findLast(([at])=>elapsed>=at)?.[1]}</span>
        <input aria-label="Seek" type="range" min="0" max={duration} value={elapsed} step=".01"
          style={{"--progress":elapsed/duration*100+"%"} as CSSProperties}
          onChange={event=>{
            const value=event.currentTarget.valueAsNumber;
            video.current!.currentTime=value;
            setElapsed(value);
          }}/>
      </div>
      <div className={styles.film} data-waiting={waiting||undefined}>
        <video ref={video} muted playsInline preload="metadata" onClick={toggle}
          onPlaying={()=>{setPlaying(true);setWaiting(false);}}
          onWaiting={()=>setWaiting(true)} onStalled={event=>{if(!event.currentTarget.paused)setWaiting(true);}}
          onPause={()=>{setPlaying(false);setWaiting(false);}} onLoadedMetadata={event=>setDuration(event.currentTarget.duration)}
          onTimeUpdate={event=>setElapsed(event.currentTarget.currentTime)}
          aria-label="Writing in Inkwrite, with captions"/>
      </div>
    </dialog>
  </>;
}
