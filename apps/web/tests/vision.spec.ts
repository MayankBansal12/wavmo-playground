import {attach as attachToChat} from "./attach";
import {expect,test,type Page} from "@playwright/test";
import type {Editor} from "@tiptap/core";

const button=(p:Page,name:string)=>p.getByRole("button",{name,exact:true});
const message=(p:Page)=>p.getByLabel("Message",{exact:true});
async function setup(p:Page,images=0) {
  const calls:Record<string,any>[]=[];
  await p.route("**/api/chat",r=>{
    calls.push(r.request().postDataJSON());
    return r.fulfill({json:{kind:"answer",text:"Private image description."}});
  });
  await p.goto("/playground?start=blank");
  await expect(p.locator(".prose")).toBeFocused({timeout:20000});
  const png=await p.locator(".prose").evaluate((el,n)=>{
    const canvas=document.createElement("canvas");
    canvas.width=200;canvas.height=100;
    const ctx=canvas.getContext("2d")!;
    ctx.fillStyle="red";ctx.fillRect(0,0,100,100);
    ctx.fillStyle="blue";ctx.fillRect(100,0,100,100);
    const src=canvas.toDataURL();
    if(n) (el as HTMLElement & {editor:Editor}).editor.commands.setContent({type:"doc",content:[
      {type:"paragraph",content:[{type:"text",text:"First line"}]},
      ...Array.from({length:n},()=>({type:"image",attrs:{src,size:40,ratio:2,crop:{x:.5,y:0,w:.5,h:1,ratio:2}}})),
      {type:"paragraph",content:[{type:"text",text:"Last line"}]},
    ]});
    return src;
  },images);
  return {calls,png};
}
async function send(p:Page,prompt="Describe the picture") {
  await message(p).fill(prompt);
  await message(p).press("Enter");
}
async function paste(p:Page,png:string) {
  await message(p).evaluate(async(el,url)=>{
    const transfer=new DataTransfer();
    transfer.items.add(new File([await (await fetch(url)).blob()],"image.png",{type:"image/png"}));
    el.dispatchEvent(new ClipboardEvent("paste",{clipboardData:transfer,bubbles:true,cancelable:true}));
  },png);
  await expect(button(p,"Remove image")).toBeVisible();
}
async function pixels(p:Page,src:string) {
  return p.evaluate(async src=>{
    const img=new Image();
    img.src=src;await img.decode();
    const c=document.createElement("canvas");
    c.width=img.naturalWidth;c.height=img.naturalHeight;
    const ctx=c.getContext("2d")!;
    ctx.drawImage(img,0,0);
    const data=ctx.getImageData(0,0,c.width,c.height).data;
    let red=0,blue=0,ink=0;
    for(let i=0;i<data.length;i+=4) {
      if(data[i]-data[i+2]>80)red++;
      if(data[i+2]-data[i]>80)blue++;
      if(data[i]+data[i+1]+data[i+2]<250)ink++;
    }
    return {red,blue,ink,w:c.width,h:c.height};
  },src);
}

test("a pasted screenshot never shares an open document and detaches its history",async({page:p})=>{
  const {calls,png}=await setup(p,1);
  await button(p,"AI assistant").click();
  await paste(p,png);
  await p.getByTitle("Preview attachment").click();
  await expect(p.getByRole("dialog")).toBeVisible();
  await p.keyboard.press("Escape");
  await expect(p.getByRole("dialog")).toHaveCount(0);
  await button(p,"Close assistant").click();
  await button(p,"AI assistant").click();
  await expect(button(p,"Remove image")).toBeVisible();
  expect(calls).toHaveLength(0);
  await send(p);
  await expect(p.locator(".assistant-prose")).toHaveCount(1);
  expect(calls[0].visuals).toEqual([{source:"upload",data:expect.stringMatching(/^data:image\/jpeg;/)}]);
  expect(calls[0].targets).toEqual([]);
  expect(JSON.stringify(calls[0])).not.toContain("First line");
  await send(p,"Say more");
  await expect(p.locator(".assistant-prose")).toHaveCount(2);
  expect(calls[1].history).toHaveLength(1);
  await button(p,"Remove image").click();
  await send(p,"Another topic");
  await button(p,"Send without text").click();
  await expect(p.locator(".assistant-prose")).toHaveCount(3);
  expect(calls[2].visuals).toBeUndefined();
  expect(calls[2].history).toEqual([]);
  await paste(p,png);
  await p.reload();
  await expect(p.locator(".prose")).toBeVisible();
  if(!await message(p).count()) await button(p,"AI assistant").click();
  await expect(message(p)).toBeEditable();
  await expect(button(p,"Remove image")).toHaveCount(0);
});

