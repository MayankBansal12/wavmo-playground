import { fontFaces } from "./fonts";
import { MAX_EMBED_HEIGHT } from "./render";

// A view is only CSS applied to the rendered document (see render.ts).
// The document never changes when the view does.

export type View = { id: string; name: string; css: string; custom?: boolean; base?: string; tuning?: ViewTuning };

export const typefaces = { Sans: '"DM Sans",sans-serif', Serif: 'Lora,serif', Mono: '"IBM Plex Mono",monospace', Hand: 'Kalam,cursive' };
export const papers = { White: "#ffffff", Cream: "#fff7e6", Mist: "#ebf3fd", Rose: "#fbefed" };
export const darkPapers = { Graphite: "#202125", Cocoa: "#291e19", Navy: "#0e2038", Plum: "#291828" };
type ViewTuning = {
  font?: keyof typeof typefaces;
  tint?: string;
  size?: number;
  spacing?: number;
};

export function viewCss(view: View) {
  const t = view.tuning;
  if (!t) return view.css;
  const notebook = view.base === "notebook";
  const leading = t.spacing ?? 1.6;
  const rules = [
    t.font && "font-family:" + typefaces[t.font],
    t.size && "font-size:" + t.size + "px",
    (t.spacing || (notebook && t.size)) && "line-height:" + leading,
    notebook && (t.spacing || t.size) && "background-size:100% " + leading + "em",
  ].filter(Boolean);
  const paper = t.tint;
  if (paper && view.base !== "paper") {
    rules.push("background-color:" + paper);
  }
  return view.css + (rules.length ? "\nbody{" + rules.join(";") + "}" : "") +
    (paper && view.base === "paper" ? "\n.doc{background-color:" + paper + "}" : "");
}

export const VIEW_CONTRACT = `<article class="doc"> contains, in document order:
h1, h2, h3, p, ul, ol, li, blockquote, hr, br
ul.tasks > li.task (li.task.done when checked; starts with a disabled <input type="checkbox">)
pre[data-language] > code, with highlight.js token spans (.hljs-keyword, .hljs-string, .hljs-comment, .hljs-number, .hljs-title, .hljs-built_in, ...)
div.table-wrap > table > tbody > tr > th or td
figure.image > img
figure.drawing > img (an SVG sketch with a transparent background, dark strokes)
span.math (inline) and div.math (display), each containing MathML <math>
figure.embed > iframe (a sandboxed interactive block; size it with width only, its height is set automatically)
inline: a, strong, em, s, u, code, span (explicit font, size, text color or highlight)
Preserve inline styles and paragraph/heading alignment. Set color-scheme: dark for a dark view.`;

export function aiPrompt(css: string) {
  return `Write a CSS stylesheet that restyles a document. Return only CSS.

The document HTML has this structure, and nothing else:
${VIEW_CONTRACT}

Style everything from the html/body level down. You may use @import for Google Fonts, CSS counters, ::before/::after, grid and any modern CSS. Do not rely on any other classes or elements.

The look I want: <describe it here>

For reference, here is the stylesheet of the view I am looking at now:
${css}`;
}

// Applied under every view so documents are readable even with an empty view.
export const BASE_CSS = `
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0}
.doc{overflow-wrap:break-word}
.doc a{overflow-wrap:anywhere}
.doc img{max-width:100%;height:auto}
.doc figure{margin:1.5em 0;text-align:center}
.doc .drawing img{max-height:76vh}
.doc li p{margin:0}
.doc .table-wrap{overflow:auto;margin:1em 0}
.doc table{border-collapse:collapse;width:100%;font-size:.9em}
.doc :is(th,td){text-align:start;vertical-align:top;padding:.55em .75em;border:1px solid color-mix(in srgb,currentColor 20%,transparent);min-width:5em}
.doc :is(th,td) p{margin:0}
.doc th,.doc table[data-striped] tr:nth-child(odd) td{background:color-mix(in srgb,currentColor 6%,transparent)}
.doc table[data-borders=rows] :is(th,td){border-inline:0}
.doc table[data-borders=none] :is(th,td){border-color:transparent}
.doc ul,.doc ol{padding-left:1.35em}
.doc figure.embed iframe{display:block;width:100%;height:160px;border:0}
.doc div.math{overflow-x:auto;margin:1em 0}
.doc pre{overflow-x:auto}
.doc ul.tasks{list-style:none;padding-left:0}
.doc li.task>input{margin:0 .45em 0 0;vertical-align:middle}
.doc .hljs-comment,.doc .hljs-quote{color:#8a8f98;font-style:italic}
.doc .hljs-keyword,.doc .hljs-selector-tag,.doc .hljs-literal{color:#a626a4}
.doc .hljs-string,.doc .hljs-attr,.doc .hljs-regexp{color:#50a14f}
.doc .hljs-number,.doc .hljs-symbol{color:#986801}
.doc .hljs-title,.doc .hljs-section,.doc .hljs-function .hljs-title{color:#4078f2}
.doc .hljs-built_in,.doc .hljs-type,.doc .hljs-class{color:#c18401}
.doc .hljs-variable,.doc .hljs-template-variable,.doc .hljs-params{color:#e45649}
`;

