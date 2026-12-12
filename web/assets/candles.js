function Ht(e, t) {
  let n = e - t * 1e3;
  return n >= -1e3 && n <= 3e3 ? e : t * 1e3;
}
let heartbeat = false;
const eventNames = ["Trader", "Heartbeat step", "Heartbeat support", "Heartbeat return", "Heartbeat buy", "Heartbeat burn"];
var c = (e) => document.getElementById(e),
  Ee = 1,
  Le = "SOL",
  Ye = "USD",
  an = ["Trade", "", "", "", "Buy", ""],
  A = {
    bg: "#0a0a0b",
    fg: "#f2f3f4",
    muted: "#868b94",
    faint: "#555a63",
    hair: "#24272c",
    hb: "#f2f3f4",
    hbUp: "#f2f3f4",
    hbDown: "#7d838d",
    volP: "#3b4047",
    volM: "#f2f3f4",
    up: "#22ab94",
    down: "#f23645",
    burn: "#ff7a3d",
    labelFont: '500 12px "Geist Mono", ui-monospace, monospace',
    axisFont: '11px "Geist Mono", ui-monospace, monospace',
  },
  eventPaths = [
    "", "M1 7h3V4h3V1h2", "M1.5 8.5h7M5 6.5v-5m-2 2 2-2 2 2",
    "M8.5 2v3H2m2.5-2.5L2 5l2.5 2.5", "M5 8.5v-7m-3 3 3-3 3 3",
    "M5.5 1c.5 2-1.7 2.7-.8 4.3.8-.2 1.3-1 1.5-1.7 1 .9 1.8 2 1.6 3.2-.2 1.4-1.3 2.3-2.8 2.3S2.3 8 2.3 6.5C2.3 4.7 4 3.7 5.5 1Z",
  ],
  sn = eventPaths.map((path, type) => path && eventIcon(path, type)),
  p = 32768,
  l = 0,
  H = 0,
  D = new Float64Array(p),
  Te = new Uint32Array(p),
  P = new Float32Array(p),
  Y = new Float64Array(p),
  re = new Float32Array(p),
  k = new Uint8Array(p),
  V = new Uint8Array(p),
  S = (e, t) => {
    let n = new e.constructor(t);
    return (n.set(e), n);
  };
function gt(e, t) {
  (l === p &&
    ((p *= 2),
    (D = S(D, p)),
    (Te = S(Te, p)),
    (P = S(P, p)),
    (Y = S(Y, p)),
    (re = S(re, p)),
    (k = S(k, p)),
    (V = S(V, p))),
    (D[l] = e.getFloat64(t, !0)),
    (Te[l] = e.getUint32(t + 8, !0)),
    (P[l] = e.getFloat32(t + 16, !0)),
    (Y[l] = e.getFloat32(t + 20, !0)),
    (re[l] = e.getFloat32(t + 24, !0)));
  let n = e.getUint8(t + 28),
    o = e.getUint8(t + 29);
  ((k[l] = n), (V[l] = n & 1 && !(n & 2) && o === 1 ? 4 : o), l++);
}
var Ne = { fees: 0, hbVol: 0, burnedTok: 0 },
  y = 16384,
  f = 0,
  E = 1,
  U = new Int32Array(y),
  ze = new Float64Array(y),
  Z = new Float64Array(y),
  ee = new Float64Array(y),
  K = new Float64Array(y),
  Ae = new Float32Array(y),
  me = new Float32Array(y),
  Ge = new Uint8Array(y),
  qe = new Int32Array(y),
  Se = new Int32Array(y),
  yt = -1e9,
  Rt = -1,
  ln = 0.2,
  cn = [...document.querySelectorAll("#tm i")],
  fn = c("nbI"),
  un = c("nbF");
function dn(e) {
  let t = l ? Math.max(0, Math.min(1, 1 - (e - yt) / 1e3)) : 0,
    n = t.toFixed(2);
  ($(fn, n.slice(0, 3)), $(un, n.slice(3)));
  let o = Math.min(5, Math.ceil(t / ln - 1e-9));
  if (o !== Rt) {
    Rt = o;
    for (let r = 0; r < 5; r++) cn[r].className = r < o ? "on" : "";
  }
}
var te = 9,
  hn = [2.667, 1.778, 1.333],
  mn = 28,
  Xt = 64,
  ne = 0,
  j = 0,
  Je = 1,
  _ = te,
  u = NaN,
  w = 0,
  x = NaN,
  ie = !0,
  Oe = !1,
  N = null,
  m = null,
  oe = -1,
  Fe = -1,
  G = 0,
  ke = NaN,
  de = NaN,
  C = NaN,
  W = NaN,
  ye = 0,
  we = 0,
  he = 0,
  Ce = 0,
  Qe = 0,
  _t = 0,
  wt = () => ne - Xt,
  xt = () => ne - Xt - mn;
