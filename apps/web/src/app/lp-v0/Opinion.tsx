import { Character } from "./Character";
import { question, answer } from "./recording";
import styles from "./opinion.module.css";

export function Opinion() {
  return <aside className={styles.panel} aria-label="Assistant">
    <div><Character />you</div>
    <p>{question}</p>
    <div><Character orb />wavmo</div>
    <p>{answer}</p>
  </aside>;
}
