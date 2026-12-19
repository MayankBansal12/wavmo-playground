import { Character } from "./Character";
import styles from "./intro.module.css";

export function Introduction() {
  return <p className={styles.intro} id="how-it-feels">Ink <Character /> is you. Marigold <Character orb /> is Wavmo.</p>;
}
