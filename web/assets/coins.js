const $=id=>document.getElementById(id);
const api="https://hertzline-market-feed.vercel.app/api/creator?action=coins";
const params=new URLSearchParams(location.search);
const mint=params.get("mint");
const tiles=$("tiles"),status=$("directoryStatus");
const fmt=new Intl.NumberFormat("en-US",{maximumFractionDigits:3});
const when=t=>new Date(t).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});
function el(tag,cls,value) {
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  if(value!=null)n.textContent=value;
  return n;
}
function link(text,href) {
  const a=el("a","",text);a.href=href;
  if(href.startsWith("https:")){a.target="_blank";a.rel="noopener noreferrer";}
  return a;
}
function area(row) {
  const wrap=el("div","tc"), pts=Array.isArray(row.points)?row.points.filter(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)):[], canvas=el("canvas");
  wrap.append(canvas);
  if(!pts.length){wrap.append(el("span","chart-wait","Waiting for a price observation"));return wrap;}
  const caption="Implied market cap in SOL, "+new Date(pts[0][0]).toLocaleString()+" to "+new Date(pts.at(-1)[0]).toLocaleString();
  canvas.setAttribute("aria-label",caption);canvas.setAttribute("role","img");
  const tip=el("span","chart-tip",null);tip.hidden=true;wrap.append(tip);
  let hover=null;
  function draw() {
    const w=wrap.clientWidth,h=wrap.clientHeight;if(!w||!h)return;
    const ratio=Math.min(devicePixelRatio||1,2);
    canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
    const c=canvas.getContext("2d");c.scale(ratio,ratio);
    const vs=pts.map(p=>p[1]),lo=Math.min(...vs),hi=Math.max(...vs);
    const mid=(hi+lo)/2,span=Math.max(hi-lo,Math.abs(mid)*.002,1e-12);
    const x=i=>pts.length===1?w/2:4+(w-8)*(pts[i][0]-pts[0][0])/(pts.at(-1)[0]-pts[0][0]||1);
    const y=i=>h/2-(pts[i][1]-mid)/span*(h-18);
    if(pts.length>1){
      c.beginPath();pts.forEach((_,i)=>i?c.lineTo(x(i),y(i)):c.moveTo(x(i),y(i)));
      const line=new Path2D();pts.forEach((_,i)=>i?line.lineTo(x(i),y(i)):line.moveTo(x(i),y(i)));
      c.lineTo(x(pts.length-1),h);c.lineTo(x(0),h);c.closePath();
      const fill=c.createLinearGradient(0,0,0,h);fill.addColorStop(0,"rgba(228,235,245,.24)");fill.addColorStop(1,"rgba(228,235,245,.015)");
      c.fillStyle=fill;c.fill();c.strokeStyle="#e4ebf5";c.lineJoin="round";c.lineWidth=1.6;c.stroke(line);
    }
    const at=hover??(pts.length-1);
    c.fillStyle="#edf2f7";c.beginPath();c.arc(x(at),y(at),2.6,0,2*Math.PI);c.fill();
  }
  wrap.onpointermove=e=>{
    const bounds=wrap.getBoundingClientRect(), t=pts[0][0]+Math.max(0,Math.min(1,(e.clientX-bounds.left)/bounds.width))*(pts.at(-1)[0]-pts[0][0]);
    hover=pts.reduce((best,p,i)=>Math.abs(p[0]-t)<Math.abs(pts[best][0]-t)?i:best,0);
    tip.textContent=when(pts[hover][0])+" · "+fmt.format(pts[hover][1])+" SOL";tip.hidden=false;draw();
  };
  wrap.onpointerleave=()=>{hover=null;tip.hidden=true;draw();};
  wrap.redraw=draw;
  return wrap;
}
const resize=new ResizeObserver(entries=>entries.forEach(e=>e.target.redraw?.()));
function card(row,detail) {
  const a=el(detail?"article":"a","tile"+(detail?" expanded":""));
  if(!detail)a.href="?mint="+encodeURIComponent(row.mint);
  const top=el("div","th");
  if(row.image && /^https:\/\/(?:hertzline-market-feed\.vercel\.app\/m\/|ipfs\.io\/ipfs\/)/.test(row.image)) {
    const img=el("img","coinmark");img.alt="";img.src=row.image;img.onerror=()=>img.hidden=true;top.append(img);
  }
  top.append(el("b","",row.name),el("i","","$"+row.symbol),el("span","cap",Number.isFinite(row.cap)?fmt.format(row.cap)+" SOL":"—"));
  const plot=area(row), info=el("div","tx");
  const capLabel=el("span","cap-label","Implied cap");
  top.querySelector(".cap").prepend(capLabel);
  info.append(el("span","",row.venue),el("span","",fmt.format(row.walletSol)+" SOL in project wallet"));
  a.append(top,plot,info);
  if(detail){
    if(Array.isArray(row.points)&&row.points.length>1){
      const times=el("div","chart-times");times.append(el("span","",when(row.points[0][0])),el("span","",when(row.points.at(-1)[0])));plot.after(times);
    }
    const dl=el("dl","coin-info");
    const add=(label,value)=>{dl.append(el("dt","",label));const dd=el("dd");dd.append(value);dl.append(dd);};
    add("Mint",link(row.mint,"https://solscan.io/token/"+row.mint));add("Launch route",row.route);
    add("Project wallet",link(row.wallet,"https://solscan.io/account/"+row.wallet));add("Wallet balance",fmt.format(row.walletSol)+" SOL");
    add("Last observation",new Date(row.observedAt).toLocaleString());a.append(dl,link("Trade on pump.fun ↗","https://pump.fun/coin/"+row.mint));
  }
  return a;
}
let rows=[],ready=false,last="",error=false;
$("q").value=params.get("q")||"";
function render(){
  const q=$("q").value.toLowerCase().trim(),sort=$("by").value;
  const visible=rows.filter(r=>mint?r.mint===mint:[r.name,r.symbol,r.mint].some(s=>s.toLowerCase().includes(q)));
  visible.sort((a,b)=>(sort==="cap"?(b.cap??-1)-(a.cap??-1):sort==="wallet"?b.walletSol-a.walletSol:0)||b.listedAt-a.listedAt||a.mint.localeCompare(b.mint));
  $("count").textContent=ready?(q?visible.length+" of "+rows.length:rows.length)+" "+(rows.length===1?"coin":"coins"):"";
  status.hidden=!error&&ready&&visible.length>0;
  status.textContent=error?(ready?"Showing the last loaded launches. Retrying…":"Launch records are unavailable. Retrying…"):
    !ready?"Loading launches…":mint?"Launch not found.":q?"No matching coins.":"No verified launches yet.";
  const key=JSON.stringify(visible);
  if(key===last)return; last=key;resize.disconnect();
  const active=document.activeElement?.getAttribute("href");
  tiles.replaceChildren(...visible.map(row=>card(row,!!mint)));
  tiles.querySelectorAll(".tc").forEach(n=>resize.observe(n));
  if(active)Array.from(tiles.querySelectorAll("a")).find(a=>a.getAttribute("href")===active)?.focus({preventScroll:true});
}
if(mint){$("filters").hidden=true;$("filters").after(link("← All coins",location.pathname));tiles.classList.add("single");}
let loading=false;
async function refresh(){
  if(loading)return;loading=true;
  try{
    const result=new Map();let offset=0;
    do{
      const r=await fetch(api+"&offset="+offset,{cache:"no-store",signal:AbortSignal.timeout(20000)});
      if(!r.ok)throw Error("Directory unavailable");const page=await r.json();
      for(const row of page.coins)result.set(row.mint,row);
      if(page.next!==null&&(!Number.isSafeInteger(page.next)||page.next<=offset))throw Error("Invalid page");
      offset=page.next;
    }while(offset!==null);
    rows=[...result.values()];ready=true;error=false;
  }catch{error=true;}finally{loading=false;render();}
}
if(!mint){$("q").addEventListener("input",render);$("by").addEventListener("change",render);}
refresh();setInterval(()=>{if(!document.hidden)refresh();},20000);
