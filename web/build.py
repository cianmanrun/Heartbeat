"""Build the Hertzline frontend for a domain root or a GitHub Pages project path."""
import argparse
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
header = (root / "header.html").read_text("utf8")
for src in sorted((root / "pages").glob("*.html")):
    name = src.stem
    route = "/" if name == "index" else "/" + name + "/"
    page_header = header.replace('href="' + route + '"', 'aria-current="page" href="' + route + '"')
    html = src.read_text("utf8").replace("<!--header-->", page_header)
    html = re.sub(r'((?:href|src)=")/(?!/)', lambda match: match[1] + base + "/", html)
    dest = out / (name + ".html" if name in {"index", "404"} else name + "/index.html")
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(html, encoding="utf8")
