import { Ink } from "@/components/Ink";
import { type Editor, useEditorState } from "@tiptap/react";
import { ArrowLeft, AlignCenter, AlignJustify, AlignLeft, AlignRight, Ban, Bold, Code, Highlighter, Italic, Link2, Redo2, RemoveFormatting, Strikethrough, Underline, Undo2 } from "lucide-react";
import { startCaption } from "./blocks/shared";
import { fonts, leading, highlights, inks, sizes } from "./typography";

export type FormatPanel = "type" | "color" | null;
type Props = { ask?:()=>void; editor: Editor; panel: FormatPanel; toggle: (value: FormatPanel) => void; link: () => void; pinned: boolean };

export function FormatTools({ ask, editor, panel, toggle, link, pinned }: Props) {
  const active = useEditorState({ editor, selector: ({ editor }) => ({
    block: editor.isActive("blockquote") ? "Quote" : editor.isActive("heading") ? "H" + editor.getAttributes("heading").level : "Body",
    ...Object.fromEntries(["bold","italic","underline","strike","code","link"].map(mark => [mark, editor.isActive(mark)])),
    font: editor.getAttributes("fontFamily").value ?? "",
    size: editor.getAttributes("fontSize").value ?? "",
    ink: editor.getAttributes("ink").value,
    highlight: editor.getAttributes("highlight").value,
    spacing: editor.getAttributes("heading").lineSpacing ?? editor.getAttributes("paragraph").lineSpacing ?? "",
    align: editor.getAttributes("heading").textAlign ?? editor.getAttributes("paragraph").textAlign,
    empty: editor.state.selection.empty,
    undo: pinned && editor.can().undo(), redo: pinned && editor.can().redo(),
  }) });
  const format = () => {
    startCaption(editor.view, true);
    return editor.chain().focus();
  };
  const apply = (mark: string, value: string) => {
    const chain = format();
    if (value) chain.setMark(mark, { value }).run();
    else chain.unsetMark(mark).run();
  };
  const palette = (mark: "ink" | "highlight", label: string, colors: Record<string, string>) => (
    <div className="format-row">
      <span>{label}</span>
      <button title={`Reset ${label.toLowerCase()}`} onClick={() => apply(mark, "")}><Ban size={14} /></button>
      {Object.entries(colors).map(([name, color]) => (
        <button key={name} title={`${name} ${label.toLowerCase()}`} aria-pressed={active[mark] === name}
          onClick={() => apply(mark, active[mark] === name ? "" : name)}>
          <i style={{ background: color }} />
        </button>
      ))}
    </div>
  );
  const typography = (
    <div className="tool-group type-controls">
        <select aria-label="Text style" value={active.block} onChange={e => {
          const value = e.target.value;
          const chain = format();
          if (active.block === "Quote") chain.unsetBlockquote();
          if (value.startsWith("H")) chain.setHeading({ level: Number(value[1]) as 1 | 2 | 3 });
          else chain.setParagraph();
          if (value === "Quote") chain.setBlockquote();
          chain.run();
        }}>
          {["Body", "H1", "H2", "H3", "Quote"].map(name => <option key={name} value={name}>{name.startsWith("H") ? "Heading "+name[1] : name}</option>)}
        </select>
        <select style={{fontFamily: fonts[active.font as keyof typeof fonts]}} aria-label="Font family" value={active.font} onChange={e => apply("fontFamily", e.target.value)}>
          <option value="">Page font</option>
          {Object.entries(fonts).map(([name, fontFamily]) => <option key={name} style={{ fontFamily }}>{name}</option>)}
        </select>
        <select aria-label="Font size" value={active.size} onChange={e => apply("fontSize", e.target.value)}>
          <option value="">Auto</option>
          {sizes.map(size => <option key={size} value={size}>{size} px</option>)}
        </select>
      </div>
  );
  return <>
    <div className="format-row primary-tools" role="group" aria-label={active.empty ? "Format new text" : "Format selection"}>
      {pinned && <div className="tool-group history">
        <button title="Undo" disabled={!active.undo} onClick={() => editor.chain().focus().undo().run()}><Undo2 /></button>
        <button title="Redo" disabled={!active.redo} onClick={() => editor.chain().focus().redo().run()}><Redo2 /></button>
      </div>}
      {pinned ? typography : <button className="type-switch" title="Font and size" aria-label="Font and size"
        aria-expanded={panel === "type"} onClick={() => toggle("type")}>Aa</button>}
      <div className="tool-group">
        {([["bold","Bold (Ctrl+B)",Bold],["italic","Italic (Ctrl+I)",Italic],["underline","Underline (Ctrl+U)",Underline],["strike","Strikethrough",Strikethrough],["code","Inline code",Code]] as const).map(([mark,title,Icon]) =>
          <button key={mark} title={title} aria-label={title} aria-pressed={editor.isActive(mark)}
            onClick={() => format().toggleMark(mark).run()}><Icon /></button>)}
        <button title="Link (Ctrl+K)" aria-label="Link" disabled={active.empty && !editor.isActive("link")} onClick={link}><Link2 /></button>
        <button title="Color, highlight and alignment" aria-label="Color, highlight, line spacing and alignment" aria-expanded={panel === "color"} onClick={() => toggle("color")}><Highlighter /></button>
      </div>
      {ask && !active.empty && <button className="ask-selection" title="Ask about selection" aria-label="Ask about selection"
        onClick={ask}><Ink size={16}/></button>}
    </div>
    {panel === "type" && !pinned && <div className="type-panel format-row">{typography}</div>}
    {panel === "color" && <div className="format-panel">
      {palette("ink", "Text", inks)}
      {palette("highlight", "Highlight", highlights)}
      <div className="format-row leading">
        <label>Line spacing</label>
        {["",...leading].map(value=><button key={value} title={value ? "Line spacing "+value : "Default spacing"}
          aria-pressed={active.spacing===value} onClick={()=>format()
            .updateAttributes("paragraph",{lineSpacing:value||null}).updateAttributes("heading",{lineSpacing:value||null}).run()}>
            {value||"Auto"}</button>)}
      </div>
      <div className="format-row">
        <button className="return-type" title="Font and emphasis" onClick={() => toggle(null)}><ArrowLeft /></button><span>Align</span>
        {([["left", AlignLeft], ["center", AlignCenter], ["right", AlignRight], ["justify", AlignJustify]] as const).map(([align, Icon]) =>
          <button key={align} title={`Align ${align}`} aria-pressed={active.align === align}
            onClick={() => format().toggleTextAlign(align).run()}><Icon /></button>)}
        <button title="Clear formatting" onClick={() => editor.chain().focus().unsetAllMarks().unsetTextAlign().resetAttributes("heading","lineSpacing").resetAttributes("paragraph","lineSpacing").run()}><RemoveFormatting /> Clear</button>
      </div>
    </div>}
  </>;
}
