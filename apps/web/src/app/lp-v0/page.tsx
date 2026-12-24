import type { Metadata } from "next";
import { RestingPage } from "./RestingPage";
// Each client island in its own chunk (Islands.tsx), each inside a Guard from
// a module of its own (Guard.tsx), so a failed island chunk is caught outside it.
import { Header, Hero, Player, Ending, Ambient, Entrances } from "./Islands";
import { Guard, InlineFonts } from "./Guard";
import { firstScript, penScript } from "./pen";
// The islands' styles, imported here too so they ship in the page's own
// stylesheet: one render-blocking request instead of one per island chunk,
// which on a slow connection each wait their turn for a socket.
import "./header.module.css";
import "./hero.module.css";
import "./demo.module.css";
import "./footer.module.css";
import "./player.module.css";
import "./opinion.module.css";
import "./ambient.module.css";
import "./turn.module.css";
import "./ending.module.css";
import "./rest.module.css";
import moment from "./moment.module.css";
import styles from "./page.module.css";

const title = "inkwrite — an editor that makes you want to write";
const description = "One page holds your words, maths, drawings, code and small models that actually run.";
// Round 11. The preview image is opengraph-image.jpg and twitter-image.jpg
// beside this page (Next's file convention, so the URL is absolute on the
// deployed domain), composed by lp-v0/assets/share/share.cjs.
export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, type: "website", siteName: "inkwrite" },
  twitter: { card: "summary_large_image", title, description },
};

// Loads the inline DM Sans and Lora (InlineFonts), the last face declared for
// each family. document.fonts.load("16px Lora") would also fetch the shared
// font files that fonts.css declares under the same names.
const loadFaces = 'var g={};document.fonts.forEach(function(f){if(f.family=="DM Sans"||f.family=="Lora")g[f.family]=f});for(var k in g)g[k].load().catch(function(){})';

export default function LandingPage() {
  return (
    <div className={styles.page} id="top" suppressHydrationWarning>
      <InlineFonts />
      {/* Data-URI faces still load asynchronously on first use, a few tasks
          behind, so without this the first frame sets the hero in a fallback
          and then shifts. On a slow connection the async module starts them
          as soon as they are parsed, seconds before the stylesheets arrive. On
          a fast one with a slow processor the module can run late, so the
          classic script (which waits for the stylesheets) starts them before
          the header and hero are even parsed. */}
      <script type="module" async dangerouslySetInnerHTML={{__html:loadFaces}} />
      <script dangerouslySetInnerHTML={{__html:loadFaces}} />
      {/* After the faces have started loading (a classic script waits for the
          stylesheets, so one before InlineFonts would hold the faces back and
          the hero's first frame would be set in a fallback), but before the
          header and hero: the first-frame marks, and a decorative image that
          fails is hidden (pen.ts). */}
      <script dangerouslySetInnerHTML={{__html:firstScript}} />
      <Guard find="#top > header"><Header /></Guard>
      <Guard find=""><Entrances /></Guard>
      <main>
        <Guard find='main > section[aria-labelledby="name"]'><Hero /></Guard>
        {/* A classic inline script waits for the stylesheets and holds the
            parser here until they arrive. So on a slow connection the first
            frame lays out only the header and the hero, not the whole page that
            has streamed in by then; the rest parses straight after. Before that
            first frame it skips the wordmark's dissolve if this session has
            seen it, and holds each band on its preview until its painting
            decodes. And from here on it keeps every keystroke meant for the
            draft until the editor takes over (pen.ts). */}
        <script dangerouslySetInnerHTML={{__html:penScript}} />
        <section className={moment.moment} id="lamp" suppressHydrationWarning>
          <Guard find='[data-ambient="late"]'><Ambient band="late" /></Guard>
          <h2>a sketch, then a working model</h2>
          <p>Some things are quicker to draw than to explain. Some are quicker to try than to draw.</p>
          <p>Type /drawing and sketch the problem right in the line. Type /html and paste in a small model. It runs inside the page, and anyone you share it with can drag it too.</p>
          <Guard find="#lamp-player"><Player id="lamp"><RestingPage id="lamp" /></Player></Guard>
        </section>
        <section className={moment.moment} id="equation" suppressHydrationWarning>
          <Guard find='[data-ambient="pool"]'><Ambient band="pool" lampOn /></Guard>
          <h2>maths without menus</h2>
          <p>Halfway through a sentence you need the maths. Type two dollar signs and keep going.</p>
          <Guard find="#equation-player"><Player id="equation"><RestingPage id="equation" /></Player></Guard>
        </section>
        <section className={moment.moment} id="opinion" suppressHydrationWarning>
          <Guard find='[data-ambient="evening"]'><Ambient band="evening" /></Guard>
          <h2>a second opinion</h2>
          <p>The paragraph is too long and you know it. Ask Ink, your writing assistant. Nothing on your page changes until you decide.</p>
          <Guard find="#opinion-player"><Player id="opinion"><RestingPage id="opinion" /></Player></Guard>
        </section>
      </main>
      <Guard find="#why, #your-turn, #top > footer"><Ending /></Guard>
      {/* Once the page has loaded, fetch each band's painting (whichever the
          media query chose) when it is about a screen away, decode it, then let
          it fade in. Inline, so no script chunk can keep the paintings away. */}
      <script dangerouslySetInnerHTML={{__html:'(function(){function go(){var io=new IntersectionObserver(function(es){es.forEach(function(e){if(!e.isIntersecting)return;var s=e.target;io.unobserve(s);s.setAttribute("data-near","");var m=/url\\("?([^")]+)/.exec(getComputedStyle(s,"::before").backgroundImage),d=function(){s.setAttribute("data-painted","")};if(!m)return d();var i=new Image();i.src=m[1];i.decode().then(d,d)})},{rootMargin:"100% 0px"});document.querySelectorAll("#top section[id], #top > footer").forEach(function(s){io.observe(s)})}document.readyState=="complete"?go():addEventListener("load",go)})()'}} />
    </div>
  );
}
