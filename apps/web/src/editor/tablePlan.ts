import { Fragment, type Node, type Schema } from "@tiptap/pm/model";
import { CellSelection, TableMap } from "@tiptap/pm/tables";
import type { Selection } from "@tiptap/pm/state";
import { type TableBlock, type TableStep } from "../../../server/src/table";
import { BlockError, draftBlocks } from "./draftBlocks";
import { plainText } from "./VersionHistory";

export type CellRange={top:number;bottom:number;left:number;right:number};
export function cellLabel({top,bottom,left,right}:CellRange) {
  const address=(row:number,col:number)=>String.fromCharCode(65+col)+(row+1);
  const first=address(top,left),last=address(bottom-1,right-1);
  return first===last?"Cell "+first:"Cells "+first+"–"+last;
}
export function cellRange(selection:Selection) {
  if(!(selection instanceof CellSelection)) return;
  const {$anchorCell:a,$headCell:b}=selection;
  const from=a.before(-1),table=a.node(-1);
  if(a.depth!==2 || table.type.name!=="table") return;
  const cells=TableMap.get(table).rectBetween(a.pos-from-1,b.pos-from-1);
  return {from,to:from+table.nodeSize,cells};
}

const invalid=()=>new BlockError("I couldn’t match those cells. Check the selection and try again.");
const matrix=(table:Node)=>table.content.content.map(row=>row.content.content.slice());
const cellText=(cell:Node)=>plainText(cell.toJSON());
function rectangle(table:Node,range?:CellRange) {
  const rows=matrix(table);
  const {top,bottom,left,right}=range??{top:0,bottom:rows.length,left:0,right:rows[0].length};
  if(top<0 || left<0 || top>=bottom || left>=right || bottom>rows.length ||
     rows.some(row=>row.length!==rows[0].length || row.length<right || row.some(c=>c.attrs.colspan!==1 || c.attrs.rowspan!==1)))
    throw new BlockError("Select a rectangular table without merged cells.");
  return rows.slice(top,bottom).map(row=>row.slice(left,right));
}

export function sharedTable(table:Node,cells?:CellRange) {
  const selected=rectangle(table,cells);
  const rows=selected.map(row=>row.map(cellText));
  return {rows,header:selected[0].every(c=>c.type.name==="tableHeader")};
}

function paragraph(schema:Schema,value:string) {
  return schema.nodes.paragraph.create(null,value?schema.text(value):null);
}
function newCell(doc:Node,value:string,header:boolean,align?:string) {
  const schema=doc.type.schema;
  const body=value && /\*\*|__|\x60|\$[^$]+\$/.test(value)?draftBlocks(doc,value,false,true):null;
  const content=body?.childCount===1 && body.firstChild?.type.name==="paragraph"?body.firstChild:paragraph(schema,value);
  return schema.nodes[header?"tableHeader":"tableCell"].createChecked({align:align??null},content);
}
function tableNode(doc:Node,rows:Node[][],attrs:Record<string,unknown>,summaries?:Set<Node[]>) {
  const {nodes}=doc.type.schema;
  if(!rows.length || !rows[0].length || rows.length>200 || rows[0].length>24 ||
    rows.length*rows[0].length>1500 || rows.some(row=>row.length!==rows[0].length)) throw invalid();
  return nodes.table.createChecked(attrs,rows.map(row=>nodes.tableRow.createChecked({summary:!!summaries?.has(row)},row)));
}

export function createTable(doc:Node,block:TableBlock) {
  if(block.align && block.align.length!==block.rows[0].length) throw invalid();
  const rows=block.rows.map((values,r)=>values.map((v,c)=>newCell(doc,v,!r && block.header!==false,block.align?.[c])));
  const table=tableNode(doc,rows,{striped:block.striped??false,borders:block.borders??"all"});
  return block.steps?updateTable(doc,table,block.steps):table;
}

