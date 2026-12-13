import type { JSONContent } from "@tiptap/react";
import { blankDoc, sampleDoc } from "./sample";

const paragraph = (value: string, level?: number): JSONContent => ({
  type: level ? "heading" : "paragraph", attrs: level ? { level } : undefined,
  content: [{ type:"text", text:value }],
});
export const scenes: Record<string, JSONContent> = {
  "Blank page": blankDoc,
  Journal: { type:"doc", content:[
    paragraph("The last ferry", 1),
    paragraph("I missed it by four minutes. From the end of the pier I could see a woman carrying a lemon tree up the stairs to the top deck."),
    paragraph("At the ticket office", 2),
    paragraph("The man behind the window gave me a pencil and the back of a timetable. He said the next boat would come when the fog lifted."),
    paragraph("I started drawing the harbor. By the time I got to the cranes, the water was gone."),
  ]},
  Research: { type:"doc", content:[
    paragraph("A room with an echo", 1),
    paragraph("How long does a sound linger after the source stops? We recorded a single clap in the same hall before and after the audience arrived."),
    paragraph("Reverberation time", 2),
    {type:"mathBlock", attrs:{latex:"T_{60} \\approx 0.161 \\frac{V}{A}"}},
    paragraph("Here V is the volume in cubic metres and A is the equivalent absorption area in square metres."),
    paragraph("Prediction",2),
    paragraph("Increasing the absorption area should shorten the decay. Hold the microphone position fixed for both recordings."),
  ]},
  Engineering: {type:"doc",content:[
    paragraph("A delay you can hear",1),
    paragraph("An echo is a quieter copy of the original signal, shifted by a few thousand samples."),
    paragraph("A single reflection",2),
    { type:"codeBlock", attrs:{ language:"typescript" }, content:[
      { type:"text", text:"function echo(input: Float32Array, delay: number) {\n  return input.map((x, i) =>\n    x + 0.4 * (input[i - delay] ?? 0)\n  )\n}" },
    ]},
    paragraph("Listening test",2),
    paragraph("At 48 kHz, a delay of 4,800 samples gives a tenth of a second between the direct sound and its reflection."),
  ]},
  Drawing: {type:"doc",content:[
    paragraph("One document, many forms",1),
    paragraph("Follow a sentence from the first draft to the final page."),
    sampleDoc.content!.find(node => node.type === "drawing")!,
    paragraph("Select the diagram to edit it. Use the arrows to expand it, then return to this sentence."),
  ]},
};
