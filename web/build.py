"""Build the Hertzline frontend for a domain root or a GitHub Pages project path."""
import argparse
import json
import re
import shutil
from pathlib import Path

root = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument("--output", type=Path, required=True)
parser.add_argument("--base-path", default="")
args = parser.parse_args()
base = args.base_path.rstrip("/")
out = args.output
out.mkdir(parents=True, exist_ok=True)
shutil.copytree(root / "assets", out / "assets", dirs_exist_ok=True)
waveform = (root / "waveform.html").read_text("utf8").strip()
wallet_pulse = """<style>
@media (prefers-reduced-motion:no-preference) {
  path {transform-box:fill-box;transform-origin:center;animation:pulse 1.15s ease-in-out infinite;animation-delay:calc(var(--k) * 12ms);}
}
@keyframes pulse {0%,52%,100%{transform:scaleY(.84)} 14%{transform:scaleY(1.28)} 29%{transform:scaleY(.7)} 39%{transform:scaleY(1.08)}}
</style>"""
(out / "assets" / "wallet-mark.svg").write_text(
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="8" viewBox="-12 -50 818 501" fill="white">'
    + wallet_pulse + waveform + '</svg>', encoding="utf8")
header = (root / "header.html").read_text("utf8").replace("<!--waveform-->", waveform)
mint = json.loads((root / "market.json").read_text("utf8"))["officialMint"]
if mint is not None:
    if not isinstance(mint, str) or not re.fullmatch(r"[1-9A-HJ-NP-Za-km-z]{32,44}", mint):
        raise ValueError("Invalid official mint")
    header = re.sub(r'<span class="ca".*?</span>', f'<a class="ca" title="{mint}" href="https://solscan.io/token/{mint}" target="_blank" rel="noopener"><b>$HERTZ</b> {mint[:4]}&hellip;{mint[-4:]}</a>', header)
for src in sorted((root / "pages").glob("*.html")):
    name = src.stem
    route = "/" if name == "index" else "/" + name + "/"
    page_header = header.replace('href="' + route + '"', 'aria-current="page" href="' + route + '"')
    html = src.read_text("utf8").replace("<!--header-->", page_header)
    html = html.replace("<!--waveform-->", waveform).replace("{{officialMint}}", mint or "")
    html = re.sub(r'((?:href|src)=")/(?!/)', lambda match: match[1] + base + "/", html)
    dest = out / (name + ".html" if name in {"index", "404"} else name + "/index.html")
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(html, encoding="utf8")
