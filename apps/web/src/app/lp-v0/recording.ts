import type { JSONContent } from "@tiptap/react";
import desk from "./desk-scene.json";
import { model } from "./model";

export type Frame = {
  at: number; doc: JSONContent; mode?: string;
  source?: string; valid?: string; question?: string; answer?: string;
};
export type Note = { at:number; result:number; label:string; orb:boolean; line:string };
export type Recording = { duration:number; frames:Frame[]; notes:Note[] };

export function frameAt(recording:Recording, time:number) {
  return recording.frames.findLast(frame=>frame.at<=time) ?? recording.frames[0];
}

const text = (value:string) => ({type:"text", text:value});
const paragraph = (value="") => ({type:"paragraph",content:value?[text(value)]:[]});
const heading = (title:string) => ({...paragraph(title),type:"heading",attrs:{level:2}});
const doc = (...content:JSONContent[]) => ({type:"doc",content});
const ink = (line:string,at:number,result:number,label:string):Note => ({line,at,result,label,orb:false});
const gold = (line:string,at:number,result:number,label:string):Note => ({line,at,result,label,orb:true});

export const canvasStart = 360, penStart = canvasStart, penRate = (6000-penStart)/2750, clickOut = 6300;
export const runStart = 8000, dragStart = 8500, dragEnd = 11500;

// Mount the real nodes once. Drawing and model keep their places through
// the two slash commands, the canvas close and the sandbox's first paint.
const lamp:Recording = {
  duration:12000,
  frames:[{at:0,doc:doc(heading("My desk"),paragraph("The lamp sits behind the laptop. I give up after a line or two."),{type:"drawing",attrs:desk},{type:"htmlBlock",attrs:{html:model}},paragraph())}],
  notes:[
    ink("sketch",0,305,"typed /drawing"),
    gold("sketch",canvasStart,1620,"→ canvas"),
    ink("sketch",penStart+330,6090,"drew the desk"),
    gold("sketch",clickOut,6600,"in the page"),
    ink("lamp",6800,7290,"typed /html"),
    gold("lamp",runStart,8330,"model inserted"),
    ink("lamp",dragStart,12000,"moved the lamp"),
  ],
};

function equation():Recording {
  const prefix = [heading("How much light reaches the page?"),
    paragraph("Light spreads out as it travels, so the page gets dimmer with the square of the distance.")];
  const prompt = (at:number,value:string) => ({at,doc:doc(...prefix,paragraph(value)),mode:"shortcut"});
  const math = (latex:string) => ({type:"mathBlock",attrs:{latex}});
  const frames:Frame[] = [prompt(0,""),prompt(80,"$"),prompt(182,"$")];
  const expression = "E = \\frac{I \\cos\\theta}{d^2}";
  const editing = doc(...prefix,math(""));
  frames.push({at:500,doc:editing,source:"",valid:""});
  // Only complete TeX tokens may advance the preview. The draft in the
  // product field advances every key, including open braces and commands.
  let valid = "";
  for (let i=1;i<=expression.length;i++) {
    const source=expression.slice(0,i);
    if (i<=4 || i===expression.length) valid=source;
    else if (["I","\\cos","\\theta"].some(end=>source.endsWith(end))) valid=source+"}{}";
    else if(source.endsWith("{d")) valid=source+"}";
    const at=670+Math.round((i-1)*5180/(expression.length-1));
    frames.push({at,doc:editing,source,valid});
  }
  const result=[...prefix,math(expression)];
  frames.push({at:6300,doc:doc(...result,paragraph()),mode:"task"});
  ["[","[ ","[ ]"].forEach((value,i)=>frames.push({at:6600+i*80,doc:doc(...result,paragraph(value)),mode:"task"}));
  frames.push({at:6900,doc:doc(...result,{type:"taskList",content:[
    {type:"taskItem",attrs:{checked:false},content:[paragraph("Try the lamp lower tonight")]},
  ]})});
  return {duration:8100, frames, notes:[
    ink("maths",80,395,"typed $$"), gold("maths",500,1740,"→ maths"),
    gold("maths",670,6050,"typeset"), ink("task",6600,6860,"typed [ ]"), gold("task",6900,7470,"→ task"),
  ]};
}

export const draft="So now the lamp is lower and off to the side, and the light falls on the page instead of the screen, which honestly makes it feel a lot more like a place where I might actually want to sit down and write something again, maybe even every night if I can keep it up.";
const question="Can you make this shorter?";
const accepted="The lamp is lower and off to the side now, so the light falls on the page, not the screen.";
const answer=accepted+" It feels like a place I'd want to write again.";
export const suggest=2800, decide=6000;
function opinion():Recording {
  const original=doc(paragraph(draft));
  const frames:Frame[]=[{at:0,doc:original,mode:"draft"},{at:100,doc:original,mode:"selected"}];
  function type(from:number,to:number,line:string,step:(value:string)=>Omit<Frame,"at">) {
    for(let i=0;i<line.length;i++) {
      const at=from+Math.round((to-from)*i/(line.length-1));
      frames.push({at,...step(line.slice(0,i+1))});
    }
  }
  type(340,2200,question,value=>({doc:original,mode:"selected",question:value}));
  type(suggest,5500,answer,value=>({doc:original,mode:"selected",question,answer:value}));
  const written=(ending:string)=>({type:"paragraph",content:[
    {...text(accepted),marks:[{type:"underline"}]},...(ending?[text(" "+ending)]:[]),
  ]});
  const final={question,answer,mode:"writing"};
  frames.push({at:decide,doc:doc(written("")),...final});
  const own="Maybe I'll write every night.";
  type(7000,10500,own,value=>({doc:doc(written(value)),...final}));
  frames.push({at:11000,doc:doc(written(own),paragraph()),...final});
  type(11100,12600,"Tomorrow, one page.",value=>({doc:doc(written(own),paragraph(value)),...final}));
  return {duration:13000,frames,notes:[
    ink("conversation",340,2360,"asked"),gold("conversation",suggest,5630,"suggested"),
    ink("revision",decide,6520,"took one sentence"),ink("revision",7000,12800,"kept my ending"),
  ]};
}
export const recordings={lamp,equation:equation(),opinion:opinion()};
export type Moment=keyof typeof recordings;
