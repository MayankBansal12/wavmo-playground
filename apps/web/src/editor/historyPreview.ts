import type { JSONContent } from "@tiptap/react";
import { fontFaces } from "./fonts";
import { renderDocument } from "./render";
import { BASE_CSS, BUILT_IN_VIEWS } from "./views";

// A history preview must never start a widget or contact a remote image server.
function inert(node: JSONContent, cloud: boolean): JSONContent {
  const src = String(node.attrs?.src ?? "");
  const allowed = src.startsWith("data:") || (cloud && /^\/media\/[a-z0-9]+$/.test(src));
  if (node.type === "htmlBlock" || (node.type === "image" && !allowed)) {
    const text = node.type === "htmlBlock" ? "Interactive HTML block" : "External image";
    return { type: "paragraph", content: [{ type: "text", text: "[" + text + "]" }] };
  }
  return node.content ? { ...node, content: node.content.map((child) => inert(child, cloud)) } : node;
}

export function previewPage(doc: JSONContent, theme: string, cloud = false) {
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"
    content="default-src 'none'; img-src data:${cloud ? " 'self'" : ""}; font-src data:; style-src 'unsafe-inline'">
    <style>${fontFaces}${BASE_CSS}${BUILT_IN_VIEWS[0].css}
    .doc{padding:6%}.doc a{pointer-events:none}.doc .changed{background:#e5f0ff;box-shadow:0 0 0 5px #e5f0ff;border-radius:3px}
    ${
      theme === "Dark"
        ? `
    :root{color-scheme:dark}
    body{background:#282b30;color:#e3e5ea}
    .doc h1+p{color:#bfc2cc}.doc li::marker,.doc a{color:#9fb5ff}
    .doc pre,.doc code{background:#1a1c20;border-color:#41454e}
    .doc .drawing img{filter:invert(.91) hue-rotate(180deg)}
    .doc .changed{background:#334466;box-shadow:0 0 0 5px #334466}
    .doc .hljs-keyword,.doc .hljs-literal {color:#efa3ee}
    .doc .hljs-title,.doc .hljs-function .hljs-title {color:#88b4fb}
    .doc .hljs-string {color:#a6dfc0}
    `
        : theme === "Sepia"
          ? "body{background:#fff9ef;color:#47372a}.doc h1+p{color:#826f58}"
          : ""
    }
    </style>${renderDocument(inert(doc, cloud))}`;
}
