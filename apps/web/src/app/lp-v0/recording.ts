import type { JSONContent } from "@tiptap/react";
import desk from "./desk-scene.json";
import { model } from "./model";

// Each page stays mounted for the whole cycle. Only its last edit replays.
export const editLength = 3150;
export const cycle = 9000;
const text = (value:string) => ({type:"text", text:value});
const paragraph = (value="") => ({type:"paragraph",content:value?[text(value)]:[]});
const heading = (title:string) => ({...paragraph(title),type:"heading",attrs:{level:3}});
const doc = (...content:JSONContent[]) => ({type:"doc",content});

export const question="Can you make this shorter?";
export const draft="So now the lamp is lower and off to the side, and the light falls on the page instead of the screen, which honestly makes it feel a lot more like a place where I might actually want to sit down and write something again, maybe even every night if I can keep it up.";
const accepted="The lamp is lower and off to the side now, so the light falls on the page, not the screen.";
export const answer=accepted+" It feels like a place I'd want to write again.";

export const pages: Record<"lamp" | "equation" | "opinion", JSONContent> = {
  lamp: doc(
    heading("My desk"),
    paragraph("The lamp sits behind the laptop. I give up after a line or two."),
    {type:"drawing",attrs:desk},
    {type:"htmlBlock",attrs:{html:model}},
    paragraph(),
  ),
  equation: doc(
    heading("How much light reaches the page?"),
    paragraph("Light spreads out as it travels, so the page gets dimmer with the square of the distance."),
    {type:"mathBlock",attrs:{latex:"E = \\frac{I \\cos\\theta}{d^2}"}},
    {type:"taskList",content:[
      {type:"taskItem",attrs:{checked:false},content:[paragraph("Try the lamp lower tonight")]},
    ]},
  ),
  opinion: doc(
    {type:"paragraph",content:[
      {...text(accepted),marks:[{type:"underline"}]},
      text(" Maybe I'll write every night."),
    ]},
    paragraph("Tomorrow, one page."),
  ),
};

export type Moment = keyof typeof pages;

// Round 11. "try it" on the opinion card puts the long paragraph on the page,
// to be decided on (Opinion.tsx); the film and the resting page keep pages.opinion.
export const ending = "Tomorrow, one page.";
export const decision: JSONContent = doc(paragraph(draft), paragraph(ending));
