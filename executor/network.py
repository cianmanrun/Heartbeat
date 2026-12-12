"""HTTPS fallback for the mainnet RPC and the project's operator endpoint."""
import json
import sys
from urllib.parse import urlsplit

import requests

req = json.load(sys.stdin)
url = req["url"]
parts = urlsplit(url)
nodes = ["solana-rpc.publicnode.com","api.mainnet.solana.com","api.mainnet-beta.solana.com"]
if parts.scheme != "https" or parts.netloc not in [*nodes, "hertzline-market-feed.vercel.app"]:
    raise SystemExit(1)
urls = [url]
if parts.netloc in nodes:
    urls.extend("https://"+host for host in nodes if host != parts.netloc)
session = requests.Session()
session.trust_env = False
for endpoint in urls:
    for proxies in [{}, {"https":"http://127.0.0.1:7897"}]:
        try:
            response = session.request(req["method"],endpoint,headers=req["headers"],data=req["body"],timeout=6,
                                       proxies=proxies,allow_redirects=False)
            if response.status_code in (429,502,503,504):
                continue
            print(json.dumps({"status":response.status_code,"body":response.text}))
            raise SystemExit(0)
        except requests.RequestException:
            pass
raise SystemExit(1)
