import { InputRule, Node, nodeInputRule } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { renderMath } from "../render";
import { editSelectedNode, exitAfter, setBlockAttrs, useSourceBackup, useEditRequest } from "./shared";

// Wide equations stay at reading size. The edge controls fade only the
// obscured end and move by less than a page to preserve visual context.
function EquationViewport({children}:{children:React.ReactNode}) {
  const frame=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const el=frame.current!;
    const box=el.querySelector<HTMLElement>(".math-render")!;
    const formula=box.querySelector<HTMLElement>(".katex-display");
    const edges=()=>{
      el.toggleAttribute("data-left",box.scrollLeft>1);
      el.toggleAttribute("data-right",box.scrollLeft+box.clientWidth<box.scrollWidth-1);
    };
    const observer=new ResizeObserver(edges);
    observer.observe(box);
    if(formula) observer.observe(formula);
    edges();
    box.addEventListener("scroll",edges);
    return ()=>{
      observer.disconnect();
      box.removeEventListener("scroll",edges);
    };
  },[children]);
  const scroll=(direction:number)=>{
    const box=frame.current!.querySelector<HTMLElement>(".math-render")!;
    box.scrollBy({left:direction*box.clientWidth*.72,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  };
  return <div className="equation-viewport" ref={frame} contentEditable={false}>
    {children}
    <button aria-label="Scroll equation left" onMouseDown={e=>e.preventDefault()} onClick={()=>scroll(-1)}><ChevronLeft size={16}/></button>
    <button aria-label="Scroll equation right" onMouseDown={e=>e.preventDefault()} onClick={()=>scroll(1)}><ChevronRight size={16}/></button>
  </div>;
}

function MathView({ node, editor, getPos, deleteNode, selected }: NodeViewProps) {
  const display = node.type.name === "mathBlock";
  const latex = String(node.attrs.latex ?? "");
  const [draft, setDraft] = useState<string | null>(latex ? null : "");
  const editing = draft !== null;
  useSourceBackup(editor,getPos,"latex",draft);
  const field = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  useLayoutEffect(()=>{
    if(!editing || display) return;
    const pop=field.current?.parentElement;
    const target=pop?.previousElementSibling;
    if(!pop || !target) return;
    const place=()=>{
      const rect=target.getBoundingClientRect();
      const top=target.closest(".write-pane")?.getBoundingClientRect().top ?? 0;
      const end=(visualViewport?.height??innerHeight)+(visualViewport?.offsetTop??0);
      const y=rect.bottom+6+pop.offsetHeight<end ? rect.bottom+6 : rect.top-pop.offsetHeight-6;
      pop.style.top=Math.max(top,y)+"px";
      pop.style.left=Math.max(9,Math.min(innerWidth-pop.offsetWidth-9,rect.x+rect.width/2-pop.offsetWidth/2))+"px";
      pop.style.visibility=rect.bottom<top || rect.top>end?"hidden":"visible";
    };
    const observer=new ResizeObserver(place);
    observer.observe(pop);
    place();
    document.addEventListener("scroll",place,true);
    visualViewport?.addEventListener("resize",place);
    return ()=>{
      observer.disconnect();
      document.removeEventListener("scroll",place,true);
      visualViewport?.removeEventListener("resize",place);
    };
  },[editing,display,draft]);
  const insert = (pattern:string) => {
    const target=field.current;
    if (!target) return;
    const [left,right]=pattern.split("|");
    const start=target.selectionStart ?? 0, end=target.selectionEnd ?? start;
    const value=target.value;
    setDraft(value.slice(0,start)+left+value.slice(start,end)+right+value.slice(end));
    target.focus();
    requestAnimationFrame(()=>target.setSelectionRange(start+left.length,end+left.length));
  };

  const finished = useRef(false);
  const open = useCallback(() => {
    finished.current = false;
    setDraft(latex);
  }, [latex]);
  useEditRequest(getPos, open);

  // Enter, Escape and clicking away all keep the edit; Ctrl+Z undoes it.
  // The keyboard puts the cursor after the formula; a click leaves it where you clicked.
  const finish = (moveCursor: boolean) => {
    if (finished.current) return; // blur fires again when focus returns to the text
    finished.current = true;
    const pos = getPos();
    const value = (draft ?? "").trim();
    setDraft(null);
    if (!value) {
      deleteNode();
      if (moveCursor) editor.view.focus();
      return;
    }
    if (pos === undefined) return;
    if (value !== latex) setBlockAttrs(editor, pos, { latex: value }, latex === "");
    if (moveCursor) exitAfter(editor, pos);
  };

  const shown = editing ? draft : latex;
  const rendered = shown ? renderMath(shown,display,"html") : "";
  const invalid = rendered.includes("katex-error") || rendered.includes("#cc0000");
  const Tag = display ? "div" : "span";
  const Field = display ? "textarea" : "input";
  const preview = <Tag
    className={`math-render${shown ? "" : " math-empty"}`}
    onClick={() => !editing && open()}
    title={editing ? undefined : "Click to edit"}
    dangerouslySetInnerHTML={{ __html: rendered || (display ? "Formula" : "x") }}
  />;

  return (
    <NodeViewWrapper as={Tag} className={`math-node ${display ? "math-block" : "math-inline"}${editing ? " editing-source" : selected ? " is-selected" : ""}`}>
      {display ? <EquationViewport>{preview}</EquationViewport> : preview}
      {editing && (
        <Tag className="math-editor" contentEditable={false}
          onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget)) finish(false);}}>
          <span className="source-tools">
            <span>LaTeX</span>
            {([["a⁄b","Fraction","\\frac{|}{}"],["√","Square root","\\sqrt{|}"],["x²","Exponent","^{|}"],["x₂","Subscript","_{|}"],["∑","Sum","\\sum_{|}^{}"],["∫","Integral","\\int_{|}^{}"]] as const).map(([symbol,label,template])=>
              <button type="button" key={label} title={label} aria-label={label} onMouseDown={e=>e.preventDefault()}
                onClick={()=>insert(template)}>{symbol}</button>)}
          </span>
          <Field
            ref={(el:HTMLTextAreaElement | HTMLInputElement | null)=>{field.current=el;}}
            aria-label="LaTeX source" aria-invalid={invalid} data-gramm="false" autoCapitalize="off" autoCorrect="off"
            autoFocus
            rows={display ? Math.max(2, draft.split("\n").length) : undefined}
            value={draft}
            placeholder={display ? "\\int_0^1 x^2 \\, dx" : "E = mc^2"}
            spellCheck={false}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey)) {
                e.preventDefault();
                finish(true);
              }
            }}
          />
          <span className="block-hint">{invalid ? "Check the command or matching braces." : display ? "Enter to write · Shift + Enter for a new line" : "Enter to write"}</span>
        </Tag>
      )}
    </NodeViewWrapper>
  );
}

