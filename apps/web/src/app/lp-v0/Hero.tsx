"use client";

import Image from "next/image";
import type { CSSProperties } from "react";
import desktopPreview from "./evening.json";
import mobilePreview from "./evening-phone.json";
import { goTo } from "./navigation";
import { Demo } from "./Demo";
import { Cast } from "./Cast";
import { Arrow, Wordmark } from "./Wordmark";
import wide from "./evening.webp";
import phone from "./evening-phone.webp";
import styles from "./hero.module.css";

function Plane() {
  return (
    <svg className={styles.plane} viewBox="0 0 105 66" aria-hidden="true">
      <path fill="#f9ebd7" d="m2 22 101-20-45 61-17-24Z"/>
      <path fill="#b0a9bd" d="m41 39-4 18 66-55Z"/>
      <path fill="#897f9d" d="m37 57 24-10L103 2Z"/>
      <path fill="#fffdf0" d="M2 22 103 2 29 34Z"/>
      <path fill="#fff9e5" d="m48 42 55-40-45 61Z"/>
      <path fill="#e3d7cd" d="m48 42 55-40-63 50Z"/>
      <path fill="none" d="M4 22 102 2 59 62M49 42 101 3" stroke="#fffef4" strokeWidth="1.6"/>
    </svg>
  );
}

export function Hero() {
  return (
    <section className={styles.hero} aria-labelledby="name">
      <picture style={{
        "--landscape": `url("${desktopPreview.preview}")`,
        "--portrait": `url("${mobilePreview.preview}")`,
      } as CSSProperties}>
        <source media="(max-width: 650px)" srcSet={phone.src} />
        <Image src={wide} alt="" unoptimized loading="eager" fetchPriority="high" />
      </picture>
      <Plane />
      <h1 id="name"><Wordmark /></h1>
      <p>an editor that makes you want to write</p>
      <p className={styles.detail}>words, maths, drawings and little models that run, on one page.</p>
      <div className={styles.actions}>
        <a className={styles.start} href="#your-turn" onClick={event=>{
          event.preventDefault();
          goTo("your-turn");
        }}>
          start writing <span><Arrow /></span>
        </a>
        <div className={styles.free}><span>free for individuals · assistant included</span><Demo/></div>
      </div>
      <Cast />
    </section>
  );
}