test("attached pictures send only cropped pixels and never leak into a selected passage",async({page:p})=>{
  const {calls}=await setup(p,1);
  await button(p,"AI assistant").click();
  await send(p);
  await expect(p.locator(".context-offer")).toContainText("1 image");
  expect(calls).toHaveLength(0);
  await button(p,"Send with document").click();
  await expect(p.locator(".assistant-prose")).toBeVisible();
  expect(calls[0].visuals[0].source).toBe("b2");
  expect(await pixels(p,calls[0].visuals[0].data)).toMatchObject({blue:10000,red:0,w:100,h:100});
  await button(p,"Remove context").click();
  await p.locator(".prose").evaluate(el=>(el as HTMLElement & {editor:Editor}).editor.commands.setTextSelection({from:1,to:6}));
  await attachToChat(p,"Attach selection");
  await send(p,"What does this mean?");
  await expect(p.locator(".assistant-prose")).toHaveCount(2);
  expect(calls[1].visuals).toBeUndefined();
  expect(calls[1].editable).toEqual(["First"]);
  expect(calls[1].history).toEqual([]);
});

test("page snapshot captures the editor, excludes cropped pixels, and remains separate from text",async({page:p})=>{
  const {calls}=await setup(p,1);
  await button(p,"AI assistant").click();
  await attachToChat(p,"Visible page");
  await expect(button(p,"Remove image")).toBeVisible({timeout:15000});
  await send(p);
  await expect(p.locator(".assistant-prose")).toBeVisible();
  expect(calls[0].visuals[0].source).toBe("page");
  const result=await pixels(p,calls[0].visuals[0].data);
  expect(result.red).toBe(0);
  expect(result.ink).toBeGreaterThan(40);
  expect(result.blue).toBeGreaterThan(1000);
  expect(calls[0].targets).toEqual([]);
});

test("screen picker takes one synthetic frame and stops sharing before Send",async({page:p})=>{
  const {calls}=await setup(p);
  await p.evaluate(()=>{
    const canvas=document.createElement("canvas");
    canvas.width=240;canvas.height=180;
    const ctx=canvas.getContext("2d")!;
    ctx.fillStyle="blue";ctx.fillRect(0,0,240,180);
    navigator.mediaDevices.getDisplayMedia=async()=>{
      const stream=canvas.captureStream(10);
      const draw=()=>{if(stream.active){ctx.fillRect(0,0,240,180);requestAnimationFrame(draw);}};
      requestAnimationFrame(draw);
      Object.assign(window,{screenTrack:stream.getVideoTracks()[0]});
      return stream;
    };
  });
  await button(p,"AI assistant").click();
  await attachToChat(p,"Screen snapshot…");
  await expect(button(p,"Remove image")).toBeVisible({timeout:12000});
  expect(await p.evaluate(()=>(window as any).screenTrack.readyState)).toBe("ended");
  expect(calls).toHaveLength(0);
  await send(p);
  await expect(p.locator(".assistant-prose")).toBeVisible();
  expect(calls[0].visuals[0].source).toBe("screen");
  expect((await pixels(p,calls[0].visuals[0].data)).blue).toBe(240*180);
});

test("excess photos are identified without blocking text work",async({page:p})=>{
  const {calls}=await setup(p,5);
  await button(p,"AI assistant").click();
  await attachToChat(p,"Attach document");
  await send(p);
  await expect(p.locator(".assistant-prose")).toBeVisible();
  await expect(p.locator(".visual-notice")).toContainText("Image 5 skipped");
  expect(calls[0].visuals.map((v:any)=>v.source)).toEqual(["b2","b3","b4","b5"]);
  expect(calls[0].editable).toEqual(["First line","Last line"]);
});

