import { renderMath } from "./render";

// A single object character stands for an equation in short previews. This
// keeps truncation and counts independent of the length of LaTeX commands.
export function MathText({text, math, offset=0}:{text:string;math?:string[];offset?:number}) {
  if(!math?.length) return text;
  return text.split("\uFFFC").map((part,i)=>{
    const latex=math[offset+i-1];
    if(!i) return part;
    return <span key={i}>{latex ?
      <span className="preview-equation" dangerouslySetInnerHTML={{__html:renderMath(latex,false,"html")}}/> :
      "…"}{part}</span>;
  });
}
