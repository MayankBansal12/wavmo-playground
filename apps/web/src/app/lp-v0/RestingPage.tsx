import katex from "katex";
// Only the rules this static maths uses (lp-v0/assets/katex/critical.py), so the
// formula is styled at first paint; the editor brings the full sheet.
import "./katex-rest.css";
import { drawing } from "./model";
import { pages, type Moment } from "./recording";
import styles from "./rest.module.css";

// The same final document supplies both the static HTML and editor handoff.
// Only local, fixed demo content is serialized here.
export function RestingPage({id}:{id:Moment}) {
  const doc=pages[id].content!;
  const line=(index:number)=>doc[index].content?.map(node=>node.text).join("");
  if(id==="opinion")return <div className={styles.opinion}>
    <p><u>{doc[0].content![0].text}</u>{doc[0].content![1].text}</p>
    <p>{line(1)}</p>
  </div>;
  return <div className={styles.page}>
    <h3>{line(0)}</h3>
    <p>{line(1)}</p>
    {id==="lamp"?<>
      <div className={styles.sketch} dangerouslySetInnerHTML={{__html:doc[2].attrs!.svg}} />
      <div className={styles.model}>
        <div className={styles.lamp} dangerouslySetInnerHTML={{__html:drawing.replaceAll('id="','id="rest-').replace("url(#light)","url(#rest-light)")}}/>
        <div className={styles.meter}>Lamp <i/><span><small>Light on the page</small><strong>1,200</strong> lux</span></div>
      </div>
    </>:<>
      <div className={styles.formula} dangerouslySetInnerHTML={{__html:katex.renderToString(doc[2].attrs!.latex,{displayMode:true})}}/>
      <div className={styles.task}>{doc[3].content![0].content![0].content![0].text}</div>
    </>}
  </div>;
}
