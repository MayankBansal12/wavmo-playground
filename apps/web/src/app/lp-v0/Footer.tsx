"use client";

import Image from "next/image";
import { goTo } from "./navigation";
import { Character } from "./Character";
import { Arrow, Wordmark } from "./Wordmark";
import pool from "./pool.webp";
import styles from "./footer.module.css";

export function Footer(){
  return <footer className={styles.footer}>
    <Wordmark/>
    <p>write something you'd want to read again.</p>
    <a href="#your-turn" onClick={e=>{e.preventDefault();goTo("your-turn")}}>
      start writing <span><Arrow/></span>
    </a>
    <div className={styles.pair} aria-hidden="true">
      <Character/>
      <div><Image alt="" src={pool} unoptimized/><Character orb/></div>
    </div>
    <small>© 2026 wavmo · free for individuals · assistant included</small>
  </footer>;
}
