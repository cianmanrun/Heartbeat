"""Serve the archived Heartbeat frontend and public market data on localhost."""
import argparse
import html
import json
import mimetypes
import re
import socket
import struct
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urljoin, urlsplit
from urllib.error import HTTPError, URLError
from urllib.request import ProxyHandler, Request, build_opener, urlopen

ROOT = Path(__file__).resolve().parent
SITE = ROOT / "site"
DATA = ROOT / "data"
ORIGIN = "https://hrtbt.fun"
def load(name):
    return json.loads((DATA / (name+".json")).read_bytes())

COINS = {c["mint"]:c for c in load("coins")}
MAIN = next(c["mint"] for c in COINS.values() if c["main"])
MEDIA = load("media-index")
PAIRS = {p["mint"]:p for p in load("pairs")}
META = {m: load("history/"+m) for m in COINS}
def local_image(row, key):
    value = row.get(key)
    return {**row,key:MEDIA.get(urljoin(ORIGIN,value), "")} if value else row

def number(q,key,default):
    try: return max(0,int(q.get(key,[default])[0]))
    except (TypeError,ValueError): return default

class Server(ThreadingHTTPServer):
    allow_reuse_address=False
    def server_bind(self):
        if hasattr(socket,"SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
        super().server_bind()

class Handler(BaseHTTPRequestHandler):
    def send(self,body,kind,status=200,headers=None):
        self.send_response(status)
        self.send_header("Content-Type",kind)
        self.send_header("Content-Length",str(len(body)))
        for k,v in (headers or {}).items():
            if k.startswith("x-hb-"): self.send_header(k,v)
        self.end_headers()
        if self.command!="HEAD":
            try: self.wfile.write(body)
            except ConnectionError: pass

    def jsn(self,obj,status=200):
        self.send(json.dumps(obj,ensure_ascii=False).encode(),"application/json; charset=utf-8",status)

    def snapshot(self,mint,q):
        if mint=="main": mint=MAIN
        item=META.get(mint)
        if not item: return self.jsn({"error":"Unknown mint"},404)
        if item["status"]!=200:
            return self.send(b"", "application/octet-stream",item["status"],item["headers"])
        rows=item["rows"]
        end=min(rows,number(q,"to",rows))
        size=number(q,"n",end if "to" in q else 16000)
        start=max(0,end-min(size,end))
        with (DATA/"history"/(mint+".bin")).open("rb") as f:
            head=bytearray(f.read(64))
            struct.pack_into("<II",head,4,end-start,start)
            f.seek(64+32*start)
            body=head+f.read(32*(end-start))
        self.send(body,"application/octet-stream",headers=item["headers"])

    def do_HEAD(self): self.do_GET()

    def do_GET(self):
        url=urlsplit(self.path)
        p=url.path.rstrip("/") or "/"
        q=parse_qs(url.query)
        if p.startswith("/api/live-snap/"):
            mint=p.split("/")[-1]
            if mint=="main": mint=MAIN
            if mint not in COINS:return self.jsn({"error":"Unknown mint"},404)
            query="&".join(k+"="+str(number(q,k,0)) for k in ("to","n") if k in q)
            remote=ORIGIN+"/api/snap/"+mint+("?"+query if query else "")
            try:
                with urlopen(Request(remote,headers={"User-Agent":"Heartbeat local public market viewer"}),timeout=12) as r:
                    body=r.read()
                    if len(body)<64 or body[:4]!=b"HB01":
                        return self.jsn({"error":"Invalid public market response"},502)
                    return self.send(body,"application/octet-stream",headers={k.lower():v for k,v in r.headers.items()})
            except HTTPError as exc:
                return self.jsn({"error":"Public market endpoint unavailable"},exc.code)
            except (URLError,TimeoutError,OSError):
                return self.jsn({"error":"Public market endpoint unavailable"},503)
        if p.startswith("/api/snap/"):return self.snapshot(p.split("/")[-1],q)
        if p=="/api/coins":return self.jsn([local_image(c,"image") for c in COINS.values()])
        if p=="/api/pairs":return self.jsn([local_image(c,"icon") for c in PAIRS.values()])
        if p=="/api/pairs/resolve":
            mint=q.get("mint",[""])[0]
            if mint in PAIRS:return self.jsn(local_image(PAIRS[mint],"icon"))
            if mint in COINS:
                c=local_image(COINS[mint],"image")
                return self.jsn(dict(mint=mint,symbol=c["symbol"],name=c["name"],kind="coin",icon=c.get("image")))
            return self.jsn({"error":"This mint is outside the local snapshot."},404)
        if p=="/api/launch/info":return self.jsn(load("launch-info"))
        if p.startswith("/api/"):return self.jsn({"error":"This service requires the live website."},404)
        if p in ("/","/use","/coins","/archive"):
            file=SITE/({"/":"index.html"}.get(p,p[1:]+".html"))
        elif p.startswith("/c/") and p[3:] in COINS:file=SITE/"c"/(p[3:]+".html")
        elif re.fullmatch(r"/[a-zA-Z0-9_./-]+",p) and ".." not in p.split("/"):file=SITE/p.lstrip("/")
        else:return self.jsn({"error":"Page not found"},404)
        if not file.is_file():return self.jsn({"error":"Not found"},404)
        mime=mimetypes.guess_type(file.name)[0] or "application/octet-stream"
        if file.parent==SITE/"media" and not file.suffix:mime=file.with_suffix(".type").read_text("utf8")
        if file.suffix==".js":mime="text/javascript"
        if file.suffix==".html" and q.get("live")==["1"] and (p=="/" or p.startswith("/c/")):
            live=file.read_text("utf8").replace('/app.js','/market-live.js')
            live=live.replace('href="?live=1">Live market','href="?">Offline snapshot').replace('<span id="marketStatus"></span>','<span id="marketStatus" role="status">Connecting to public market data…</span>')
            return self.send(live.encode(),"text/html; charset=utf-8")
        self.send(file.read_bytes(),mime+("; charset=utf-8" if mime.startswith("text/") else ""))

    def do_POST(self):
        self.jsn({"error":"Local read-only archive. Visit hrtbt.fun/use for wallet setup or token launches."},405)

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--port",type=int,default=8751)
    parser.add_argument("--open",action="store_true")
    args=parser.parse_args()
    url=f"http://127.0.0.1:{args.port}/"
    try:server=Server(("127.0.0.1",args.port),Handler)
    except OSError:
        if args.open:
            try:
                client=build_opener(ProxyHandler({}))
                if client.open(url+"app.js",timeout=2).read()==(SITE/"app.js").read_bytes():
                    webbrowser.open(url);raise SystemExit(0)
            except OSError:pass
        raise
    if args.open:webbrowser.open(url)
    print(url,flush=True);server.serve_forever()

