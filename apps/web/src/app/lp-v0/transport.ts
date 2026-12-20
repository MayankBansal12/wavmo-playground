import {useCallback,useEffect,useRef,useState,type RefObject} from "react";
import {navigating} from "./navigation";

import { cycle, editLength } from "./recording";
const threshold=1/3;
const approach=200;

export function useTransport(root:RefObject<HTMLElement|null>, prepared:boolean, live:boolean) {
  const [mounted,setMounted]=useState(false);
  const ready=mounted && prepared;
  const onReady=useCallback(()=>setMounted(true),[]);
  const elapsed=useRef(0);
  const [phase,setPhase]=useState<number|null>(null);

  useEffect(()=>{
    if(!ready || live)return;
    const node=root.current!;
    const media=matchMedia("(prefers-reduced-motion: reduce)");
    let frame=0;
    let previous=0;
    let rest=0;

    function present(){
      setPhase(Math.min(editLength, Math.floor(elapsed.current)));
    }
    function tick(now:number){
      rest=0;
      if(previous)elapsed.current=(elapsed.current+now-previous)%cycle;
      previous=now;
      present();
      // Between edits the card holds its last frame: sleep until the cycle
      // wraps instead of waking the main thread every frame for nothing.
      if(elapsed.current>=editLength){
        frame=-1;
        rest=window.setTimeout(()=>{frame=requestAnimationFrame(tick);},cycle-elapsed.current);
      }else frame=requestAnimationFrame(tick);
    }
    function stop(){
      // Count the time slept, so a pause between edits keeps the same clock.
      if(rest&&previous)elapsed.current=(elapsed.current+performance.now()-previous)%cycle;
      clearTimeout(rest);
      cancelAnimationFrame(frame);
      frame=previous=rest=0;
    }
    function sync(){
      const {top,bottom,height}=node.getBoundingClientRect();
      const near=bottom>=-approach && top<=innerHeight+approach;
      const visible=Math.min(bottom,innerHeight)-Math.max(0,top);
      if(!near || media.matches || document.hidden || visible<height*threshold || navigating()){
        stop();
        // A partially visible card keeps the exact same document and clock.
        // Prime it before entry, even when approaching from below.
        if(!near || media.matches)setPhase(null);
        else present();
      }else if(!frame){
        present();
        frame=requestAnimationFrame(tick);
      }
    }
    const observer=new IntersectionObserver(sync,{threshold:[0,threshold]});
    const nearby=new IntersectionObserver(sync,{rootMargin:approach+"px 0px"});
    observer.observe(node);
    nearby.observe(node);
    sync();
    media.addEventListener("change",sync);
    document.addEventListener("visibilitychange",sync);
    node.addEventListener("play-on-arrival",sync);
    window.addEventListener("navigation-settled",sync);
    return ()=>{
      stop();
      observer.disconnect();
      nearby.disconnect();
      media.removeEventListener("change",sync);
      document.removeEventListener("visibilitychange",sync);
      node.removeEventListener("play-on-arrival",sync);
      window.removeEventListener("navigation-settled",sync);
    };
  },[root,ready,live]);

  const resting=!ready || (!live && phase===null);
  return {time:live || phase===null ? editLength : phase, ready,onReady,resting};
}
