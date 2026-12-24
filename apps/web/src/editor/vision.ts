import limits from "../../../../packages/config/assistant.json";
import { readCrop, type Crop } from "./blocks/imageGeometry";
import type { documentMap } from "./documentMap";
import { BlockError } from "./draftBlocks";
import { svgDataUrl } from "./render";

export type Snapshot = {source:"screen"|"page"|"upload";data:string};
export type AttachedImage = Snapshot & {chat:string;id:string;notice?:string};
type Visual = {source:string;data:string};
type Entries = ReturnType<typeof documentMap>;

function jpeg(image:CanvasImageSource,w:number,h:number,crop?:Crop|null) {
  const x=crop?Math.ceil(w*crop.x):0, y=crop?Math.ceil(h*crop.y):0;
  const width=crop?Math.floor(w*(crop.x+crop.w))-x:w;
  const height=crop?Math.floor(h*(crop.y+crop.h))-y:h;
  if(width<1 || height<1) throw new BlockError("This image is empty.");
  const canvas=document.createElement("canvas");
  // Resample on this device. Never forward source files, metadata or scene JSON.
  for(let edge=1600;edge>=500;edge*=0.75) {
    const scale=Math.min(1,edge/Math.max(width,height));
    canvas.width=Math.max(1,Math.round(width*scale));
    canvas.height=Math.max(1,Math.round(height*scale));
    const ctx=canvas.getContext("2d")!;
    ctx.fillStyle="white";
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,x,y,width,height,0,0,canvas.width,canvas.height);
    const data=canvas.toDataURL("image/jpeg",0.87);
    if(data.startsWith("data:image/jpeg;") && data.length<=limits.maxVisualBytes) return data;
  }
  throw new BlockError("Try a smaller screenshot.");
}

async function raster(src:string,crop?:Crop|null) {
  const image=new Image();
  image.src=src;
  await image.decode();
  return jpeg(image,image.naturalWidth,image.naturalHeight,crop);
}

export async function sharedVisuals(entries:Entries,snapshot:Snapshot|undefined,signal:AbortSignal) {
  const visuals:Visual[]=snapshot?[{source:snapshot.source,data:snapshot.data}]:[];
  const skipped:number[]=[];
  let picture=0;
  let heading="",skippedUnder="";
  for(const [index,{node,data}] of entries.entries()) {
    if(!data.partial && node.type.name==="heading") heading=node.textContent.trim();
    if(data.partial || (node.type.name!=="drawing" && node.type.name!=="image")) continue;
    signal.throwIfAborted();
    picture++;
    const src=node.type.name==="drawing" && node.attrs.svg?svgDataUrl(node.attrs.svg):node.attrs.src;
    const crop=readCrop(node.attrs.crop);
    if(visuals.length>=limits.maxVisuals || !/^data:image\/(png|jpeg|gif|webp|svg\+xml);/i.test(src) || (node.attrs.crop && !crop)) {
      skippedUnder=heading;
      skipped.push(picture);
      continue;
    }
    try {
      visuals.push({source:"b"+(index+1),data:await raster(src,crop)});
    } catch {
      skippedUnder=heading;
      skipped.push(picture);
    }
  }
  if(!skipped.length) return {visuals};
  const section=skippedUnder.length>42?skippedUnder.slice(0,42)+"…":skippedUnder;
  const where=skipped.length===1 && section?" under “"+section+"”":"";
  const which=skipped.slice(0,5).join(", ")+(skipped.length>5?" and "+(skipped.length-5)+" more":"");
  const reason=visuals.length===limits.maxVisuals?"Up to "+limits.maxVisuals+" images fit per message.":"Only readable local images can be shared.";
  const notice=(skipped.length===1?"Image ":"Images ")+which+where+" skipped. "+reason;
  return {visuals,notice};
}

export async function upload(file:File):Promise<Snapshot> {
  if(!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size>20*1024*1024)
    throw new BlockError("Choose a PNG, JPEG, WebP or GIF under 20 MB.");
  const url=URL.createObjectURL(file);
  try { return {source:"upload",data:await raster(url)}; }
  finally { URL.revokeObjectURL(url); }
}

// Only rasterize the writing surface. Chat, menus and the rest of the tab
// aren't in this subtree. Clip before producing the attachment.
export async function visiblePage(editor:HTMLElement):Promise<Snapshot & {notice?:string}> {
  const {toCanvas}=await import("html-to-image");
  const rect=editor.getBoundingClientRect();
  const pane=editor.closest(".write-pane")!.getBoundingClientRect();
  const top=Math.max(rect.top,pane.top,0),left=Math.max(rect.left,pane.left,0);
  const width=Math.min(rect.right,pane.right,innerWidth)-left;
  const height=Math.min(rect.bottom,pane.bottom,innerHeight)-top;
  if(width<1 || height<1) throw new BlockError("Scroll to the part of the page you want to share.");
  const omitted=Array.from(editor.querySelectorAll("iframe,video,img:not([src^='data:image/'])")).some(el=>{
    const bounds=el.getBoundingClientRect();
    return bounds.top<top+height && bounds.bottom>top;
  });
  const canvas=await toCanvas(editor,{
    width,height,pixelRatio:Math.min(2,1600/Math.max(width,height)),skipFonts:true,
    backgroundColor:getComputedStyle(document.body).backgroundColor,
    style:{width:rect.width+"px",height:rect.height+"px",margin:"0",
      transform:"translate("+(rect.left-left)+"px,"+(rect.top-top)+"px)"},
    filter:node=>!(node instanceof Element) || (!node.matches("iframe,video,button:not(.photo-window),input,textarea,script,.photo-dock,.drawing-tools") &&
      (!(node instanceof HTMLImageElement) || node.src.startsWith("data:image/"))),
  });
  return {source:"page",data:jpeg(canvas,canvas.width,canvas.height),
    notice:omitted?"Linked images and embeds are excluded. Paste a screenshot to include them.":undefined};
}

export async function screenSnapshot():Promise<Snapshot> {
  const stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});
  const video=document.createElement("video");
  let timer:number|undefined;
  try {
    video.muted=true;
    video.srcObject=stream;
    await Promise.race([video.play(),new Promise((_,reject)=>{ timer=window.setTimeout(reject,8000); })]);
    return {source:"screen",data:jpeg(video,video.videoWidth,video.videoHeight)};
  } finally {
    clearTimeout(timer);
    stream.getTracks().forEach(track=>track.stop());
    video.srcObject=null;
  }
}