function Mt(e, t) {
  if (V[e] === 5 && P[e] === 0) {
    f && (Se[f - 1] = e + 1);
    return;
  }
  let n = Math.floor(Ht(D[e], Te[e]) / 1e3 / E),
    o = heartbeat && P[e] < 0.001 && f ? K[f - 1] : Y[e],
    r = f - 1;
  if (r < 0 || U[r] < n) {
    (f === y &&
      ((y *= 2),
      (U = S(U, y)),
      (ze = S(ze, y)),
      (Z = S(Z, y)),
      (ee = S(ee, y)),
      (K = S(K, y)),
      (Ae = S(Ae, y)),
      (me = S(me, y)),
      (Ge = S(Ge, y)),
      (qe = S(qe, y)),
      (Se = S(Se, y))),
      (r = f++),
      (U[r] = n));
    const open = heartbeat && r ? K[r - 1] : o;
    ((ze[r] = open),
      (Z[r] = Math.max(open, o)),
      (ee[r] = Math.min(open, o)),
      (Ae[r] = 0),
      (me[r] = 0),
      (Ge[r] = 0),
      (qe[r] = e),
      t &&
        ((G = o),
        !ie &&
          w < r &&
          w >= r - 1 - 1e-6 &&
          (oe >= 0 || m ? (Oe = !0) : (w = r))));
  } else (o > Z[r] && (Z[r] = o), o < ee[r] && (ee[r] = o));
  K[r] = o;
  Se[r] = e + 1;
  if (heartbeat) {
    (k[e] & 1 ? me : Ae)[r] += P[e];
    if (!(k[e] & 1)) Ge[r] = 1;
    else if (t) Qe = Math.max(Qe, V[e] === 1 ? 0.6 : 1);
  } else {
    (k[e] & 2 ? Ae : me)[r] += P[e];
    Ge[r] = 1;
  }
}
function Kt() {
  markerSignature = "";
  if (!f) {
    hideMarker();
    lane.replaceChildren();
    markerRecords.clear();
  }
  ((ie = f * te < xt()),
    (_ = te),
    (u = x = NaN),
    (w = f - 1),
    (Oe = !1),
    (N = null),
    (ke = de = C = W = NaN),
    (we = he = 0),
    (G = f ? K[f - 1] : 0),
    (L = -1),
    (Be = ""));
}
function At() {
  f = 0;
  for (let e = 0; e < l; e++) Mt(e, !1);
  Kt();
}
function Gt(e) {
  ((E = e), At());
}
var pe = !1,
  Nt = -1,
  Xe = null,
  et = [60, 180, 300, 900, 1800, 3600, 7200, 14400, 43200, 86400];
function St() {
  if (l < 2) return et[0];
  let e = (D[l - 1] - D[0]) / 1e3,
    t = Math.max(8, Math.floor(xt() / te));
  for (let n of et) if (e / n + 1 <= t) return n;
  return et[et.length - 1];
}
function pn() {
  let e = f,
    t = ie,
    n = L;
  (pe && (E = St()), (f = 0));
  for (let r = 0; r < l; r++) Mt(r, !1);
  if (t || pe) {
    (Kt(), (L = n));
    return;
  }
  let o = f - e;
  ((w += o),
    x === x && (x += o),
    N && (N.p += o),
    m && m.ri0 != null && (m.ri0 += o),
    (G = f ? K[f - 1] : 0),
    (Be = ""));
}
function gn(e) {
  pe = e === "all";
  let t = pe ? St() : +e;
  (pe || t !== E) && Gt(t);
}
var zt = (e) => {
    let t = 0,
      n = f - 1;
    for (; t <= n; ) {
      let o = (t + n) >> 1;
      if (U[o] === e) return o;
      U[o] < e ? (t = o + 1) : (n = o - 1);
    }
    return -1;
  },
  qt = () => {
    ((w = f - 1), (Oe = !1));
  },
  Jt = () => {
    ie && ((ie = !1), (_ = u), (w = x));
  },
  yn = [...document.querySelectorAll("#mark path")],
  wn = "cubic-bezier(.2,.7,.2,1)";
