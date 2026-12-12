"""Publish the public mint using the local Windows signer and a compare-and-set revision."""
import base64
import json
import os
import sys
import subprocess
import time
from pathlib import Path
import requests
import win32crypt
from solders.keypair import Keypair

def main():
    if len(sys.argv) not in (2,3) or len(sys.argv)==3 and sys.argv[2]!="--activate-mm":
        raise SystemExit("Usage: publish_ca.py <official mint or TBA> [--activate-mm]")
    mint = None if sys.argv[1].upper() == "TBA" else sys.argv[1]
    session = requests.Session()
    session.trust_env = False
    session.proxies = {"https": "http://127.0.0.1:7897"}
    api = "https://hertzline-market-feed.vercel.app/api/creator"
    current = session.get(api, params={"action":"official-ca","t":time.time_ns()},timeout=15)
    current.raise_for_status()
    revision = current.json()["revision"]
    body = {"op":"publish-official-ca","mint":mint,"expectedRevision":revision,"time":int(time.time()*1000)}
    wire = json.dumps(body,separators=(",",":")).encode()
    custody = Path(os.environ["LOCALAPPDATA"])/"Hertzline/custody/mm-wallet-v1.dpapi"
    signer = Keypair.from_bytes(win32crypt.CryptUnprotectData(custody.read_bytes(),None,None,None,1)[1])
    if str(signer.pubkey()) != "FoxHw7MnFHWQBDGwJTjvA2ea4xiWJCoQNYXHJnG3JerT":
        raise SystemExit("Unexpected signer")
    signature = signer.sign_message(b"Hertzline executor v1\n"+wire)
    del signer
    result = session.post(api+"?action=operator",headers={"Content-Type":"application/json",
        "x-hertz-signature":base64.b64encode(bytes(signature)).decode()},data=wire,timeout=55)
    if not result.ok:
        raise SystemExit(f"Publication failed ({result.status_code}): "+result.text[:180])
    if result.json() != {"officialMint":mint,"revision":revision+1}:
        raise SystemExit("Publication response did not match the requested revision")
    if len(sys.argv)==3 or mint is None:
        path=Path(os.environ["LOCALAPPDATA"])/"Hertzline/service/web/market.json"
        tmp=path.with_suffix(".new")
        tmp.write_text(json.dumps({"officialMint":mint}),encoding="utf-8")
        os.replace(tmp,path)
    if mint and len(sys.argv)==3:
        command = Path(os.environ["SystemRoot"])/"System32/schtasks.exe"
        run = subprocess.run([str(command), "/Run", "/TN", "Hertzline Mainnet Executor"],
                             capture_output=True, timeout=12, creationflags=subprocess.CREATE_NO_WINDOW)
        if run.returncode:
            raise SystemExit("CA published and MM authorized. Immediate scan request failed; scheduled checks remain active.")
    print(result.text)
if __name__ == "__main__":
    main()
