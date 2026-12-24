// The product mounts a viewport-positioned menu in each editor. Constrain
// only the focused instance, using its card and the actual caret as bounds.
export function containMenus() {
  const root=document.getElementById("top")!;
  function place() {
    const menu=root.querySelector<HTMLElement>(".editor:focus-within .slash-menu");
    const selection=getSelection();
    if(!menu || !selection?.rangeCount)return;
    const rect=selection.getRangeAt(0).getBoundingClientRect();
    const sheet=menu.closest(".app")!.getBoundingClientRect();
    const top=Math.max(0,sheet.top)+8;
    const bottom=Math.min(innerHeight,sheet.bottom)-8;
    const above=rect.top-top-6;
    const below=bottom-rect.bottom-6;
    const up=below<280 && above>below;
    const left=Math.max(sheet.left+8,Math.min(sheet.right-8-menu.offsetWidth,rect.left));
    menu.style.left=left+"px";
    menu.style.maxHeight=Math.max(0,Math.min(320,up?above:below))+"px";
    menu.style.bottom=up?innerHeight-rect.top+6+"px":"auto";
    menu.style.top=up?"auto":rect.bottom+6+"px";
  }
  const observer=new MutationObserver(place);
  observer.observe(root,{childList:true,subtree:true,characterData:true});
  document.addEventListener("selectionchange",place);
  window.addEventListener("resize",place);
  window.addEventListener("scroll",place,true);
  return ()=>{
    observer.disconnect();
    document.removeEventListener("selectionchange",place);
    window.removeEventListener("resize",place);
    window.removeEventListener("scroll",place,true);
  };
}
