import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { Check, Copy, CornerDownLeft, WrapText } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { leaveCode } from "./boundaries";
import { languages, lowlight } from "../lowlight";

export function revealCodeColumn(editor: NodeViewProps["editor"], pre: HTMLElement) {
  if (pre.scrollWidth <= pre.clientWidth) return;
  const line = editor.view.coordsAtPos(editor.state.selection.head);
  const box = pre.getBoundingClientRect();
  if (line.left < box.left + 16) pre.scrollLeft -= box.left + 16 - line.left;
  else if (line.right > box.right - 16) pre.scrollLeft += line.right - box.right + 16;
}

function CodeView({ node, editor, getPos, updateAttributes }: NodeViewProps) {
  const wrapped = node.attrs.wrapped !== false;
  const listing = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => {
    const el = listing.current;
    if (!el) return;
    if (wrapped) {
      el.scrollLeft = 0;
      el.removeAttribute("data-left");
      el.removeAttribute("data-right");
      return;
    }
    const edges = () => {
      el.toggleAttribute("data-left", el.scrollLeft > 1);
      el.toggleAttribute("data-right", el.scrollWidth - el.clientWidth - el.scrollLeft > 1);
    };
    const observer = new ResizeObserver(edges);
    observer.observe(el);
    const content = el.querySelector("code");
    if (content) observer.observe(content);
    el.addEventListener("scroll", edges, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", edges);
    };
  }, [wrapped]);
  const [copied, copy] = useState(false);
  const language = node.attrs.language ?? "plaintext";
  // A fence like ```js uses an alias; list it so the picker shows what is applied.
  const options = languages.includes(language) ? languages : [language, ...languages];
  return (
    <NodeViewWrapper className="code-node" data-wrap={wrapped || undefined} data-language={language}>
      <div className="code-tools" contentEditable={false}>
        <select
          contentEditable={false}
          value={language}
          onChange={(e) => {
            updateAttributes({ language: e.target.value === "plaintext" ? null : e.target.value });
            editor.view.focus();
          }}
          aria-label="Code language"
        >
          {options.map((l) => (
            <option key={l} value={l}>
              {l === "plaintext" ? "plain text" : l}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-label="Wrap lines"
          title="Wrap lines"
          aria-pressed={wrapped}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            updateAttributes({ wrapped: !wrapped });
            requestAnimationFrame(() => {
              if (
                !editor.isDestroyed &&
                editor.view.hasFocus() &&
                editor.isActive("codeBlock") &&
                editor.state.selection.$head.before() === getPos()
              ) {
                editor.commands.scrollIntoView();
                if (listing.current) revealCodeColumn(editor, listing.current);
              }
            });
          }}
        >
          <WrapText />
        </button>
        <button
          type="button"
          aria-label={copied ? "Copied" : "Copy code"}
          title="Copy code"
          onMouseDown={(e) => e.preventDefault()}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(node.textContent);
              copy(true);
              setTimeout(() => copy(false), 1500);
            } catch {
              window.dispatchEvent(
                new CustomEvent("inkwrite:notice", { detail: "Couldn’t copy code. Select the text and copy it." }),
              );
            }
          }}
        >
          {copied ? <Check /> : <Copy />}
        </button>
        <button
          type="button"
          title="Return to writing (Ctrl or ⌘ + Enter)"
          aria-label="Leave code block"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const pos = getPos();
            if (pos != null) leaveCode(editor.view, pos);
          }}
        >
          <CornerDownLeft />
          To text
        </button>
      </div>
      <pre ref={listing} spellCheck={false}>
        <NodeViewContent<"code"> as="code" />
      </pre>
    </NodeViewWrapper>
  );
}

export const CodeBlock = CodeBlockLowlight.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      wrapped: {
        default: true,
        parseHTML: (el) => el.getAttribute("data-wrap") !== "false",
        renderHTML: (attrs) => (attrs.wrapped === false ? { "data-wrap": "false" } : {}),
      },
    };
  },
  addNodeView: () => ReactNodeViewRenderer(CodeView),
}).configure({ lowlight, defaultLanguage: "plaintext", enableTabIndentation: true });
