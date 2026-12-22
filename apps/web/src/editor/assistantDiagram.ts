// Imported only when a proposed drawing is actually reviewed. Never accept
// a model-supplied scene, SVG or link, even when replaying a saved proposal.
import { parseMermaidToExcalidraw } from "@excalidraw/mermaid-to-excalidraw";
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import { drawingSvg } from "./blocks/DrawingEditor";

export async function diagram(mermaid:string) {
  const config = {
    startOnLoad:false, securityLevel:"strict", htmlLabels:false, suppressErrorRendering:true,
    maxEdges:60, maxTextSize:5000, themeVariables:{fontSize:"20px"},
  };
  const {elements,files}=await parseMermaidToExcalidraw(mermaid,config);
  if(!elements.length || elements.length>250 || Object.keys(files??{}).length ||
    elements.some(el=>el.type==="image" || el.link)) throw new Error();
  // A diamond has about half its bounding width for a centered label.
  // Leave room for the hand-drawn font so short decisions stay on one line.
  for(const el of elements) {
    if(el.type==="diamond" && el.label && el.width) {
      const fit=(el.width/2-10)/Math.max(1,Array.from(el.label.text).length*.58);
      el.label.fontSize=Math.min(el.label.fontSize??20,Math.max(13,Math.floor(fit)));
    }
  }
  const shapes=convertToExcalidrawElements(elements);
  if(!shapes.length || shapes.some(el=>el.type==="image" || el.link ||
      ![el.x,el.y,el.width,el.height].every(v=>Number.isFinite(v) && Math.abs(v)<50000))) throw new Error();
  const scene={elements:shapes,files:{},mermaid};
  return {scene,svg:await drawingSvg(scene)};
}