const mathNode = (name: "mathInline" | "mathBlock") =>
  Node.create({
    name,
    group: name === "mathInline" ? "inline" : "block",
    inline: name === "mathInline",
    atom: true,
    selectable: true,
    draggable: name === "mathBlock",
    addAttributes: () => ({ latex: { default: "" } }),
    parseHTML: () => [{ tag: `[data-${name}]`, getAttrs: (el) => ({ latex: (el as HTMLElement).dataset.latex ?? "" }) }],
    renderHTML: ({ node }) => [name === "mathInline" ? "span" : "div", { [`data-${name}`]: "", "data-latex": node.attrs.latex }],
    addNodeView: () => ReactNodeViewRenderer(MathView),
    addKeyboardShortcuts() {
      return { Enter: () => editSelectedNode(this.editor, name) };
    },
  });

// A formula written as $...$: it can't start or end with a space, so "$5 and $10" stays text.
const INLINE = String.raw`(^|[^$\\])\$([^$\s](?:[^$]*[^$\s])?)\$`;

// Typing $x^2$ turns into a formula once you type the next character, and
// only if that character isn't a digit, so "$5–$10" stays text too. This is
// Pandoc's rule for Markdown math. Enter right after the closing $ converts it
// and then starts the new line or list item as usual.
export const MathInline = mathNode("mathInline").extend({
  priority: 1000, // its Enter must run before lists and headings split the line
  addInputRules() {
    return [
      new InputRule({
        find: new RegExp(`${INLINE}([^\\d$\\n])$`),
        handler: ({ state, range, match }) => {
          const from = range.from + match[1].length;
          state.tr.replaceWith(from, range.to, [this.type.create({ latex: match[2] }), state.schema.text(match[3])]);
        },
      }),
    ];
  },
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        if (editSelectedNode(this.editor, "mathInline")) return true;
        const { selection } = this.editor.state;
        const { $from } = selection;
        if (!selection.empty || !$from.parent.isTextblock || $from.parent.type.spec.code) return false;
        const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "￼");
        const match = before.match(new RegExp(`${INLINE}$`));
        if (match) {
          const from = $from.pos - (match[0].length - match[1].length);
          this.editor.view.dispatch(this.editor.state.tr.replaceWith(from, $from.pos, this.type.create({ latex: match[2] })));
        }
        return false; // let the normal Enter split the paragraph, heading or list item
      },
    };
  },
});

// Typing $$ and a space on an empty line starts a display formula.
export const MathBlock = mathNode("mathBlock").extend({
  addInputRules() {
    const rule = nodeInputRule({ find: /^\$\$\s$/, type: this.type });
    const insert = rule.handler;
    // Like the / menu, a new formula starts its own undo step.
    rule.handler = (props) => {
      closeHistory(props.state.tr);
      return insert(props);
    };
    return [rule];
  },
});
