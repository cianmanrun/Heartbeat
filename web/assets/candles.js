const canvas = document.getElementById("cv");
const context = canvas.getContext("2d");
const fmtPrice = n => Number(n.toPrecision(6)).toString();
let bars = [];
let period = 60;
let quote = "";
let hovered = -1;
let displayed = [];
let spacing = 1;
const left = 16;

export function setCandles(rows, interval, currency) {
  period = interval;
  quote = currency;
  bars = [];
  for (const [time, open, high, low, close] of rows) {
    if (![time, open, high, low, close].every(Number.isFinite) || low <= 0) continue;
    const bucket = Math.floor(time / interval) * interval;
    const last = bars[bars.length - 1];
    if (last && last[0] === bucket) {
      last[2] = Math.max(last[2], high);
      last[3] = Math.min(last[3], low);
      last[4] = close;
    } else bars.push([bucket, open, high, low, close]);
  }
  hovered = -1;
  canvas.dataset.candles = String(bars.length);
  draw();
}

function draw() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!bars.length) return;
  const top = 70, bottom = h - 25, right = w - 65;
  const capacity = Math.max(8, Math.floor((right - left) / 7));
  displayed = bars.slice(-capacity);
  const max = Math.max(...displayed.map(b => b[2])), min = Math.min(...displayed.map(b => b[3]));
  const pad = Math.max((max - min) * 0.1, max * 0.00002);
  const y = n => top + (max + pad - n) / (max - min + 2 * pad) * (bottom - top);
  // Use elapsed time on the horizontal axis so inactive seconds remain visible.
  const end = displayed.at(-1)[0];
  const start = Math.max(displayed[0][0], end - (capacity - 1) * period);
  displayed = displayed.filter(b => b[0] >= start);
  spacing = (right - left) / ((end - start) / period + 1);
  const x = t => left + ((t - start) / period + 0.5) * spacing;
  context.font = '11px "Geist Mono", monospace';
  for (let i = 0; i <= 4; i++) {
    const value = min - pad + (max - min + 2 * pad) * i / 4;
    const pos = y(value);
    context.fillStyle = "#24272c"; context.fillRect(left,pos,right-left,1);
    context.fillStyle = "#868b94"; context.fillText(fmtPrice(value),right+4,pos+3);
  }
  for (const [time,o,hi,lo,c] of displayed) {
    const cx = x(time), width = Math.max(1,Math.min(9,spacing*.7));
    context.fillStyle = c>=o ? "#22ab94" : "#f23645";
    context.fillRect(cx,y(hi),1,Math.max(1,y(lo)-y(hi)));
    context.fillRect(cx-width/2,Math.min(y(c),y(o)),width,Math.max(1,Math.abs(y(c)-y(o))));
  }
  context.fillStyle = "#868b94";
  const timeLabel = t => new Date(t*1000).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",...(period<60?{second:"2-digit"}:{})});
  context.fillText(timeLabel(start),left,h-6);
  const label = timeLabel(end);context.fillText(label,right-context.measureText(label).width,h-6);
  if (hovered >= left && hovered < right) {
    const bar = displayed.reduce((a,b) => Math.abs(x(a[0])-hovered)<Math.abs(x(b[0])-hovered)?a:b);
    canvas.title = timeLabel(bar[0]) + " · " + ["O","H","L","C"].map((k,i)=>k+" "+fmtPrice(bar[i+1])).join("  ") + " " + quote;
    context.fillStyle="#868b94";context.fillRect(x(bar[0]),top,1,bottom-top);
  } else canvas.title = "";
  canvas.setAttribute("aria-label", displayed.length+" candles, last close "+fmtPrice(bars.at(-1)[4])+" "+quote);
}
canvas.addEventListener("pointermove",e=>{hovered=e.clientX-canvas.getBoundingClientRect().left;draw();});
canvas.addEventListener("pointerleave",()=>{hovered=-1;draw();});
new ResizeObserver(draw).observe(canvas);