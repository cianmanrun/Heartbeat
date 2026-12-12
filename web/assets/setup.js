const field = id => document.getElementById(id);
const form = field("lf");
const nameField = field("fName");
const symbolField = field("fSym");
const custom = field("fBuy");
const presets = [...form.querySelectorAll("[data-buy]")];
let firstBuy = "0";
let previewURL;

const sol = { name: "Solana", symbol: "SOL", mint: "So11111111111111111111111111111111111111112" };
let quotes = [sol], pair = sol;
const catalogURL = new URL("quote-tokens.json", document.currentScript.src);
function validMint(text) {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text)) return false;
  let value = 0n;
  for (const char of text) value = value * 58n + BigInt(alphabet.indexOf(char));
  const bytes = value ? Math.ceil(value.toString(16).length / 2) : 0;
  return bytes + text.match(/^1*/)[0].length === 32;
}
function tokenContents(token) {
  const icon = document.createElement("span");
  icon.className = "tok dot";
  icon.textContent = token.symbol[0];
  const symbol = document.createElement("b");
  symbol.textContent = token.symbol;
  const name = document.createElement("span");
  name.textContent = token.name;
  if (!token.icon) return [icon, symbol, name];
  const image = document.createElement("img");
  image.alt = "";
  image.className = "tok";
  image.loading = "lazy";
  image.referrerPolicy = "no-referrer";
  image.onerror = () => image.replaceWith(icon);
  image.src = token.icon;
  return [image, symbol, name];
}
function togglePairs(open) {
  field("pairBtn").setAttribute("aria-expanded", String(open));
  field("pairDrop").hidden = !open;
  if (open) { field("pairQ").value = ""; renderPairs(); field("pairQ").focus(); }
}
function choosePair(token) {
  pair = token;
  const arrow = document.createElement("em");
  arrow.textContent = "\u25be";
  field("pairBtn").replaceChildren(...tokenContents(pair), arrow);
  togglePairs(false);
  field("pairBtn").focus();
  preview();
}
function renderPairs() {
  const query = field("pairQ").value.trim();
  const results = quotes.filter(token => token.mint === query ||
    [token.symbol, token.name].some(name => name.toLowerCase().includes(query.toLowerCase())));
  if (!results.length && validMint(query)) {
    results.push({ name: "Custom mint", symbol: query.slice(0,4) + "..." + query.slice(-4), mint: query });
  }
  const options = results.map(token => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = token.mint === pair.mint ? "pair on" : "pair";
    button.replaceChildren(...tokenContents(token));
    button.addEventListener("click", () => choosePair(token));
    return button;
  });
  field("pairList").replaceChildren(...options);
  field("pairNote").textContent = options.length ? "" : "No match. You can also enter a full Solana mint address.";
}
field("pairBtn").addEventListener("click", () => togglePairs(field("pairDrop").hidden));
field("pairQ").addEventListener("input", renderPairs);
field("pairQ").addEventListener("keydown", event => {
  if (event.key === "Enter") { event.preventDefault(); field("pairList").querySelector("button")?.click(); }
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !field("pairDrop").hidden) { togglePairs(false); field("pairBtn").focus(); }
});
document.addEventListener("click", event => { if (!field("pairF").contains(event.target)) togglePairs(false); });
fetch(catalogURL).then(response => {
  if (!response.ok) throw Error("Quote list unavailable");
  return response.json();
}).then(tokens => {
  quotes = tokens;
  if (!field("pairDrop").hidden) renderPairs();
  if (pair.mint === sol.mint && field("pairDrop").hidden) {
    const token = quotes.find(item => item.mint === sol.mint);
    if (token) field("pairBtn").replaceChildren(...tokenContents(token), field("pairBtn").querySelector("em"));
  }
}).catch(() => {});
function preview() {
  field("pvName").textContent = nameField.value.trim() || "Coin name";
  field("pvSym").textContent = "$" + (symbolField.value.trim().toUpperCase() || "TICKER");
  field("sPair").textContent = (symbolField.value.trim().toUpperCase() || "TICKER") + "/" + pair.symbol;
  field("sBuy").textContent = firstBuy && Number(firstBuy) > 0 ? firstBuy + " SOL" : "None";
}
form.addEventListener("input", () => { field("st").textContent = ""; preview(); });
presets.forEach(button => button.addEventListener("click", () => {
  firstBuy = button.dataset.buy;
  custom.value = "";
  custom.setCustomValidity("");
  presets.forEach(item => item.setAttribute("aria-pressed", String(item === button)));
  field("st").textContent = "";
  preview();
}));
custom.addEventListener("input", () => {
  firstBuy = custom.value.trim() || "0";
  custom.setCustomValidity(/^\d+(\.\d{1,9})?$/.test(firstBuy) && Number.isFinite(Number(firstBuy)) ? "" : "Enter a positive SOL amount or zero, with up to nine decimals.");
  presets.forEach(item => item.setAttribute("aria-pressed", String(!custom.value && item.dataset.buy === "0")));
  preview();
});
field("fImg").addEventListener("change", event => {
  const image = event.target.files[0];
  if (previewURL) URL.revokeObjectURL(previewURL);
  previewURL = undefined;
  const valid = image && ["image/png","image/jpeg","image/gif","image/webp"].includes(image.type) && image.size <= 4 * 1024 * 1024;
  event.target.setCustomValidity(image && !valid ? "Choose a supported image under 4 MB." : "");
  if (valid) previewURL = URL.createObjectURL(image);
  for (const id of ["picBox","pvImg"]) field(id).style.backgroundImage = previewURL ? "url(" + previewURL + ")" : "";
  field("pvImg").querySelector("img").hidden = Boolean(previewURL);
  field("picName").textContent = valid ? image.name : "Image";
  if (!event.target.validity.valid) event.target.reportValidity();
});
function useImage(file) {
  if (!file) return;
  const transfer = new DataTransfer();
  transfer.items.add(file);
  field("fImg").files = transfer.files;
  field("fImg").dispatchEvent(new Event("change"));
}
field("pic").addEventListener("dragover", event => { event.preventDefault(); field("pic").classList.add("over"); });
field("pic").addEventListener("dragleave", () => field("pic").classList.remove("over"));
field("pic").addEventListener("drop", event => {
  event.preventDefault(); field("pic").classList.remove("over"); useImage(event.dataTransfer.files[0]);
});
document.addEventListener("paste", event => {
  const file = Array.from(event.clipboardData?.files || []).find(file => file.type.startsWith("image/"));
  if (file) { event.preventDefault(); useImage(file); }
});
function imageData(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
form.addEventListener("submit", async event => {
  event.preventDefault();
  const name = nameField.value.trim(), ticker = symbolField.value.trim().toUpperCase();
  if (!name || !ticker) { field("st").textContent = "Enter a token name and ticker."; return; }
  const file = field("fImg").files[0];
  try {
    const draft = { name, ticker, description: field("fDesc").value.trim(),
      links: { x: field("fX").value.trim(), website: field("fWeb").value.trim(), telegram: field("fTg").value.trim() },
      quoteMint: pair.mint, quoteSymbol: pair.symbol, firstBuySOL: firstBuy,
      artwork: file ? { name: file.name, data: await imageData(file) } : null };
    const url = URL.createObjectURL(new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = (ticker.replace(/[^A-Z0-9_-]/g, "") || "token") + "-launch.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    field("st").textContent = "Draft saved. Open pump.fun to create your coin.";
  } catch { field("st").textContent = "Could not save the draft. Choose the image again and retry."; }
});
field("findCoin").addEventListener("click", () => {
  const open = field("coinLookup").hidden;
  field("coinLookup").hidden = !open;
  field("findCoin").setAttribute("aria-expanded", String(open));
  if (open) field("lookupMint").focus();
});
field("lookupMint").addEventListener("input", () => field("lookupMint").setCustomValidity(""));
field("coinLookup").addEventListener("submit", event => {
  event.preventDefault();
  const input = field("lookupMint"), mint = input.value.trim();
  if (!validMint(mint)) { input.setCustomValidity("Enter a valid Solana mint address."); input.reportValidity(); return; }
  window.open("https://pump.fun/coin/" + mint, "_blank", "noopener,noreferrer");
});
preview();
