"use client";

import { useEffect, useState } from "react";
import { containMenus } from "./menu";
import { goTo } from "./navigation";
import { Ink } from "@/components/Ink";
import { Wordmark, Arrow } from "./Wordmark";
import styles from "./header.module.css";

export function Header() {
  const [position,setPosition]=useState<"hero"|"shown"|"leaving"|"draft">("hero");
  useEffect(containMenus,[]);
  // Browsers also match :focus-visible after a mouse click in editable text.
  useEffect(()=>{
    const page=document.getElementById("top")!;
    const keyboard=(e:KeyboardEvent)=>{if(e.key==="Tab")page.dataset.keyboard="true";};
    const pointer=()=>{delete page.dataset.keyboard;};
    document.addEventListener("keydown",keyboard,true);
    document.addEventListener("pointerdown",pointer,true);
    return ()=>{
      document.removeEventListener("keydown",keyboard,true);
      document.removeEventListener("pointerdown",pointer,true);
    };
  },[]);
  const shown=position==="shown";
  useEffect(()=>{
    const hero=document.querySelector('main > section')!;
    const turn=document.getElementById("your-turn")!;
    function update(){
      const top=turn.getBoundingClientRect().top;
      setPosition(hero.getBoundingClientRect().bottom>0?"hero":
        top>innerHeight*.4?"shown":top>58?"leaving":"draft");
    }
    update();
    window.addEventListener("scroll",update,{passive:true});
    window.addEventListener("resize",update);
    return ()=>{
      window.removeEventListener("scroll",update);
      window.removeEventListener("resize",update);
    };
  },[]);
  return (
    <header className={styles.header} data-shown={shown} data-position={position} inert={!shown}>
      <a href="#top" onClick={e=>{e.preventDefault();goTo("top")}} aria-label="inkwrite home"><Ink size={24}/><Wordmark solid/></a>
      <a href={process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI ? "/docs" : "/playground"}>start writing <Arrow/></a>
    </header>
  );
}