function styleCell(cell:Node,step:Extract<TableStep,{action:"style"}>) {
  const schema=cell.type.schema;
  const content=cell.content.content.map(p=>{
    const children=p.content.content.map(child=>{
      if(step.bold===undefined || !child.isText || child.marks.some(m=>m.type.name==="code")) return child;
      const bold=schema.mark("bold");
      return child.mark(step.bold?bold.addToSet(child.marks):bold.removeFromSet(child.marks));
    });
    return p.type.createChecked(step.align?{...p.attrs,textAlign:null}:p.attrs,children);
  });
  return cell.type.createChecked({...cell.attrs,align:step.align??cell.attrs.align,
    shade:step.highlight==="none"?null:step.highlight??cell.attrs.shade},content);
}

function setText(cell:Node,value:string) {
  if(cellText(cell)===value) return cell;
  const p=cell.firstChild!;
  const runs=p.content.content;
  if(cell.childCount!==1 || runs.length>1 || runs.some(n=>!n.isText || n.marks.some(m=>["code","link"].includes(m.type.name))))
    throw new BlockError("That cell contains protected formatting. Edit its text directly.");
  const text=value?p.type.schema.text(value,runs[0]?.marks):null;
  return cell.copy(Fragment.from(p.copy(Fragment.from(text))));
}

// Use scaled integers for arithmetic. Mixed currencies, unknown units and
// malformed numbers must never silently become zero.
function numbers(values:string[]) {
  const parsed=values.map(value=>/^([$€£₹]?)(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,6})?)(%?)$/.exec(value.trim()));
  const first=parsed[0];
  if(!first || parsed.some(n=>!n || n[1]!==first[1] || n[3]!==first[3]))
    throw new BlockError("Use a column of numbers with matching units and no empty cells.");
  const digits=Math.max(...parsed.map(n=>n![2].split(".")[1]?.length??0));
  const scale=10**digits;
  const ints=parsed.map(n=>Math.round(Number(n![2].replaceAll(",",""))*scale));
  if(ints.reduce((sum,n)=>sum+Math.abs(n),0)>Number.MAX_SAFE_INTEGER/1000)
    throw new BlockError("Those numbers are too large for a reliable calculation.");
  const format=(value:number)=>first[1]+(value/scale).toLocaleString("en-US",{
    minimumFractionDigits:digits,maximumFractionDigits:Math.max(digits,2),
    useGrouping:values.some(s=>s.includes(",")),
  })+first[3];
  return {ints,format,total:ints.reduce((a,b)=>a+b,0)};
}

