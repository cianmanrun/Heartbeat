import argparse
import json
import re
import shutil
from pathlib import Path
from urllib.parse import urljoin

root = Path(__file__).resolve().parents[1]
site = root / "site"
data = root / "data"
parser = argparse.ArgumentParser()
parser.add_argument("--output", required=True, type=Path)
parser.add_argument("--base-path", default="/Heartbeat")
args = parser.parse_args()
out = args.output
base = args.base_path.rstrip("/")
out.mkdir(parents=True, exist_ok=True)
records = out / "records"
records.mkdir(exist_ok=True)

def read(name):
    return json.loads((data / (name + ".json")).read_bytes())

def write(name, obj):
    (records / (name + ".json")).write_text(json.dumps(obj, separators=(",", ":")), encoding="utf8")

media = {}
for url, path in read("media-index").items():
    src = site / path.lstrip("/")
    if src.suffix or src.parent != site / "media":
        assert src.is_file(), path
        media[url] = base + path
        continue
    mime = src.with_suffix(".type").read_text().strip().split(";")[0]
    ext = {"image/svg+xml":"svg", "image/jpeg":"jpg"}.get(mime, mime.split("/")[-1])
    dest = path + "." + ext
    target = out / dest.lstrip("/")
    target.parent.mkdir(exist_ok=True)
    shutil.copyfile(src, target)
    media[url] = base + dest

def mapped(name, key):
    rows = read(name)
    for row in rows:
        if row.get(key):
            row[key] = media.get(urljoin("https://hrtbt.fun", row[key]), "")
    write(name, rows)
    return rows

coins = mapped("coins", "image")
mapped("pairs", "icon")
write("launch-info", read("launch-info"))
history = {}
(records / "history").mkdir(exist_ok=True)
for coin in coins:
    mint = coin["mint"]
    meta = read("history/" + mint)
    src = data / "history" / (mint + ".bin")
    if meta["status"] == 200:
        assert src.stat().st_size == 64 + 32 * meta["rows"]
        shutil.copyfile(src, records / "history" / src.name)
    history[mint] = meta
write("markets", {"main": next(c["mint"] for c in coins if c["main"]), "markets": history})

for src in site.rglob("*"):
    if not src.is_file() or src.parent == site / "media":
        continue
    rel = src.relative_to(site)
    dest = out / rel
    if src.suffix == ".html":
        if src.name != "index.html":
            dest = dest.with_suffix("") / "index.html"
        dest.parent.mkdir(parents=True, exist_ok=True)
        html = src.read_text(encoding="utf8")
        mint = src.stem if rel.parent.name == "c" else "main"
        html = html.replace('<a href="?live=1">Live market</a>', '')
        html = re.sub(r'<a href="https://hrtbt[.]fun/[^"]*" target="_blank" rel="noopener">Live site</a>',
                      '<span id="marketStatus"></span>' if src.name == 'coins.html' else '', html)
        html = html.replace('<span id="marketStatus"></span>', '<span id="marketStatus" role="status">Connecting</span>')
        html = re.sub(r'''(\b(?:href|src)=["']|url\(["']?)/(?!/)''', lambda m:m[1] + base + "/", html)
        html = html.replace("<html ", '<html data-mint="' + mint + '" ', 1)
        for bundle in ("app.js", "coins.js"):
            html = html.replace('/' + bundle + '"', '/' + bundle + '?v=live1"')
        adapter = '<script src="' + base + '/pages-adapter.js"></script>'
        html = html.replace("<meta charset", adapter + "<meta charset", 1) if "<meta charset" in html else html.replace("</head>",adapter + "</head>",1)
        assert adapter in html
        dest.write_text(html, encoding="utf8")
    elif src.suffix == ".js":
        js = src.read_text(encoding="utf8").replace('location.pathname.startsWith("/c/")?decodeURIComponent(location.pathname.slice(3)):"main"', 'document.documentElement.dataset.mint||"main"')
        js = js.replace('e.main?"/":"/c/"', 'e.main?"' + base + '/":"' + base + '/c/"') if src.name == "coins.js" else js
        if src.name == "use.js":
            js = js.replace('"/c/"', '"' + base + '/c/"').replace('"/sol.svg"', '"' + base + '/sol.svg"')
        if src.name in ("app.js", "coins.js"):
            js = 'import {followMarket} from "./feed.js";' + js
            if src.name == "app.js":
                start = js.index("function Bt(")
                end = js.index("var Ot=performance.now()", start)
                js = js[:start] + (root / "pages/chart-feed.js").read_text("utf8") + js[end:]
            else:
                start = js.index("if(document.documentElement.dataset.archive)return;let i=new WebSocket")
                end = js.index("}draw(){", start)
                js = js[:start] + (root / "pages/tile-feed.js").read_text("utf8") + js[end:]
        dest.write_text(js, encoding="utf8")
    else:
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dest)
shutil.copyfile(root / "pages" / "adapter.js", out / "pages-adapter.js")
shutil.copyfile(root / "pages/feed.js", out / "feed.js")
print(f"Published {len(history)} markets and {sum(m['rows'] for m in history.values())} trades.")