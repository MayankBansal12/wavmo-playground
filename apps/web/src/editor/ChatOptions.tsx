import { ArrowLeft, BookOpen, Check, MessageSquarePlus, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { files, readDocument, type FileInfo } from "./store";
import { plainText } from "./VersionHistory";
import { switchConversation, type Thread } from "./conversation";

export function ChatOptions({thread,fileId,save,back,initial}:{
  thread:Thread;fileId:string;save:(next:Thread)=>void;back:()=>void;
  initial:"chats"|"reference";
}) {
  const [page,setPage]=useState<"chats"|"reference"|"preferences">(initial);
  const [docs,setDocs]=useState<FileInfo[]>([]);
  const [error,fail]=useState("");
  const [prefs,update]=useState(thread.preferences ?? "");
  useEffect(()=>{
    if(page==="reference") files().then(all=>setDocs(all.filter(f=>!f.archived && f.id!==fileId)
      .sort((a,b)=>b.modified-a.modified))).catch(()=>fail("Couldn’t open your documents."));
  },[fileId,page]);
  const [selected,choose]=useState<FileInfo>();
  useEffect(()=>{
    if(!selected) return;
    let active=true;
    readDocument(selected.id).then(({doc})=>{
      if(!active) return;
      const text=doc && plainText(doc);
      if(!text?.trim() || text.length>40000) {
        fail(text?.trim()?"Choose a shorter reference (up to 40,000 characters).":"This document is empty.");
        choose(undefined);
        return;
      }
      save({...thread,reference:{id:crypto.randomUUID(),label:selected.name||selected.title,text}});
    }).catch(()=>{if(active) { fail("Couldn’t open that document.");choose(undefined); }});
    return ()=>{active=false;};
  },[selected]);
  return <section className="chat-options">
    <button onClick={back}><ArrowLeft size={15}/>Back to chat</button>
    {page==="chats" ? <>
      <button onClick={()=>save(switchConversation(thread))}><MessageSquarePlus size={16}/>New conversation</button>
      <button onClick={()=>setPage("preferences")}><SlidersHorizontal size={16}/>Writing preferences</button>
      <small>Conversations in this document</small>
      <button disabled><Check size={15}/>{thread.turns[0]?.prompt||thread.draft||"Current conversation"}</button>
      {thread.archive?.map(item=><button key={item.id} onClick={()=>save(switchConversation(thread,item))}>
        {item.recovery && "From another tab · "}{item.turns[0]?.prompt||item.draft||"Untitled conversation"}
      </button>)}
    </> : page==="preferences" ? <>
      <label htmlFor="style-notes">Writing preferences</label>
      <p>Sent with each message in this document, across conversations.</p>
      <textarea id="style-notes" maxLength={1000} rows={5} value={prefs} placeholder="Use British English. Keep sentences short." onChange={e=>update(e.target.value)}/>
      <button className="save-prefs" onClick={()=>save({...thread,preferences:prefs.trim()})}>Save preferences</button>
    </> : <>
      <strong>Reference a document</strong>
      <p>Its saved text will be included with messages until you remove it. The assistant can only edit the current document.</p>
      {!docs.length && <small>No other documents available</small>}
      {docs.map(item=><button key={item.id} disabled={!!selected} onClick={()=>choose(item)}>
        <BookOpen size={15}/>{item.name||item.title}
      </button>)}
    </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
