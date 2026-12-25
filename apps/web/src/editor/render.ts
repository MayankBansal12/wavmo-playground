// Turns the editor's JSON document into plain semantic HTML.
// This HTML is the contract every view styles: see VIEW_CONTRACT in views.ts.
import type { JSONContent } from "@tiptap/react";
import katex from "katex";
import { textStyle, leading, highlights } from "./typography";
import { pictureLayout, pictureOffset, readCrop } from "./blocks/imageGeometry";
import { lowlight } from "./lowlight";

type Hast = { type: string; value?: string; tagName?: string; properties?: { className?: string[] }; children?: Hast[] };

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export const safeUrl = (url: string) => (/^(https?:|mailto:|#|\/)/i.test(url.trim()) ? url : "");
// Same formats the editor stores (see blocks/image.ts). SVG is safe here: images never run scripts.
const safeImage = (src: string) => (/^(\/media\/[a-z0-9]+$|https?:|data:image\/(png|jpeg|gif|webp|svg\+xml);)/i.test(src) ? src : "");

export function svgDataUrl(svg: string) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function renderMath(latex: string, display: boolean, output: "html" | "mathml") {
  return katex.renderToString(latex, { displayMode: display, throwOnError: false, output });
}

function hastToHtml(node: Hast): string {
  if (node.type === "text") return escape(node.value ?? "");
  const inner = (node.children ?? []).map(hastToHtml).join("");
  if (node.type !== "element") return inner;
  const cls = node.properties?.className?.join(" ");
  return `<span${cls ? ` class="${escape(cls)}"` : ""}>${inner}</span>`;
}

function highlight(code: string, language: string | null) {
  try {
    if (language && lowlight.registered(language)) return hastToHtml(lowlight.highlight(language, code) as Hast);
  } catch {
    // Fall through to plain text.
  }
  return escape(code);
}

function renderText(node: JSONContent) {
  let html = escape(node.text ?? "");
  // Match the editor’s nesting so explicit styles appear inside links and emphasis.
  for (const mark of [...(node.marks ?? [])].reverse()) {
    const style = textStyle(mark.type, mark.attrs?.value);
    if (style) html = `<span style="${escape(style)}">${html}</span>`;
    else if (mark.type === "bold") html = `<strong>${html}</strong>`;
    else if (mark.type === "italic") html = `<em>${html}</em>`;
    else if (mark.type === "strike") html = `<s>${html}</s>`;
    else if (mark.type === "underline") html = `<u>${html}</u>`;
    else if (mark.type === "code") html = `<code>${html}</code>`;
    else if (mark.type === "link") {
      const href = safeUrl(String(mark.attrs?.href ?? ""));
      html = href ? `<a href="${escape(href)}" target="_blank" rel="noopener">${html}</a>` : html;
    }
  }
  return html;
}

// List items holding a single paragraph render without the <p>, like Markdown's tight lists.
function itemContent(node: JSONContent) {
  const [first, ...rest] = node.content ?? [];
  if (first?.type !== "paragraph" || first.attrs?.textAlign || first.attrs?.lineSpacing) return (node.content ?? []).map(renderNode).join("");
  return (first.content ?? []).map(renderNode).join("") + rest.map(renderNode).join("");
}

function renderNode(node: JSONContent): string {
  const inner = () => (node.content ?? []).map(renderNode).join("");
  const a = node.attrs ?? {};
  const styles = [
    ["left","center","right","justify"].includes(a.textAlign) ? "text-align:"+a.textAlign : "",
    (node.type==="paragraph" || node.type==="heading") && node.content?.some(n=>n.text?.includes("\t")) ? "white-space:pre-wrap;tab-size:4" : "",
    leading.includes(a.lineSpacing) ? "line-height:"+a.lineSpacing : "",
  ].filter(Boolean);
  const align = styles.length ? ' style="'+styles.join(";")+'"' : "";
  switch (node.type) {
    case "doc":
      return inner();
    case "text":
      return renderText(node);
    case "paragraph":
      return `<p${align}>${inner() || "<br>"}</p>`; // keep blank lines visible
    case "heading": {
      const level = Math.min(3, Math.max(1, Number(a.level) || 1));
      const text = level === 2 ? `<span class="heading-text">${inner()}</span>` : inner();
      return `<h${level}${align}>${text}</h${level}>`;
    }
    case "table": return '<div class="table-wrap"><table data-borders="'+(a.borders==="none"?"none":a.borders==="rows"?"rows":"all")+'"'+(a.striped?' data-striped="true"':'')+'><tbody>'+inner()+'</tbody></table></div>';
    case "tableRow": return "<tr>"+inner()+"</tr>";
    case "tableHeader": case "tableCell": {
      const tag=node.type==="tableHeader"?"th":"td";
      const span=["colspan","rowspan"].map(k=>Number.isInteger(a[k]) && a[k]>1?' '+k+'="'+Math.min(1000,a[k])+'"':"").join("");
      const shade=Object.hasOwn(highlights,a.shade)?highlights[a.shade as keyof typeof highlights]:undefined;
      const style=(shade?"background:"+shade+";":"")+(["left","right","center"].includes(a.align)?"text-align:"+a.align:"");
      return "<"+tag+span+(style?' style="'+style+'"':"")+">"+inner()+"</"+tag+">";
    }
    case "bulletList":
      return `<ul>${inner()}</ul>`;
    case "orderedList":
      return `<ol${a.start && a.start !== 1 ? ` start="${Number(a.start)}"` : ""}>${inner()}</ol>`;
    case "listItem":
      return `<li>${itemContent(node)}</li>`;
    case "taskList":
      return `<ul class="tasks">${inner()}</ul>`;
    case "taskItem":
      return `<li class="task${a.checked ? " done" : ""}"><input type="checkbox" disabled${a.checked ? " checked" : ""}> ${itemContent(node)}</li>`;
    case "blockquote":
      return `<blockquote>${inner()}</blockquote>`;
    case "horizontalRule":
      return "<hr>";
    case "hardBreak":
      return "<br>";
    case "codeBlock": {
      const code = (node.content ?? []).map((t) => t.text ?? "").join("");
      const lang = a.language ? String(a.language) : null;
      const wrap = a.wrapped === false ? ' data-wrap="false" style="white-space:pre;overflow-x:auto"' : ' style="white-space:pre-wrap;overflow-wrap:anywhere"';
      return `<pre${wrap}${lang ? ` data-language="${escape(lang)}"` : ""}><code>${highlight(code, lang)}</code></pre>`;
    }
    case "image": {
      const src = safeImage(String(a.src ?? ""));
      if (!src) return "";
      const crop=readCrop(a.crop);
      const box=pictureLayout(a.size,a.align,crop);
      const frame="margin-inline:"+box.marginInline+";width:"+(box.width ?? "fit-content")+";max-width:100%;overflow:hidden;position:relative;border-radius:10px"
        +(crop ? ";aspect-ratio:"+box.aspectRatio : "");
      const offset=crop && pictureOffset(crop);
      const style=offset ? "position:absolute;max-width:none;left:"+offset.left+";top:"+offset.top+";width:"+offset.width+";height:"+offset.height
        : "width:100%;height:auto";
      return '<figure class="image" style="'+frame+'"><img style="'+style+';display:block;border-radius:0" src="'+escape(src)+'" alt="'+escape(String(a.alt ?? ""))+'"></figure>';
    }
    case "mathInline":
      return `<span class="math">${renderMath(String(a.latex ?? ""), false, "mathml")}</span>`;
    case "mathBlock":
      return `<div class="math">${renderMath(String(a.latex ?? ""), true, "mathml")}</div>`;
    case "drawing":
      return a.svg ? `<figure class="drawing"><img src="${svgDataUrl(String(a.svg))}" alt="Drawing"></figure>` : "";
    case "htmlBlock":
      return `<figure class="embed"><iframe sandbox="allow-scripts" srcdoc="${escape(embedDocument(String(a.html ?? "")))}"></iframe></figure>`;
    default:
      return inner();
  }
}

export function renderDocument(doc: JSONContent) {
  return `<article class="doc">${renderNode(doc)}</article>`;
}

// Wraps an HTML block so it reports its height to whoever embeds it. It measures
// the content itself (so blocks can shrink) and caps it (so 100vh layouts can't
// grow forever).
export const MAX_EMBED_HEIGHT = 1600;

// HTML blocks may load scripts, styles, images and fonts over https (CDN
// libraries are common in widgets) but can't fetch, open sockets, post forms
// or embed other pages. The sandbox already keeps them away from the document and storage.
const EMBED_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' https:",
  "style-src 'unsafe-inline' https:",
  "img-src data: blob: https:",
  "font-src data: https:",
  "media-src data: blob: https:",
  "connect-src 'none'",
  "form-action 'none'",
  "frame-src 'none'",
].join("; ");

export function embedDocument(html: string) {
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${EMBED_CSP}"><style>html,body{margin:0}</style>${html}
<script>(function(){var last=0;function post(){var h=Math.min(${MAX_EMBED_HEIGHT},Math.max(16,Math.ceil(document.documentElement.getBoundingClientRect().height)));
if(h!==last){last=h;parent.postMessage({inkwriteEmbedHeight:h},"*")}}
new ResizeObserver(post).observe(document.documentElement);addEventListener("load",post);post()})()<\/script>`;
}