export function updateTable(doc:Node,table:Node,steps:TableStep[],cells?:CellRange) {
  const original=matrix(table);
  let rows=rectangle(table,cells);
  // A summary is a snapshot. Keep it below sorted rows and exclude it
  // from future calculations, even after a save and reload.
  const summaries=new Set((cells?original:rows).filter((_,i)=>table.child(i).attrs.summary));
  const attrs={...table.attrs};
  const header=()=>rows[0].every(c=>c.type.name==="tableHeader");
  for(const step of steps) {
    const width=rows[0].length,height=rows.length;
    if(cells && step.action!=="set" && step.action!=="style") throw invalid();
    if(("column" in step && step.column && step.column>width) ||
       ("row" in step && step.row && step.row>height)) throw invalid();
    const start=header()?1:0;
    const data=rows.slice(start).filter(row=>!summaries.has(row));
    switch(step.action) {
      case "set": {
        const row=rows[step.row-1];
        row[step.column-1]=setText(row[step.column-1],step.text);
        break;
      }
      case "style":
        rows.forEach((row,r)=>row.forEach((cell,c)=>{
          if((!step.row || r+1===step.row) && (!step.column || c+1===step.column)) row[c]=styleCell(cell,step);
        }));
        break;
      case "layout":
        if(step.header!==undefined) rows[0]=rows[0].map(cell=>
          doc.type.schema.nodes[step.header?"tableHeader":"tableCell"].createChecked(cell.attrs,cell.content));
        if(step.striped!==undefined) attrs.striped=step.striped;
        if(step.borders) attrs.borders=step.borders;
        break;
      case "addRow": {
        const at=step.after??(height-summaries.size);
        if(step.values.length!==width || at>height || (start && !at)) throw invalid();
        rows.splice(at,0,step.values.map((v,c)=>newCell(doc,v,false,rows[height-1][c].attrs.align)));
        break;
      }
      case "addColumn": {
        const at=step.after??width;
        if(step.values.length!==height || at>width) throw invalid();
        rows.forEach((row,r)=>row.splice(at,0,newCell(doc,step.values[r],r<start)));
        break;
      }
      case "deleteRow":
        if(height===1) throw invalid();
        summaries.delete(rows[step.row-1]);
        rows.splice(step.row-1,1);
        break;
      case "deleteColumn":
        if(width===1) throw invalid();
        rows.forEach(row=>row.splice(step.column-1,1));
        break;
      case "transpose":
        summaries.clear();
        rows=rows[0].map((_,c)=>rows.map(row=>row[c]));
        break;
      case "sort": {
        const col=step.column-1;
        const values=data.map(row=>cellText(row[col]));
        const numeric=values.every(v=>/^[$€£₹]?-?[\d,.]+%?$/.test(v.trim()));
        const ints=numeric?numbers(values).ints:undefined;
        const sorted=data.map((row,i)=>({row,i})).sort((a,b)=>(step.order==="asc"?1:-1)*
          (ints?ints[a.i]-ints[b.i]:values[a.i].localeCompare(values[b.i],undefined,{numeric:true})));
        rows=[...rows.slice(0,start),...sorted.map(v=>v.row),...rows.filter(row=>summaries.has(row))];
        break;
      }
      case "highest": case "percent": {
        const c=(step.action==="percent"?step.sourceColumn:step.column)-1;
        if(c>=width) throw invalid();
        const {ints,total}=numbers(data.map(row=>cellText(row[c])));
        if(step.action==="percent") {
          if(!total) throw new BlockError("A percentage share needs a nonzero total.");
          if(start) rows[0].push(newCell(doc,step.label??"Share",true,"right"));
          summaries.forEach(row=>row.push(newCell(doc,"",false)));
          data.forEach((row,i)=>row.push(newCell(doc,(100*ints[i]/total).toLocaleString("en-US",{maximumFractionDigits:2})+"%",false,"right")));
        } else {
          const max=Math.max(...ints);
          data.forEach((row,i)=>{if(ints[i]===max) row[c]=styleCell(row[c],{action:"style",highlight:"Mint"});});
        }
        break;
      }
      case "summary": {
        if(step.columns.some(c=>c>width)) throw invalid();
        const label=step.label??(step.method==="sum"?"Total":"Average");
        const summary=rows[0].map((_,c)=>{
          let value=c===0?label:"";
          if(step.columns.includes(c+1)) {
            const {total,format}=numbers(data.map(row=>cellText(row[c])));
            value=format(step.method==="average"?total/data.length:total);
          }
          return styleCell(newCell(doc,value,false,step.columns.includes(c+1)?"right":undefined),{action:"style",bold:true});
        });
        summaries.add(summary);
        rows.push(summary);
        break;
      }
    }
    if(rows.length>200 || rows[0].length>24 || rows.length*rows[0].length>1500) throw invalid();
  }
  if(cells) {
    rows.forEach((row,r)=>original[cells.top+r].splice(cells.left,row.length,...row));
    rows=original;
  }
  return tableNode(doc,rows,attrs,summaries);
}

// Keep assistance scoped even when a rectangle spans disjoint PM ranges.
export function tableText(rows:string[][]) {
  return rows.map(row=>row.join("\t")).join("\n");
}
