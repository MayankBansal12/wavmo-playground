import { BookOpen, FileText, ImagePlus, Monitor, Paperclip, Scan, X } from "lucide-react";
import { Menu } from "@base-ui/react/menu";
import { useRef } from "react";
import { screenSnapshot, upload, visiblePage, type Snapshot } from "./vision";

export function AttachMenu({editor,attach,disabled,context,reference,selection}:{
  editor:()=>HTMLElement;attach:(capture:Promise<Snapshot>)=>void;disabled:boolean;
  context?:()=>void;reference:()=>void;selection:boolean;
}) {
  const picker=useRef<HTMLInputElement>(null);
  return <Menu.Root modal={false}>
    <Menu.Trigger className="context-chip" disabled={disabled}><Paperclip size={14}/>Attach</Menu.Trigger>
    <input hidden ref={picker} type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={e=>{
      const file=e.target.files?.[0];
      if(file) attach(upload(file));
      e.target.value="";
    }}/>
    <Menu.Portal><Menu.Positioner className="file-position" side="top" align="start" sideOffset={8}>
      <Menu.Popup className="menu-list" finalFocus={false}>
        {context && <Menu.Item onClick={context}><FileText size={16}/>{selection?"Attach selection":"Attach document"}</Menu.Item>}
        <Menu.Item onClick={()=>picker.current?.click()}><ImagePlus size={16}/>Choose image…</Menu.Item>
        <Menu.Item onClick={()=>attach(visiblePage(editor()))}><Scan size={16}/>Visible page</Menu.Item>
        {typeof navigator.mediaDevices?.getDisplayMedia==="function" && !matchMedia("(pointer:coarse)").matches &&
          <Menu.Item onClick={()=>attach(screenSnapshot())}><Monitor size={16}/>Screen snapshot…</Menu.Item>}
        <Menu.Item onClick={reference}><BookOpen size={16}/>Reference another document</Menu.Item>
      </Menu.Popup>
    </Menu.Positioner></Menu.Portal>
  </Menu.Root>;
}

export function SnapshotChip({image,remove,disabled}:{image:Snapshot;remove:()=>void;disabled:boolean}) {
  const preview=useRef<HTMLDialogElement>(null);
  const label={page:"Page snapshot",upload:"Image",screen:"Screen snapshot"}[image.source];
  return <div className="snapshot-chip">
    <button title="Preview attachment" onClick={()=>preview.current?.showModal()}><img alt="" src={image.data}/>{label}</button>
    <button className="bare-icon" aria-label="Remove image" title="Remove image" onClick={remove} disabled={disabled}><X size={14}/></button>
    <dialog ref={preview} onKeyDown={e=>e.stopPropagation()} aria-label="Attachment preview" onClick={()=>preview.current?.close()}>
      <button className="bare-icon" aria-label="Close preview"><X size={18}/></button>
      <img alt={label} src={image.data}/>
    </dialog>
  </div>;
}
