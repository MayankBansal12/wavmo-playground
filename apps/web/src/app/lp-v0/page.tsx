import type { Metadata } from "next";
import { Header } from "./Header";
import { Hero } from "./Hero";
import { RestingPage } from "./RestingPage";
import { Player } from "./Player";
import { Ending } from "./Ending";
import { Ambient } from "./Ambient";
import { Entrances } from "./Entrances";
import moment from "./moment.module.css";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "wavmo — an editor that makes you want to write",
  description: "One page holds your words, maths, drawings, code and small models that actually run.",
};

export default function LandingPage() {
  return (
    <div className={styles.page} id="top" suppressHydrationWarning>
      {/* Before first paint: skip the wordmark's dissolve if this session has
          seen it, and hold each band on its preview until its painting decodes. */}
      <script dangerouslySetInnerHTML={{__html:'try{var t=document.currentScript.parentNode;t.setAttribute("data-painting","");sessionStorage.getItem("wavmo.dissolved")&&t.setAttribute("data-dissolved","")}catch(e){}'}} />
      <Header />
      <Entrances />
      <main>
        <Hero />
        <section className={moment.moment} id="lamp" suppressHydrationWarning>
          <Ambient band="late" />
          <h2>a sketch, then a working model</h2>
          <p>Some things are quicker to draw than to explain. Some are quicker to try than to draw.</p>
          <p>Type /drawing and sketch the problem right in the line. Type /html and paste in a small model. It runs inside the page, and anyone you share it with can drag it too.</p>
          <Player id="lamp"><RestingPage id="lamp" /></Player>
        </section>
        <section className={moment.moment} id="equation" suppressHydrationWarning>
          <Ambient band="pool" lampOn />
          <h2>maths without menus</h2>
          <p>Halfway through a sentence you need the maths. Type two dollar signs and keep going.</p>
          <Player id="equation"><RestingPage id="equation" /></Player>
        </section>
        <section className={moment.moment} id="opinion" suppressHydrationWarning>
          <Ambient band="evening" />
          <h2>a second opinion</h2>
          <p>The paragraph is too long and you know it. Ask on the side. Nothing on your page changes until you decide.</p>
          <Player id="opinion"><RestingPage id="opinion" /></Player>
        </section>
      </main>
      <Ending />
      {/* Decode each band's painting (whichever the media query chose), then let it fade in. */}
      <script dangerouslySetInnerHTML={{__html:'document.querySelectorAll("#top section[id]").forEach(function(s){var m=/url\\("?([^")]+)/.exec(getComputedStyle(s,"::before").backgroundImage),d=function(){s.setAttribute("data-painted","")};if(!m)return d();var i=new Image();i.src=m[1];i.decode().then(d,d)})'}} />
    </div>
  );
}
