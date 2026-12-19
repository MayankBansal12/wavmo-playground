import {useCallback,useEffect,useRef,useState,type RefObject} from "react";
import {navigating} from "./navigation";

const hold=2500;
const fade=400;
const threshold=1/3;
const approach=200;

export function useTransport(root:RefObject<HTMLElement|null>, duration:number, prepared:boolean, live:boolean) {
  const [mounted,setMounted]=useState(false);
  const ready=mounted && prepared;
  const onReady=useCallback(()=>setMounted(true),[]);
  const elapsed=useRef(0);
  const [phase,setPhase]=useState<number|null>(null);

  useEffect(()=>{
    if(!ready || live)return;
    const node=root.current!;
    const media=matchMedia("(prefers-reduced-motion: reduce)");
    const cycle=duration+hold+fade;
    let frame=0;
    let previous=0;

    function present(){
      // Keep the last live frame mounted throughout the hold.
      setPhase(elapsed.current>=duration && elapsed.current<duration+hold
        ? duration : Math.floor(elapsed.current));
    }
    function tick(now:number){
      if(previous)elapsed.current=(elapsed.current+now-previous)%cycle;
      previous=now;
      present();
      frame=requestAnimationFrame(tick);
    }
    function sync(){
      const {top,bottom,height}=node.getBoundingClientRect();
      const near=bottom>=-approach && top<=innerHeight+approach;
      const visible=Math.min(bottom,innerHeight)-Math.max(0,top);
      if(!near || media.matches || document.hidden || visible<height*threshold || navigating()){
        cancelAnimationFrame(frame);
        frame=previous=0;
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
      cancelAnimationFrame(frame);
      observer.disconnect();
      nearby.disconnect();
      media.removeEventListener("change",sync);
      document.removeEventListener("visibilitychange",sync);
      node.removeEventListener("play-on-arrival",sync);
      window.removeEventListener("navigation-settled",sync);
    };
  },[root,duration,ready,live]);

  const resting=!ready || (!live && phase===null);
  const transition=live || phase===null || phase<=duration ? null : phase-duration-hold;
  const time=live || resting ? duration : transition===null ? phase! : transition<fade/2 ? duration : 0;
  const opacity=transition===null ? 1 : Math.abs(Math.cos(Math.PI*transition/fade));
  return {time,ready,onReady,resting,opacity};
}
