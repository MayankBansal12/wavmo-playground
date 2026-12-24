// Imported only when a proposed drawing is actually reviewed. Never accept
// a model-supplied scene, SVG or link, even when replaying a saved proposal.
import { parseMermaidToExcalidraw } from "@excalidraw/mermaid-to-excalidraw";
import { FONT_FAMILY, convertToExcalidrawElements } from "@excalidraw/excalidraw";
import { drawingSvg } from "./blocks/DrawingEditor";

let font:Promise<void>|undefined;
async function loadFont() {
  const face=new FontFace("Virgil",'url("/excalidraw-assets/fonts/Virgil/Virgil-Regular.woff2")');
  document.fonts.add(await face.load());
  await document.fonts.ready;
}

export async function diagram(mermaid:string) {
  // The converter persists pixel bounds. Measure in the same font used
  // when the scene is reopened, even on the first drawing of the session.
  await (font??=loadFont().catch(err=>{font=undefined;throw err;}));
  const config = {
    startOnLoad:false, securityLevel:"strict", htmlLabels:false, suppressErrorRendering:true,
    maxEdges:60, maxTextSize:5000, themeVariables:{fontSize:"24px"},
  };
  const {elements,files}=await parseMermaidToExcalidraw(mermaid,config);
  if(!elements.length || elements.length>250 || Object.keys(files??{}).length ||
    elements.some(el=>el.type==="image" || el.link)) throw new Error();
  const ctx=document.createElement("canvas").getContext("2d")!;
  ctx.font="18px Virgil";
  for(const el of elements) {
    if(el.type==="text") el.fontFamily=FONT_FAMILY.Virgil;
    if(!("label" in el) || !el.label) continue;
    const label=el.label;
    label.fontFamily=FONT_FAMILY.Virgil;
    label.fontSize=el.type==="arrow"?16:18;
    if(el.type==="arrow" || !el.width) continue;
    const width=Math.max(...label.text.split("\n").map((line:string)=>ctx.measureText(line).width));
    const available=el.width*(el.type==="diamond"?.5:1)-12;
    if(width>available) label.fontSize=Math.max(14,Math.floor(18*available/width));
  }
  const shapes=convertToExcalidrawElements(elements);
  if(!shapes.length || shapes.some(el=>el.type==="image" || el.link ||
      ![el.x,el.y,el.width,el.height].every(v=>Number.isFinite(v) && Math.abs(v)<50000))) throw new Error();
  const scene={elements:shapes,files:{},mermaid};
  return {scene,svg:await drawingSvg(scene)};
}
