const points = [];

export function recordQuote(point) {
  if (points.length && point.slot <= points.at(-1).slot) return;
  if (points.length >= 500) points.splice(1,1);
  points.push(point);
}

export function drawQuotes(ctx,width,height) {
  if (!points.length || width<100 || height<130) return;
  const latest=points.at(-1), first=points[0];
  const left=18, right=width-73, top=80, bottom=height-34;
  const prices=points.map(p=>p.price*1e9);
  const low=Math.min(...prices), high=Math.max(...prices);
  const pad=Math.max((high-low)*0.12, high*0.012);
  const y = price => bottom-(price-low+pad)/(high-low+2*pad)*(bottom-top);
  const x = time => left+(time-first.time)/Math.max(1,latest.time-first.time)*(right-left-4);
  const clock = time => new Date(time).toISOString().slice(11,19);
  ctx.save();
  ctx.textAlign="left";
  ctx.font='12px "Geist Mono", monospace';
  ctx.fillStyle="#b3b8c1";
  ctx.fillText("Bonding curve quote",left,top-19);
  ctx.fillStyle="#868b94";
  ctx.fillText("nSOL / token",right-20,top-19);
  for(let tick=0;tick<5;tick++) {
    const price=low-pad+(high-low+2*pad)*tick/4;
    const at=y(price);
    ctx.strokeStyle="#24272c";ctx.beginPath();ctx.moveTo(left,at);ctx.lineTo(right,at);ctx.stroke();
    ctx.fillText(price.toFixed(3),right+5,at+4);
  }
  ctx.setLineDash([4,4]);ctx.strokeStyle="#727984";
  ctx.beginPath();ctx.moveTo(left,y(first.price*1e9));ctx.lineTo(right,y(first.price*1e9));ctx.stroke();
  ctx.setLineDash([]);
  for(const point of points) {
    ctx.beginPath();ctx.arc(x(point.time)+2,y(point.price*1e9),2.6,0,Math.PI*2);
    ctx.fillStyle="#f2f3f4";ctx.fill();
  }
  ctx.fillStyle="#b3b8c1";ctx.fillText((first.launch ? "Launch " : "")+clock(first.time),left,bottom+22);
  if (latest!==first) {
    ctx.textAlign="right";ctx.fillText(clock(latest.time)+" UTC",right,bottom+22);
  }
  ctx.restore();
}
