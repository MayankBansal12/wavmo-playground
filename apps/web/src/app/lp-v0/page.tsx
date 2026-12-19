import type { Metadata } from "next";
import { Header } from "./Header";
import { Hero } from "./Hero";
import { Introduction } from "./Introduction";
import { RestingPage } from "./RestingPage";
import { Player } from "./Player";
import { Ending } from "./Ending";
import moment from "./moment.module.css";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "wavmo — an editor that makes you want to write",
  description: "One page holds your words, maths, drawings, code and small models that actually run.",
};

export default function LandingPage() {
  return (
    <div className={styles.page} id="top">
      <Header />
      <main>
        <Hero />
        <Introduction />
        <section className={moment.moment} id="lamp">
          <h2>a sketch, then a working model</h2>
          <p>Some things are quicker to draw than to explain. Some are quicker to try than to draw.</p>
          <p>Type /drawing and sketch the problem right in the line. Type /html and paste in a small model. It runs inside the page, and anyone you share it with can drag it too.</p>
          <Player id="lamp"><RestingPage id="lamp" /></Player>
          <p className={moment.caption}>Drawn in the note. The model runs in it too.</p>
        </section>
        <section className={moment.moment} id="equation">
          <h2>maths without menus</h2>
          <p>Halfway through a sentence you need the maths. Type two dollar signs and keep going.</p>
          <Player id="equation"><RestingPage id="equation" /></Player>
          <p className={moment.caption}>Two shortcuts, zero menus.</p>
        </section>
        <section className={moment.moment} id="opinion">
          <h2>a second opinion</h2>
          <p>The paragraph is too long and you know it. Ask on the side. Nothing on your page changes until you decide.</p>
          <Player id="opinion"><RestingPage id="opinion" /></Player>
          <p className={moment.caption}>Help on the side. Your words stay yours.</p>
        </section>
      </main>
      <Ending />
    </div>
  );
}