function xn(e) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (let t of yn)
    t.animate(
      [
        { transform: "scaleY(1)" },
        { transform: `scaleY(${1 + 0.34 * e})`, offset: 0.25 },
        { transform: "scaleY(1)" },
      ],
      { duration: 300, delay: Number(t.style.getPropertyValue("--k")) * 7, easing: wn },
    );
}
var Re = (e, t) => {
    e._t !== t && ((e._t = t), (e.textContent = t));
  },
  $ = (e, t) => {
    if (e._t === t) return;
    let n = e._t;
    if (((e._t = t), n == null || n.length !== t.length)) {
      let o = "";
      for (let r = 0; r < t.length; r++) {
        let a = t[r];
        o +=
          a >= "0" && a <= "9"
            ? "<b>" + a + "</b>"
            : '<b class="p">' + a + "</b>";
      }
      e.innerHTML = o;
      return;
    }
    for (let o = 0; o < t.length; o++)
      if (t[o] !== n[o]) {
        let r = t[o],
          a = e.children[o];
        ((a.textContent = r), (a.className = r >= "0" && r <= "9" ? "" : "p"));
      }
  },
  I = {
    volI: c("volI"),
    volF: c("volF"),
    volS: c("volS"),
    feeI: c("feeI"),
    feeF: c("feeF"),
    feeS: c("feeS"),
    burnI: c("burnI"),
    burnF: c("burnF"),
    burnS: c("burnS"),
    supI: c("supI"),
    supF: c("supF"),
    supS: c("supS"),
  },
  tt = (e) => Math.floor(e).toLocaleString("en-US");
var ct = 0,
  M = c("cv"),
  i = M.getContext("2d", { alpha: !0 });
function Qt() {
  ((Je = window.devicePixelRatio || 1),
    (ne = M.clientWidth),
    (j = M.clientHeight),
    (Xt = ne < 500 ? 90 : 108),
    (M.width = Math.round(ne * Je)),
    (M.height = Math.round(j * Je)));
}
new ResizeObserver(Qt).observe(M);
Qt();
function dollarCap(value) {
  if (value >= 1e6) return "$" + (value / 1e6).toFixed(2) + "M";
  if (value >= 1e3) return "$" + (value / 1e3).toFixed(1) + "K";
  return "$" + value.toFixed(2);
}
var ot = (e) => heartbeat ? dollarCap(e) : (Ye === "USD" ? "$" : "") + Number(e.toPrecision(6)),
  An = ot,
  Sn = (e) =>
    e < 0.001
      ? "<0.001"
      : e >= 100
        ? e.toFixed(0)
        : e >= 1
          ? e.toFixed(2)
          : e.toFixed(3),
  Fn = [
    5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600,
    43200, 86400,
  ],
  De = (e) => String(e).padStart(2, "0"),
  jt = (e) => {
    let t = new Date(e * 1e3);
    return (
      De(t.getHours()) + ":" + De(t.getMinutes()) + ":" + De(t.getSeconds())
    );
  },
  L = -1,
  Ft = 0,
  Lt = (e) => {
    let t = Math.round(x - (wt() - e) / u + 0.5);
    return t >= 0 && t < f ? t : -1;
  },
  dt = (e) => k[e] & 1 && V[e] !== 5 && re[e] * Y[e] >= 0.001;
