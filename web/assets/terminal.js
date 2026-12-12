import { lastOfficial } from "./official-ca.js";
const preview=new URLSearchParams(location.search).get("view")==="chart-preview";
let frame,reference;
async function selectMarket(config){
  if(config?.officialMint){
    reference?.setReferenceActive(false);
    const url=new URL("../c/",import.meta.url);
    url.search=new URLSearchParams({mint:config.officialMint,official:"1",embed:"1"});
    if(!frame){frame=document.createElement("iframe");frame.title="HERTZ market terminal";frame.className="official-frame";document.body.append(frame);}
    if(frame.src!==url.href)frame.src=url.href;
    document.body.classList.add("official-live");return;
  }
  document.body.classList.remove("official-live");frame?.remove();frame=null;
  if(!reference)reference=await import("./beat-market.js?v=runtimeCA");
  reference.setReferenceActive(!frame);
}
if(preview){await import("./chart-preview.js?v=plotpins1");}
else{
  window.addEventListener("hertzline:official",e=>selectMarket(e.detail));
  await selectMarket(lastOfficial());
}