const clean = `
body{background:#fff;color:#171719;font:17px/1.76 "DM Sans",system-ui,sans-serif}
.doc{max-width:728px;margin:auto;padding:clamp(36px,7vw,76px) 6% 110px;box-sizing:content-box}
.doc h1{font-size:clamp(2em,5vw,3em);letter-spacing:-.055em;line-height:1.12;margin:0 0 .5em}
.doc h1+p{font-size:1.15em;color:#5b5b60;line-height:1.55}
.doc h2{font-size:1.45em;margin:1.9em 0 .5em;letter-spacing:-.035em;line-height:1.3}
.doc h3{font-size:1.14em;margin:1.5em 0 .4em}
.doc a,.doc li::marker{color:#0663dd}
.doc blockquote{margin:2em 0;padding:.1em 1.2em;border-left:3px solid #89baff;font:1.18em/1.65 Lora,serif}
.doc code{font:.84em "IBM Plex Mono",monospace;background:#f5f4f3;padding:.14em .34em;border-radius:5px}
.doc pre{background:#f5f4f3;border:1px solid #e6e5e4;padding:18px;border-radius:12px;line-height:1.55}
.doc pre code{background:none;padding:0}
.doc hr{border:0;border-top:1px solid #e6e5e4;margin:2.5em 0}
.doc figure.image img{border-radius:10px}
`;

const paper = `
body{background:#eeece6;color:#302c26;font:17px/1.78 Lora,Georgia,serif;counter-reset:section}
.doc{max-width:808px;margin:36px auto 80px;padding:clamp(36px,8vw,96px);background:#fffefa;box-shadow:0 1px 4px #33291214,0 16px 42px #33291209}
.doc h1{font-size:2.2em;font-weight:500;text-align:center;margin:0 0 1.1em;line-height:1.2;letter-spacing:-.045em}
.doc h1:after{content:"";display:block;width:48px;margin:.85em auto 0;border-top:2px solid #9b573d}
.doc h2{font-weight:600;font-size:1.26em;letter-spacing:-.02em;margin:2.1em 0 .6em;counter-increment:section}
.doc h2:before{content:counter(section,decimal-leading-zero);font:500 .66em "IBM Plex Mono",monospace;color:#9b573d;margin-right:1em}
.doc h3{font-style:italic;font-weight:500;font-size:1.08em}
.doc p{margin:0 0 .9em}
.doc a{color:#91442b;text-underline-offset:3px}
.doc blockquote{margin:2em auto;text-align:center;font-style:italic;color:#744430;width:85%}
.doc code{font:.84em "IBM Plex Mono",monospace}
.doc pre{border-block:1px solid #d7cabc;padding:1em 0;line-height:1.5}
.doc hr{border:none;text-align:center;margin:2em 0}
.doc hr:after{content:"⁂";color:#9b573d}
@media(max-width:660px){.doc{margin:0;padding:36px 22px}}
`;

const notebook = `
body{background:#fffdf3;color:#273e68;font:20px/32px Kalam,cursive;background-image:linear-gradient(transparent calc(100% - 1px),#b9d2ea80 0);background-size:100% 32px}
.doc{max-width:780px;min-height:100vh;margin:auto;padding:64px 48px 96px 68px;border-left:3px double #e58a8a99}
.doc h1{font-size:2.25em;letter-spacing:-.035em;line-height:64px;margin:0 0 16px}
.doc h2{font-size:1.45em;line-height:40px;margin:48px 0 8px;text-wrap:balance}
.doc h2>.heading-text{background:linear-gradient(transparent 62%,#ffdf7faa 62% 91%,transparent 91%);-webkit-box-decoration-break:clone;box-decoration-break:clone}
.doc h3{text-decoration:underline wavy #e59889;text-underline-offset:4px}
.doc a,.doc li::marker{color:#ac4147}
.doc p,.doc ul,.doc ol{margin:0 0 16px}
.doc blockquote{padding:14px 24px;margin:32px 0;background:#fff0ae;color:#61472c;border-radius:2px 10px;box-shadow:0 4px 8px #7348150d}
.doc code{font:.72em "IBM Plex Mono",monospace;background:#eef2f6;padding:2px 4px}
.doc pre{background:#ffffffba;border:1px dashed #9cb0c8;padding:16px;border-radius:8px;line-height:1.3}
.doc pre code{background:none}
.doc figure.image img{padding:8px;background:white;box-shadow:0 3px 12px #73481522}
@media(max-width:640px){.doc{padding:32px 18px 64px 28px;margin-left:10px}.doc h1{font-size:1.85em;line-height:48px}}
`;