function eventIcon(path, type) {
  return `<svg aria-hidden="true" viewBox="0 0 10 10" class="event-icon event-${type}"><path d="${path}" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
const sellIcon = eventIcon("M5 1.5v7m-3-3 3 3 3-3", 3);
c("buyLegend").insertAdjacentHTML("afterbegin", sn[4]);
c("sellLegend").insertAdjacentHTML("afterbegin", sellIcon);
const eventLabels = ["", "Step", "Support", "Return", "Buy", "Burn"];
const lane = c("chartEvents");
const detail = c("eventDetail");
const markerRecords = new Map();
let markerSignature = "";
let activeMarker = null;

function showMarker(button) {
  activeMarker = button;
  detail.textContent = button.getAttribute("aria-label");
  detail.hidden = false;
  const center = button.offsetLeft + button.offsetWidth / 2;
  detail.style.left = Math.max(4, Math.min(ne - detail.offsetWidth - 4, center - detail.offsetWidth / 2)) + "px";
}
function hideMarker() {
  activeMarker = null;
  detail.hidden = true;
}
lane.addEventListener("pointerover", event => {
  const button = event.target.closest("button");
  if (button) showMarker(button);
});
lane.addEventListener("pointerleave", () => {
  if (!lane.contains(document.activeElement)) hideMarker();
});
lane.addEventListener("focusin", event => showMarker(event.target));
lane.addEventListener("focusout", hideMarker);
lane.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (button) showMarker(button);
});
document.addEventListener("pointerdown", event => {
  if (!lane.contains(event.target)) hideMarker();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") hideMarker();
});

function renderEvents(first, last, xAt, volumeHeight) {
  const bottom = Math.round(volumeHeight + 24);
  lane.style.bottom = bottom + "px";
  detail.style.bottom = (bottom + 27) + "px";
  const groupSize = Math.max(1, Math.ceil(52 / u));
  const signature = [first,last,Math.round(xAt(first)),Math.round(u * 1000),E,H,l,ne].join("/");
  if (signature === markerSignature) return;
  markerSignature = signature;
  const visible = new Set();
  for (let start = first; start <= last;) {
    const group = Math.floor(start / groupSize);
    const end = Math.min(last, (group + 1) * groupSize - 1);
    const counts = [0,0,0,0,0,0];
    let firstTime = 0, lastTime = 0, left = 0, right = 0;
    for (let bucket = start; bucket <= end; bucket++) {
      const px = xAt(bucket);
      if (px < 0 || px > ne - Xt) continue;
      for (let row = qe[bucket]; row < Se[bucket]; row++) {
        if (heartbeat && !(k[row] & 1)) continue;
        const type = heartbeat ? V[row] : (k[row] & 2 ? 3 : 4);
        if (type < 1 || type > 5) continue;
        if (!firstTime) { firstTime = D[row]; left = px; }
        lastTime = D[row];
        right = px;
        counts[type]++;
        if (dt(row) && !(k[row] & 2)) counts[5]++;
      }
    }
    start = end + 1;
    if (!firstTime) continue;
    const key = [E, groupSize, group].join("/");
    visible.add(key);
    let button = markerRecords.get(key);
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      lane.append(button);
      markerRecords.set(key, button);
    }
    const types = [4,2,1,3,5].filter(type => counts[type]);
    const count = types.reduce((sum,type) => sum + counts[type], 0);
    const primary = counts[5] ? 5 : types.reduce((a,b) => counts[a] >= counts[b] ? a : b);
    const icon = !heartbeat && primary === 3 ? sellIcon : sn[primary];
    const badge = count > 99 ? "99+" : String(count);
    const content = icon + (count > 1 ? "<span>" + badge + "</span>" : "");
    if (button.dataset.badge !== primary + "/" + badge) {
      button.innerHTML = content;
      button.dataset.badge = primary + "/" + badge;
    }
    const names = types.map(type => (!heartbeat && type === 3 ? "Sell" : eventLabels[type]) + " " + counts[type]);
    const time = jt(firstTime / 1000), until = jt(lastTime / 1000);
    button.setAttribute("aria-label", (time === until ? time : time + " \u2013 " + until) + " \u00b7 " + names.join(" \u00b7 "));
    // Center each badge in its own occupied span; cap its width at the available span.
    const groupLeft = xAt(group * groupSize) - u / 2;
    const groupRight = groupLeft + u * groupSize;
    const width = Math.min(count > 1 ? 43 : 24, groupRight - groupLeft - 2);
    const position = Math.min(groupRight - width - 1, Math.max(groupLeft + 1, (left + right - width) / 2));
    button.style.width = width + "px";
    button.style.left = Math.round(position) + "px";
  }
  for (const [key, button] of markerRecords) {
    if (!visible.has(key)) {
      if (activeMarker === button) hideMarker();
      button.remove();
      markerRecords.delete(key);
    }
  }
  if (activeMarker) showMarker(activeMarker);
}
function drawPriceArea(first, last, xAt, yAt, baseline) {
  if (first > last) return;
  const line = new Path2D();
  line.moveTo(xAt(first), yAt(first));
  for (let index = first + 1; index <= last; index++) {
    line.lineTo(xAt(index), yAt(index));
  }
  const area = new Path2D(line);
  area.lineTo(xAt(last), baseline);
  area.lineTo(xAt(first), baseline);
  area.closePath();
  const fill = i.createLinearGradient(0, 0, 0, baseline);
  fill.addColorStop(0, "rgba(228, 235, 245, 0.24)");
  fill.addColorStop(1, "rgba(228, 235, 245, 0.015)");
  i.save();
  i.fillStyle = fill;
  i.fill(area);
  i.lineWidth = 1.7;
  i.lineJoin = "round";
  i.strokeStyle = A.fg;
  i.stroke(line);
  if (last === f - 1) {
    i.beginPath();
    i.arc(xAt(last), yAt(last), 2.7, 0, Math.PI * 2);
    i.fillStyle = A.fg;
    i.fill();
  }
  i.restore();
}
function axisValue(value, step) {
  let divisor = 1, suffix = "";
  if (heartbeat && value >= 1e6) { divisor = 1e6; suffix = "M"; }
  else if (heartbeat && value >= 1e3) { divisor = 1e3; suffix = "K"; }
  const precision = Math.max(0, Math.ceil(-Math.log10(step / divisor) - 1e-9));
  const number = precision > 9 ? value.toExponential(3) : (value / divisor).toFixed(precision);
  return (heartbeat || Ye === "USD" ? "$" : "") + number + suffix;
}

function drawValueScale(right, top, bottom, yAt, latestY, crossY) {
  const high = de * Ee, low = ke * Ee;
  const height = yAt(ke) - yAt(de);
  if (!(height > 0 && high > low)) return;
  const target = (high - low) * Math.max(33, (bottom - top) / 5) / height;
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 5, 10].find(factor => factor * magnitude >= target) * magnitude;
  if (!(step > 0 && Number.isFinite(step))) return;
  const maxValue = high + (yAt(de) - top) * (high - low) / height;
  const minValue = Math.max(0, low - (bottom - yAt(ke)) * (high - low) / height);
  i.save();
  i.font = A.axisFont;
  i.textAlign = "right";
  i.textBaseline = "middle";
  i.fillStyle = A.muted;
  i.fillText(heartbeat ? "MCAP / USD" : "PRICE / " + Ye, ne - 6, top - 11);
  const first = Math.ceil(minValue / step);
  const count = Math.min(12, Math.floor(maxValue / step) - first + 1);
  for (let index = 0; index < count; index++) {
    const value = (first + index) * step;
    const y = Math.round(yAt(value / Ee)) + 0.5;
    if (Math.abs(y - latestY) < 15 || Math.abs(y - crossY) < 14) continue;
    i.strokeStyle = A.hair;
    i.lineWidth = 1;
    i.beginPath();
    i.moveTo(0, y);
    i.lineTo(right, y);
    i.stroke();
    i.fillText(axisValue(value, step), ne - 6, y, ne - right - 10);
  }
  i.restore();
}

function drawLatestValue(right, y, value) {
  i.save();
  i.beginPath();
  i.strokeStyle = A.muted;
  i.lineWidth = 1;
  i.setLineDash([3, 5]);
  i.moveTo(0, Math.round(y) + 0.5);
  i.lineTo(right, Math.round(y) + 0.5);
  i.stroke();
  i.fillStyle = A.fg;
  i.fillRect(right, Math.round(y) - 9, ne - right - 2, 19);
  i.textBaseline = "middle";
  i.textAlign = "center";
  i.font = A.axisFont;
  i.fillStyle = A.bg;
  i.fillText("Last " + ot(value), (right + ne - 2) / 2, y + 1, ne - right - 9);
  i.restore();
}
function Ln(e, t) {
  if ((i.setTransform(Je, 0, 0, Je, 0, 0), i.clearRect(0, 0, ne, j), !f))
    return;
  let n = wt(),
    o = xt();
  if (ie)
    if (f * te >= o) ((ie = !1), (_ = te), (w = f - 1));
    else {
      _ = te;
      for (let s of hn)
        if ((f + 1) * te * s <= o) {
          _ = te * s;
          break;
        }
    }
  (u !== u ? (u = _) : (u += (_ - u) * (1 - Math.exp(-e / (N ? 60 : 150)))),
    ie
      ? (w = x = o / u - 1)
      : N
        ? ((w = x = N.p + (n - N.x) / u),
          Math.abs(u - _) < 0.02 && ((u = _), (N = null)))
        : ((w = Math.max(
            Math.min(2, f - 1),
            Math.min(w, f - 1 + (0.85 * o) / u),
          )),
          m || x !== x
            ? (x = w)
            : ((x += (w - x) * (1 - Math.exp(-e / 85))),
              Math.abs(w - x) < 0.002 && (x = w))));
  let r = (s) => n - (x - s) * u - u / 2,
    a = Math.min(f - 1, Math.ceil(x + 0.5)),
    d = Math.max(0, Math.floor(x - n / u) - 1),
    B = Math.max(28, Math.min(190, Math.round(j * 0.22))),
    ae = 24,
    T = Math.min(34, Math.round(j * 0.09)),
    Ue = j - ae - B - 32,
    O = 1 / 0,
    R = -1 / 0,
    se = 0;
  for (let s = d; s <= a; s++) {
    O = Math.min(O, K[s]);
    R = Math.max(R, K[s]);
    let b = Ae[s] + me[s];
    b > se && (se = b);
  }
  a < d && (O = R = K[f - 1]);
  let z = Math.max(R - O, R * 0.002, Number.EPSILON),
    vt = (!!m && m.moved) || !!N || t - Ft < 350;
  C !== C
    ? ((W = R + z * 0.15),
      (C = O - z * 0.15),
      (ke = C),
      (de = W),
      (ye = 0),
      (he = we = se * 1.1))
    : vt
      ? ((W = R + z * 0.15), (C = O - z * 0.15), (he = se * 1.1), (ye = Ce = 0))
      : (R > W || O < C
          ? (R > W && (W = R + z * 0.22), O < C && (C = O - z * 0.22), (ye = 0))
          : W - C > 2.4 * z
            ? ((ye += e),
              ye > 3500 && ((W = R + z * 0.15), (C = O - z * 0.15), (ye = 0)))
            : (ye = 0),
        se > he
          ? ((he = se * 1.1), (Ce = 0))
          : se < he * 0.4
            ? ((Ce += e), Ce > 3500 && ((he = se * 1.15), (Ce = 0)))
            : (Ce = 0));
  {
    let s = 1 - Math.exp(-e / (vt ? 90 : 200));
    ((ke += (C - ke) * s), (de += (W - de) * s), (we += (he - we) * s));
  }
  let It = Ue - 2 * T,
    be = (s) => ae + T + ((de - s) / (de - ke)) * It,
    le = Math.max(1, Math.round(u * 0.72)),
    Ct = j - 24,
    ve = -1,
    at = !!m && m.moved;
  const latestVisible = r(f - 1) >= 0 && r(f - 1) <= n;
  const latestY = latestVisible ? be(G) : NaN;
  const crossY = oe >= 0 && !at && Fe > ae && Fe < ae + Ue ? Fe : NaN;
  // Draw the grid first so the price curve stays above it.
  drawValueScale(n, ae + 12, ae + Ue - 6, be, latestY, crossY);
  i.save();
  i.beginPath();
  i.rect(0, 0, n, j);
  i.clip();
  if (L >= 0) {
    let s = zt(L);
    s >= d && s <= a && (ve = s);
  } else if (oe >= 0 && !at) {
    let s = Lt(oe);
    s >= d && s <= a && (ve = s);
  }
  if (
    (ve >= 0 &&
      ((i.globalAlpha = L >= 0 ? 0.11 : 0.07),
      (i.fillStyle = A.fg),
      i.fillRect(Math.round(r(ve) - u / 2), 0, Math.ceil(u), j - 4),
      (i.globalAlpha = 1)),
    we > 0)
  )
    for (let s = a; s >= d; s--) {
      let b = Math.round(r(s) - le / 2),
        g = Ae[s] > 0 ? Math.max(1.5, (Ae[s] / we) * B) : 0,
        h = me[s] > 0 ? Math.max(1.5, (me[s] / we) * B) : 0;
      (g && ((i.fillStyle = A.volP), i.fillRect(b, Ct - g, le, g)),
        h && ((i.fillStyle = A.volM), i.fillRect(b, Ct - g - h, le, h)));
    }
  const pointY = index => be(index === f - 1 ? G : K[index]);
  drawPriceArea(d, a, r, pointY, ae + Ue);
  i.restore();
  renderEvents(d, a, r, B);
  if (latestVisible && !(Math.abs(crossY - latestY) < 18)) drawLatestValue(n, latestY, G * Ee);
  i.textBaseline = "middle";
  {
    ((i.font = A.axisFont), (i.fillStyle = A.faint), (i.textAlign = "center"));
    let s = (150 / u) * E,
      b = 86400;
    for (let h of Fn)
      if (h >= s) {
        b = h;
        break;
      }
    let g = -1e9;
    for (let h = Math.max(1, d); h <= a; h++) {
      if (Math.floor((U[h] * E) / b) === Math.floor((U[h - 1] * E) / b))
        continue;
      let v = r(h);
      if (v < 44 || v > n - 6 || v - g < 72) continue;
      g = v;
      let fe = jt(U[h] * E);
      i.fillText(b >= 60 ? fe.slice(0, 5) : fe, v, j - 10);
    }
    ((i.textAlign = "left"), (i.font = A.labelFont));
  }
  if (oe >= 0 && !at && Fe > ae && Fe < ae + Ue) {
    let s = Math.round(Fe) + 0.5,
      b = de - ((Fe - ae - T) / It) * (de - ke);
    if (
      ((i.strokeStyle = A.muted),
      (i.lineWidth = 1),
      i.setLineDash([4, 4]),
      i.beginPath(),
      i.moveTo(0, s),
      i.lineTo(n + 6, s),
      i.moveTo(Math.round(oe) + 0.5, ae),
      i.lineTo(Math.round(oe) + 0.5, j - 4),
      i.stroke(),
      i.setLineDash([]),
      b > 0)
    ) {
      let g = An(b * Ee),
        h = i.measureText(g).width + 10;
      ((i.fillStyle = A.fg),
        i.fillRect(ne - h - 2, s - 10, h, 20),
        (i.fillStyle = A.bg),
        i.fillText(g, ne - h + 3, s + 0.5));
    }
  }
  (M.classList.toggle("on", ve >= 0 && !m), M.classList.toggle("drag", at));
}
const rowLinks = [];
var en = c("fl"),
  Dt = c("fhT"),
  ft = c("fhC"),
  ut = c("fhP"),
  ht = c("fhX"),
  mt = 48,
  xe = [];
for (let e = 0; e < mt; e++) {
  let t = document.createElement("div");
  ((t.className = "r"),
    (t.hidden = !0),
    (t.innerHTML =
      '<span class="t"><span></span><i></i></span><span class="w"><span class="ic"></span><span class="wl"></span></span><span class="a"></span><span class="p"></span>'),
    en.appendChild(t),
    xe.push({
      r: t,
      t: t.firstChild.firstChild,
      ms: t.firstChild.lastChild,
      ic: t.children[1].firstChild,
      wl: t.children[1].lastChild,
      a: t.children[2],
      p: t.children[3],
      k: -1,
    }));
}
var Tn = (e) =>
  e >= 1e6
    ? (e / 1e6).toFixed(2) + "M"
    : e >= 1e3
      ? (e / 1e3).toFixed(1) + "K"
      : e.toFixed(0);
function nt(e, t, n) {
  let o = (H + t) * 2 + n;
  if (e.k === o) {
    e.r.hidden && (e.r.hidden = !1);
    return;
  }
  e.k = o;
  e.r.dataset.tradeTime = String(D[t]);
  e.r.dataset.signature = rowLinks[t] || "";
  let r = k[t] & 1,
    a = k[t] & 2,
    d = heartbeat ? (n ? 5 : r ? V[t] : 0) : a ? 3 : 4,
    B = new Date(D[t]);
  ((e.t.textContent =
    De(B.getHours()) + ":" + De(B.getMinutes()) + ":" + De(B.getSeconds())),
    (e.ms.textContent = "." + String(B.getMilliseconds()).padStart(3, "0")),
    e.rs !== d &&
      ((e.rs = d),
      (e.ic.innerHTML = !heartbeat && d === 3 ? sellIcon : sn[d]),
      (e.wl.textContent = heartbeat ? eventNames[d] : a ? "Sell" : "Buy"),
      (e.r.className = d ? "r hb" : "r")),
    (e.a.innerHTML =
      d === 5
        ? `<span class="bn">${Tn(n || re[t] > 0 ? re[t] : P[t] / Y[t])} ${Le}</span>`
        : `<span class="${a ? "sell" : "buy"}">${a ? "\u2212" : "+"}${Sn(P[t])} ${Ye}</span>`),
    (e.p.textContent = ot(Y[t] * Ee)),
    (e.r.hidden = !1));
}
var Be = "";
function En() {
  let e = Math.max(1, Math.min(mt, Math.floor(en.clientHeight / 26))),
    t = L >= 0 ? zt(L) : -1,
    n =
      (t >= 0
        ? "c" + U[t] + ":" + Se[t] + (L >= 0 ? "L" : "")
        : "l" + (H + l)) +
      "/" +
      e +
      "/" +
      E;
  if (n === Be) return;
  Be = n;
  let o = 0;
  if (t >= 0) {
    for (
      let r = Se[t] - 1;
      r >= qe[t] && o < e && !(dt(r) && (nt(xe[o++], r, 1), o >= e));
      r--
    )
      nt(xe[o++], r, 0);
    ((Dt.hidden = !0),
      (ft.hidden = !1),
      (ut.hidden = !1),
      Re(ft, "Interval " + jt(U[t] * E)),
      Re(ut, ot(ze[t] * Ee) + " \u2192 " + ot(K[t] * Ee)),
      (ht.hidden = L < 0));
  } else {
    for (
      let r = l - 1;
      r >= 0 && o < e && !(dt(r) && (nt(xe[o++], r, 1), o >= e));
      r--
    )
      nt(xe[o++], r, 0);
    ((Dt.hidden = !1), (ft.hidden = !0), (ut.hidden = !0), (ht.hidden = !0));
  }
  for (; o < mt; o++) xe[o].r.hidden || (xe[o].r.hidden = !0);
}
var it = () => {
  L = -1;
};
ht.addEventListener("click", it);
var Tt = () => {
  ((oe = Fe = -1), Oe && qt());
};
M.addEventListener("pointermove", (e) => {
  let t = M.getBoundingClientRect();
  ((oe = e.clientX - t.left),
    (Fe = e.clientY - t.top),
    m &&
      (!m.moved &&
        Math.abs(e.clientX - m.x) > 3 &&
        ((m.moved = !0),
        Jt(),
        (m.ri0 = w),
        (m.x = e.clientX),
        (N = null),
        (Oe = !1)),
      m.moved &&
        ((w = m.ri0 - (e.clientX - m.x) / u), (Ft = performance.now()))));
});
M.addEventListener("pointerleave", () => {
  m || Tt();
});
M.addEventListener("pointerdown", (e) => {
  ((m = { x: e.clientX, ri0: w, moved: !1 }), M.setPointerCapture(e.pointerId));
});
var tn = (e) => {
  let t = m;
  if (((m = null), !t)) return;
  if ((e.pointerType === "touch" && Tt(), t.moved)) {
    w < f - 1 && w >= f - 2 && (w = f - 1);
    return;
  }
  if (e.type !== "pointerup") return;
  if (L >= 0) return it();
  let n = Lt(e.clientX - M.getBoundingClientRect().left);
  n >= 0 && (L = U[n]);
};
M.addEventListener("pointerup", tn);
M.addEventListener("pointercancel", tn);
M.addEventListener("dblclick", qt);
M.addEventListener(
  "wheel",
  (e) => {
    (e.preventDefault(), Jt());
    let t = e.clientX - M.getBoundingClientRect().left;
    ((N = { x: t, p: x - (wt() - t) / u }),
      (_ = Math.max(2.5, Math.min(40, _ * Math.exp(-e.deltaY * 0.0016)))),
      (Oe = !1),
      (Ft = performance.now()));
  },
  { passive: !1 },
);
document.addEventListener("keydown", (e) => {
  e.key === "Escape" && it();
});
c("tf").addEventListener("click", (e) => {
  let t = e.target.closest("button");
  if (t) {
    for (let n of document.querySelectorAll("[data-tf]"))
      n.setAttribute("aria-pressed", String(n === t));
    gn(t.dataset.tf);
  }
});
var Ot = performance.now();
function Ut(e, t) {
  if (f) {
    let n = K[f - 1];
    ((G += (n - G) * (1 - Math.exp(-e / 45))),
      Math.abs(n - G) < n * 1e-7 && (G = n));
  }
  (Qe > 0 && t - _t > 70 && (xn(Qe), (Qe = 0), (_t = t)),
    heartbeat ? dn(t) : updateAge(),
    Ln(e, t),
    En());
}
function on(e) {
  let t = Math.min(64, e - Ot);
  ((Ot = e), Ut(t, e), requestAnimationFrame(on));
}
function updateAge() {
  if (!l || document.body.dataset.reserve === "true" || document.body.dataset.preview) return;
  const age = Math.max(0, (Date.now() - D[l - 1]) / 1000);
  const text = age > 999 ? ">999" : age.toFixed(2);
  const split = text.includes(".") ? text.length - 1 : text.length;
  $(fn, text.slice(0, split));
  $(un, text.slice(split));
  cn.forEach((pip, i) => pip.classList.toggle("on", age < (5 - i) / 5));
}
export function units(base, quote) {
  Le = base;
  Ye = quote;
}
let drawing = false;
export function loadTrades(trades) {
  if (!drawing && trades.length) {
    requestAnimationFrame(on);
    drawing = true;
  }
  l = 0;
  H = 0;
  Be = "";
  xe.forEach((row) => (row.k = -1));
  for (const trade of trades) record(trade, false);
  At();
  M.dataset.trades = String(l);
}
function record(trade, incremental) {
  if (l === p) {
    p *= 2;
    D = S(D, p);
    Te = S(Te, p);
    P = S(P, p);
    Y = S(Y, p);
    re = S(re, p);
    k = S(k, p);
    V = S(V, p);
  }
  rowLinks[l] = trade.hash || "";
  D[l] = trade.time;
  Te[l] = Math.floor(trade.time / 1000);
  P[l] = trade.amount * trade.price;
  Y[l] = trade.price;
  k[l] = trade.buy ? 0 : 2;
  V[l] = trade.buy ? 4 : 3;
  re[l] = 0;
  l++;
  if (incremental) Mt(l - 1, true);
}
export function addTrades(trades) {
  for (const trade of trades) record(trade, true);
  M.dataset.trades = String(l);
}


en.addEventListener("click", (event) => {
  const hash = event.target.closest(".r")?.dataset.signature;
  if (hash && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(hash))
    window.open("https://solscan.io/tx/" + hash, "_blank", "noopener");
});

export function beatValuation(circulating, solUsd) {
  Ee = circulating * solUsd;
  Be = "";
  xe.forEach(row => row.k = -1);
}

export function beatRows(view, offset, count, sequence, reset) {
  if (!heartbeat) {
    const legend = document.querySelector(".legend");
    const status = c("marketStatus");
    const categories = [[4,"Buy"],[2,"Support"],[1,"Step"],[3,"Return"],[5,"Burn"]];
    const key = document.createElement("span");
    key.innerHTML = '<i class="hbc"></i><i class="hbc dn"></i>Hertzline only';
    legend.replaceChildren(key);
    for (const [type,name] of categories) {
      const item = document.createElement("span");
      item.innerHTML = sn[type];
      item.append(name);
      legend.append(item);
    }
    legend.append(status);
  }
  heartbeat = true;
  if (reset) {
    l = 0;
    H = sequence;
    Be = "";
    xe.forEach(row => row.k = -1);
  }
  for (let row = 0; row < count; row++) {
    gt(view, offset + 32 * row);
    if (!reset) Mt(l - 1, true);
  }
  if (reset) At();
  if (l) yt = reset ? performance.now() - Math.max(0, Date.now() - D[l - 1]) : performance.now();
  M.dataset.trades = String(l);
  M.dataset.sequence = String(H + l);
  if (!drawing && l) {
    drawing = true;
    requestAnimationFrame(on);
  }
}
