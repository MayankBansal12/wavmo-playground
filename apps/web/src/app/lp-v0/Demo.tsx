"use client";

import { useRef, useState, type CSSProperties } from "react";
import { Pause, Play, X } from "lucide-react";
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
  function toggle() {
    const player=video.current!;
    if(player.paused)player.play().catch(()=>{});
    else player.pause();
  }

  return <>
    <a className={styles.link} href="/lp-v0/demo.mp4" aria-haspopup="dialog" onClick={event=>{
      event.preventDefault();
      const player=video.current!;
      const phone=matchMedia("(max-width: 650px)").matches;
      const src=phone?"/lp-v0/demo-phone.mp4":"/lp-v0/demo.mp4";
      if(player.getAttribute("src")!==src){
        player.poster=phone?"/lp-v0/poster-phone.jpg":"/lp-v0/poster.jpg";
        player.src=src;
      }
      modal.current!.dataset.phone=String(phone);
      modal.current!.showModal();
      player.play().catch(()=>{});
    }}>▸ watch the 1-minute demo</a>
    <dialog ref={modal} aria-label="Watch Wavmo in action" className={styles.modal}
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
      <div className={styles.film}>
        <video ref={video} muted playsInline preload="none" onClick={toggle} onPlaying={()=>setPlaying(true)}
          onPause={()=>setPlaying(false)} onLoadedMetadata={event=>setDuration(event.currentTarget.duration)}
          onTimeUpdate={event=>setElapsed(event.currentTarget.currentTime)}
          aria-label="Writing in Wavmo, with captions"/>
      </div>
    </dialog>
  </>;
}
