"use client";

import { useEffect, useState } from "react";
import { goTo } from "./navigation";
import { Wordmark, Arrow } from "./Wordmark";
import styles from "./header.module.css";

export function Header() {
  const [position,setPosition]=useState<"hero"|"shown"|"leaving"|"draft">("hero");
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
      <a href="#top" onClick={e=>{e.preventDefault();goTo("top")}} aria-label="wavmo home"><Wordmark/></a>
      <a href="#your-turn" onClick={e=>{e.preventDefault();goTo("your-turn")}}>start writing <Arrow/></a>
    </header>
  );
}
