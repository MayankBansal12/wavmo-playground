import type { Editor } from "@tiptap/core";
import { renderDocument } from "./render";
import { BASE_CSS, BUILT_IN_VIEWS } from "./views";

// Browser print, Save to PDF and the menu all use the committed document.
// Never clone the app DOM, which includes chat, private inputs and previews.
export function installPrint(getEditor:()=>Editor|null) {
  const page=document.createElement("div");
  page.className="writing-print";
  const clear=()=>{page.remove();page.replaceChildren();};
  function prepare() {
    clear();
    const editor=getEditor();
    if(!editor || editor.isDestroyed) return;
    const style=document.createElement("style");
    style.media="print";
    style.textContent=BASE_CSS+BUILT_IN_VIEWS[0].css+`
      @page { margin:16mm; }
      .writing-print .doc { max-width:none; padding:0; font:12pt/1.55 "DM Sans",sans-serif; color:#171719; }
      .doc :is(h1,h2,h3) { break-after:avoid; }
      .doc :is(tr,figure) { break-inside:avoid; }
      .doc :is(pre,div.math,.table-wrap) { overflow:visible !important; }
      .doc pre { white-space:pre-wrap !important; overflow-wrap:anywhere; }
      .doc table { table-layout:fixed; }
      .doc :is(th,td) { min-width:0; overflow-wrap:anywhere; }
      .doc img { max-height:75vh; object-fit:contain; }
      .doc .image img { max-height:none; }
    `;
    const template=document.createElement("template");
    template.innerHTML=renderDocument(editor.getJSON());
    // Don't start a second copy of an interactive widget during printing.
    for(const widget of template.content.querySelectorAll("iframe"))
      widget.replaceWith("Interactive content available in the HTML export.");
    page.append(style,template.content);
    document.body.append(page);
  }
  window.addEventListener("beforeprint",prepare);
  window.addEventListener("afterprint",clear);
  return ()=>{
    window.removeEventListener("beforeprint",prepare);
    window.removeEventListener("afterprint",clear);
    clear();
  };
}
