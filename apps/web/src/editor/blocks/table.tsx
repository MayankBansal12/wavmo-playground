import { Ink } from "@/components/Ink";
import { Extension } from "@tiptap/core";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { useEditorState, type Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { CellSelection, TableMap } from "@tiptap/pm/tables";
import { closeHistory } from "@tiptap/pm/history";
import { TextSelection } from "@tiptap/pm/state";
import { Fragment, Slice, type ResolvedPos } from "@tiptap/pm/model";
import { Menu } from "@base-ui/react/menu";
import { ChevronDown, Columns3, Rows3 } from "lucide-react";
import { grid } from "../../../../server/src/table";
import "./table.css";

const StyledTable=Table.extend({
  addAttributes:()=>({
    striped:{default:false,parseHTML:el=>el.hasAttribute("data-striped"),
      renderHTML:a=>a.striped?{"data-striped":"true"}:{}},
    borders:{default:"all",parseHTML:el=>el.getAttribute("data-borders")==="none"?"none":el.getAttribute("data-borders")==="rows"?"rows":"all",
      renderHTML:a=>({"data-borders":a.borders})},
  })
});
const cellStyle=Extension.create({
  name:"cellStyle",
  addGlobalAttributes:()=>[{types:["tableHeader","tableCell"],attributes:{
    shade:{default:null,parseHTML:el=>el.getAttribute("data-shade"),
      renderHTML:a=>a.shade?{"data-shade":a.shade}:{}},
  }}],
});
export const tableExtensions=[
  cellStyle,
  StyledTable.configure({renderWrapper:true,cellMinWidth:84}),
  TableRow.extend({addAttributes:()=>({
    summary:{default:false,parseHTML:el=>el.hasAttribute("data-summary"),
      renderHTML:a=>a.summary?{"data-summary":"true"}:{}},
  })}),
  TableCell.extend({content:"paragraph+"}),TableHeader.extend({content:"paragraph+"}),
];

// Only take over rectangular spreadsheet pastes. Quoted separators, newlines
// and escaped quotes stay in the original cell. Formula strings remain inert.
export function spreadsheet(text:string,context:ResolvedPos) {
  if(context.parent.type.name==="codeBlock" || text.length>200000) return null;
  const separator=text.includes("\t")?"\t":",";
  if(!text.includes(separator) || (separator==="," && !text.includes("\n"))) return null;
  const rows:string[][]=[[]];
  let field="",quoted=false,closed=false;
  const value=text.replace(/\r\n?/g,"\n").replace(/\n+$/,"");
  for(let i=0;i<value.length;i++) {
    const c=value[i];
    if(quoted) {
      if(c!=='"') field+=c;
      else if(value[i+1]==='"') {field+='"';i++;}
      else {quoted=false;closed=true;}
    } else if(c===separator || c==="\n") {
      rows.at(-1)!.push(field);
      if(c==="\n") rows.push([]);
      field="";closed=false;
    } else if(closed) return null;
    else if(c==='"' && !field) quoted=true;
    else field+=c;
  }
  rows.at(-1)!.push(field);
  if(quoted || rows[0].length<2 || !grid.safeParse(rows).success) return null;
  if(separator==="," && rows.every(row=>row.slice(1).every(cell=>cell.startsWith(" "))) &&
    !rows.some(row=>row.some(cell=>/^\s*[$£€]?\d/.test(cell)))) return null;
  const schema=context.doc.type.schema;
  const inside=context.depth>1 && context.node(1).type.name==="table";
  const body=rows.map((row,r)=>schema.nodes.tableRow.create(null,row.map(cell=>{
    const paragraphs=cell.split("\n").map(s=>schema.nodes.paragraph.create(null,s?schema.text(s):null));
    return schema.nodes[!r && !inside && rows.length>1?"tableHeader":"tableCell"].create(null,paragraphs);
  })));
  return new Slice(Fragment.from(schema.nodes.table.create(null,body)),0,0);
}

export function TableTools({editor,ask}:{editor:Editor;ask?:()=>void}) {
  const selected=useEditorState({editor,selector:({editor})=>editor.state.selection instanceof CellSelection});
  const label=selected?"Ask about selected cells":"Ask about table";
  // A structural action is its own undo step even just after a paste.
  function change(command:"addRowAfter"|"addColumnAfter"|"toggleHeaderRow"|"deleteRow"|"deleteColumn"|"deleteTable") {
    editor.chain().focus().command(({tr})=>(closeHistory(tr),true))[command]().run();
    editor.view.dispatch(closeHistory(editor.state.tr));
  }
  const selectTable=()=>{
    const {$from}=editor.state.selection;
    const table=$from.node(1),start=$from.start(1),map=TableMap.get(table);
    editor.commands.setCellSelection({anchorCell:start+map.map[0],headCell:start+map.map.at(-1)!});
    ask?.();
  };
  return <BubbleMenu editor={editor} pluginKey="tableTools" updateDelay={0} className="table-tools"
    getReferencedVirtualElement={()=>{
      const {$from}=editor.state.selection;
      if($from.depth<2 || $from.node(1).type.name!=="table") return null;
      const wrapper=editor.view.nodeDOM($from.before(1));
      if(!(wrapper instanceof HTMLElement)) return null;
      const box=wrapper.getBoundingClientRect();
      // Prefer either edge of the grid. Fall back to the active cell for
      // tables taller than the visible page.
      return box.top>124 || box.bottom<innerHeight-65?wrapper:null;
    }}
    options={{strategy:"fixed",placement:"bottom",offset:8,flip:{padding:{top:64,bottom:10}},shift:{padding:8},scrollTarget:document.querySelector<HTMLElement>(".write-pane")??undefined}}
    shouldShow={({editor,state:{selection:s}})=>editor.isEditable && s.$from.depth>=2 &&
      s.$from.node(1).type.name==="table" && (s instanceof CellSelection || (s instanceof TextSelection && s.empty && !editor.isActive("link")))}
    onMouseDown={e=>{if(!(e.target as HTMLElement).closest("[aria-haspopup],[role=menu]")) e.preventDefault();}}>
    <button title="Add row below" aria-label="Add row below" onClick={()=>change("addRowAfter")}><Rows3/>+</button>
    <button title="Add column right" aria-label="Add column right" onClick={()=>change("addColumnAfter")}><Columns3/>+</button>
    <Menu.Root modal={false}>
      <Menu.Trigger aria-label="Table options">Table<ChevronDown/></Menu.Trigger>
      <Menu.Portal><Menu.Positioner sideOffset={6} className="file-position">
        <Menu.Popup finalFocus={false} className="menu-list">
          {ask && <Menu.Item onClick={()=>{
            if(selected) return selectTable();
            editor.commands.setCellSelection({anchorCell:editor.state.selection.$from.before(3)});
            ask();
          }}>{selected?"Ask about table":"Ask about this cell"}</Menu.Item>}
          <Menu.Item onClick={()=>change("toggleHeaderRow")}>Toggle header</Menu.Item>
          <Menu.Item onClick={()=>change("deleteRow")}>Delete row</Menu.Item>
          <Menu.Item onClick={()=>change("deleteColumn")}>Delete column</Menu.Item>
          <Menu.Item onClick={()=>change("deleteTable")}>Delete table</Menu.Item>
        </Menu.Popup>
      </Menu.Positioner></Menu.Portal>
    </Menu.Root>
    {ask && <button title={label} aria-label={label} onClick={selected?ask:selectTable}><Ink size={16}/>Ask</button>}
  </BubbleMenu>;
}
