"use client";

import { useRef } from "react";
import { X } from "lucide-react";
import styles from "./demo.module.css";

export function Demo() {
  const modal=useRef<HTMLDialogElement>(null);
  const video=useRef<HTMLVideoElement>(null);
  return <>
    <a className={styles.link} href="/lp-v0/demo.mp4" aria-haspopup="dialog" onClick={event=>{
      event.preventDefault();
      const player=video.current!;
      const phone=matchMedia("(max-width: 600px)").matches;
      const src=phone?"/lp-v0/demo-phone.mp4":"/lp-v0/demo.mp4";
      if(player.getAttribute("src")!==src){
        player.poster=phone?"/lp-v0/poster-phone.jpg":"/lp-v0/poster.jpg";
        player.src=src;
      }
      modal.current!.showModal();
      player.play().catch(()=>{});
    }}>▸ watch the 1-minute demo</a>
    <dialog ref={modal} aria-label="Watch Wavmo in action" className={styles.modal}
      onClick={e=>{if(e.target===e.currentTarget)e.currentTarget.close()}}
      onClose={()=>{video.current?.pause()}}>
      <button type="button" aria-label="Close demo" onClick={()=>modal.current!.close()}><X size={19}/></button>
      <video ref={video} muted controls playsInline preload="none"
        aria-label="Writing in Wavmo, with captions"/>
    </dialog>
  </>;
}