test("the page snapshot clips offscreen blocks after scrolling",async({page:p})=>{
  const {calls,png}=await setup(p);
  await p.locator(".prose").evaluate((el,src)=>{
    const editor=(el as HTMLElement & {editor:Editor}).editor;
    editor.commands.setContent({type:"doc",content:[
      {type:"image",attrs:{src}},
      ...Array.from({length:40},()=>({type:"paragraph",content:[{type:"text",text:"Visible text line"}]}))
    ]});
  },png);
  await button(p,"AI assistant").click();
  await p.locator(".write-pane").evaluate(el=>{el.scrollTop=el.scrollHeight;});
  await expect(p.locator(".photo-window")).not.toBeInViewport();
  await attachToChat(p,"Visible page");
  await expect(button(p,"Remove image")).toBeVisible({timeout:15000});
  await send(p);
  await expect(p.locator(".assistant-prose")).toBeVisible();
  const result=await pixels(p,calls[0].visuals[0].data);
  expect(result.red+result.blue).toBe(0);
  expect(result.ink).toBeGreaterThan(50);
});

test("permission cancellation preserves the composer without sending anything",async({page:p})=>{
  const {calls}=await setup(p);
  await p.evaluate(()=>{
    navigator.mediaDevices.getDisplayMedia=async()=>{throw new DOMException("Cancelled","NotAllowedError");};
  });
  await button(p,"AI assistant").click();
  await message(p).fill("My unsent message");
  await attachToChat(p,"Screen snapshot…");
  await expect(button(p,"Send message")).toBeEnabled();
  await expect(message(p)).toHaveValue("My unsent message");
  await expect(button(p,"Remove image")).toHaveCount(0);
  expect(calls).toHaveLength(0);
});

test("a shared hand drawing sends a preview without scene data and stays protected",async({page:p})=>{
  const {calls}=await setup(p);
  await p.locator(".prose").evaluate(el=>{
    const editor=(el as HTMLElement & {editor:Editor}).editor;
    editor.commands.setContent({type:"doc",content:[
      {type:"paragraph",content:[{type:"text",text:"Surrounding text"}]},
      {type:"drawing",attrs:{
        svg:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="blue"/></svg>',
        scene:{elements:[{isDeleted:true,text:"Removed secret label"}],appState:{},files:{}}
      }},
      {type:"paragraph"}
    ]});
    editor.commands.setNodeSelection(editor.state.doc.firstChild!.nodeSize);
  });
  await button(p,"AI assistant").click();
  await expect(p.locator(".attached-paper")).toContainText("Drawing");
  await button(p,"Describe this drawing").click();
  await expect(p.locator(".assistant-prose")).toBeVisible();
  expect(calls[0].targets).toEqual([{type:"protectedDrawing",content:["[Drawing]"]}]);
  expect(calls[0].visuals[0].source).toBe("b1");
  expect((await pixels(p,calls[0].visuals[0].data)).blue).toBe(10000);
  expect(JSON.stringify(calls[0])).not.toMatch(/Removed secret label|Surrounding text|<svg/);
  await p.route("**/api/chat",r=>r.fulfill({json:{kind:"proposal",ops:[
    {op:"replace",id:"b1",blocks:[{type:"markdown",text:"Bad replacement"}]}
  ]}}));
  await send(p,"Replace the drawing");
  await expect(p.locator(".desk-chat [role=alert]")).toBeVisible();
  await expect(p.locator(".prose .drawing-node")).toHaveCount(1);
  await expect(p.locator(".review-bar")).toHaveCount(0);
});

test("linked images never block text help or leak URLs to the assistant",async({page:p})=>{
  await p.route("https://example.invalid/**",r=>r.abort());
  const {calls}=await setup(p);
  await p.locator(".prose").evaluate(el=>{
    (el as HTMLElement & {editor:Editor}).editor.commands.setContent({type:"doc",content:[
      {type:"heading",attrs:{level:2},content:[{type:"text",text:"Proofread me"}]},
      {type:"image",attrs:{src:"https://example.invalid/unshared.png",size:30,ratio:1}},
      {type:"paragraph"}
    ]});
  });
  await button(p,"AI assistant").click();
  await attachToChat(p,"Attach document");
  await send(p,"Proofread this");
  await expect(p.locator(".assistant-prose")).toBeVisible();
  await expect(p.locator(".visual-notice")).toContainText("Image 1 under “Proofread me” skipped");
  expect(calls[0].editable).toContain("Proofread me");
  expect(calls[0].visuals).toBeUndefined();
  expect(JSON.stringify(calls[0])).not.toContain("example.invalid");
  await button(p,"Remove context").click();
  await attachToChat(p,"Visible page");
  await expect(p.locator(".chat-compose")).toContainText("Linked images and embeds are excluded");
  await button(p,"Attach document for edits").click();
  await expect(button(p,"Remove context")).toBeVisible();
  await expect(button(p,"Remove image")).toBeVisible();
});
