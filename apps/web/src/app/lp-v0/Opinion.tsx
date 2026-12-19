import type { CSSProperties } from "react";
import { Character } from "./Character";
import { suggest, type Frame } from "./recording";
import styles from "./opinion.module.css";

export function Opinion({frame,time,reduced}:{frame:Frame;time:number;reduced:boolean}) {
  const reveal = reduced ? 1 : Math.min(1, Math.max(0,(time-suggest)/260));
  return <aside className={styles.panel} aria-label="Assistant">
    <div><Character />you</div>
    <p>{frame.question}</p>
    <div><Character orb />wavmo</div>
    <p style={{"--show":reveal} as CSSProperties}>{frame.answer}</p>
  </aside>;
}
