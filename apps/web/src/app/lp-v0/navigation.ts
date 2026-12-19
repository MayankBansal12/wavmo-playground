// Gate incidental players during jumps, even when a second link interrupts.
let travelling = false;
let cancel: (()=>void) | undefined;
export const navigating = () => travelling;

export function goTo(id:string) {
  const destination=document.getElementById(id==="how-it-feels"?"lamp-player":id);
  if(!destination) return;
  const player=destination.matches("[data-id]")?destination:destination.querySelector<HTMLElement>(":scope > [data-id]");
  const target=player??destination;
  cancel?.();
  travelling=true;
  let settle=0;
  cancel=()=>{
    window.clearTimeout(settle);
    window.removeEventListener("scroll",arm);
    travelling=false;
  };
  function finish() {
    cancel?.();
    window.dispatchEvent(new Event("navigation-settled"));
    const box=target.getBoundingClientRect();
    if(player && box.bottom>0 && box.top<innerHeight) {
      player.dispatchEvent(new Event("play-on-arrival"));
    }
  }
  function arm() {
    window.clearTimeout(settle);
    settle=window.setTimeout(finish,120);
  }
  window.addEventListener("scroll",arm,{passive:true});
  if (player) {
    const box=player.getBoundingClientRect();
    const offset=box.height<=innerHeight?(innerHeight-box.height)/2:96;
    window.scrollTo({top:scrollY+box.top-offset,behavior:"instant"});
  } else {
    // Give the draft the first key in the same gesture that starts the scroll.
    if(id==="your-turn")target.dispatchEvent(new Event("take-pen"));
    const smooth=id==="your-turn" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({block:"start", behavior:smooth?"smooth":"instant"});
  }
  arm();
}