const terminal = `
body{color-scheme:dark;background:#13171f;color:#ced7e6;font:15px/1.8 "IBM Plex Mono",monospace}
.doc{max-width:816px;margin:0 auto;padding:clamp(32px,6vw,72px) 6% 96px;box-sizing:content-box}
.doc h1,.doc h2,.doc h3{letter-spacing:-.04em;line-height:1.35;font-size:1.15em;color:#8ee3ce;margin:2em 0 .7em}
.doc h1{font-size:1.85em;color:#f2f6ff;margin-top:0}
.doc h1:before{content:"❯ ";color:#8ee3ce}.doc h2:before{content:"## ";color:#5f8c96}.doc h3:before{content:"### "}
.doc a{color:#94cfff}
.doc strong{color:#fff}
.doc blockquote{margin:1.6em 0;padding:.1em 1.2em;border-left:2px solid #648df7;color:#acbff5}
.doc code{color:#ffcc94;font:inherit;background:#222a36;padding:2px 5px;border-radius:4px}
.doc pre{background:#0c1016;border:1px solid #2a3441;border-radius:10px;padding:18px;line-height:1.6}
.doc pre code{color:#e1ebf7;background:none}
.doc li::marker{color:#8ee3ce}
.doc hr{border:0;border-top:1px dashed #475567}
.doc figure.drawing img{filter:invert(.9) hue-rotate(180deg)}
.doc .hljs-keyword{color:#efa3ee}.doc .hljs-string{color:#a6dfc0}.doc .hljs-title{color:#88b4fb}.doc .hljs-comment{color:#9daac2}
`;

export const BUILT_IN_VIEWS: View[] = [
  { id: "clean", name: "Clean", css: clean.trim() },
  { id: "paper", name: "Paper", css: paper.trim() },
  { id: "notebook", name: "Notebook", css: notebook.trim() },
  { id: "terminal", name: "Terminal", css: terminal.trim() },
];

export function viewPage(docHtml: string, css: string) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>${fontFaces}${BASE_CSS}</style><style id="view">${css.replace(/<\/style/gi, "<\\/style")}</style></head>
<body>${docHtml}
<script>addEventListener("keydown",function(e){
if(parent!==window && e.key==="Escape")parent.postMessage({inkwriteEscape:true},"*");
if(parent!==window && (e.ctrlKey||e.metaKey) && e.code==="Backslash"){e.preventDefault();parent.postMessage({inkwriteWrite:true},"*")}
});
addEventListener("message",function(e){var d=e.data||{};
if(typeof d.inkwriteCss==="string"&&e.source===parent){
  var blocks=document.querySelector(".doc").children;
  var bottom=scrollY>0&&document.documentElement.scrollHeight-innerHeight-scrollY<8;
  var block=d.anchor ? blocks[d.anchor.index] : Array.from(blocks).find(function(el){return el.getBoundingClientRect().bottom>innerHeight*.45});
  var y=d.anchor ? innerHeight*d.anchor.ratio : block?.getBoundingClientRect().top;
  var position=block&&(d.anchor ? d.anchor.index>0 : scrollY>0);
  document.getElementById("view").textContent=d.inkwriteCss;
  function align(){
    if(bottom&&!d.anchor)scrollTo(0,document.documentElement.scrollHeight);
    else if(position)scrollBy(0,block.getBoundingClientRect().top-y);
  }
  align();
  var at=scrollY;
  document.fonts.ready.then(function(){if(Math.abs(scrollY-at)<2)align()});
  return
}
if(!d.inkwriteEmbedHeight)return;
document.querySelectorAll("figure.embed iframe").forEach(function(f){if(f.contentWindow===e.source)f.style.height=Math.min(d.inkwriteEmbedHeight,${MAX_EMBED_HEIGHT})+"px"})})<\/script>
</body></html>`;
}
