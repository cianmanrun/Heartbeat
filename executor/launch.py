import json
import msvcrt
import os
import subprocess
import time
import sys
from pathlib import Path

import win32crypt

root = Path(__file__).resolve().parent
state = root / "state"
state.mkdir(exist_ok=True)
guard = (state / "worker.lock").open("a+b")
guard.seek(0)
try:
    msvcrt.locking(guard.fileno(), msvcrt.LK_NBLCK, 1)
except OSError:
    raise SystemExit(0)
custody = Path(os.environ["LOCALAPPDATA"]) / "Hertzline" / "custody" / "mm-wallet-v1.dpapi"
node = Path(os.environ["ProgramFiles"]) / "nodejs" / "node.exe"
env = dict(os.environ)
env.pop("NODE_OPTIONS", None)
env["NODE_PATH"] = str(root / "node_modules")
env["HERTZ_PYTHON"] = str(Path(sys.executable).with_name("python.exe"))
# The same user's network proxy is available while the interactive session is online.
env["HTTPS_PROXY"] = "http://127.0.0.1:7897"
# Task Scheduler reports NextRunTime in local wall-clock time.
try:
    import win32com.client
    schedule = win32com.client.Dispatch("Schedule.Service")
    schedule.Connect()
    task = schedule.GetFolder("\\").GetTask("Hertzline Mainnet Executor")
    next_check = task.NextRunTime.replace(tzinfo=None).timestamp()
    if 0 < next_check - time.time() < 120:
        env["HERTZ_NEXT_CHECK_MS"] = str(int(next_check * 1000))
except Exception:
    pass
secret = win32crypt.CryptUnprotectData(custody.read_bytes(), None, None, None, 1)[1]
try:
    run = subprocess.run([str(node), str(root / "run.cjs")], cwd=root, env=env, input=secret,
                         capture_output=True, timeout=480, creationflags=subprocess.CREATE_NO_WINDOW)
    if run.returncode == 0:
        result = json.loads(run.stdout)
    else:
        result = {"error": run.stderr.decode(errors="replace").splitlines()[-1][:220]}
    code = run.returncode
except Exception as exc:
    result = {"error": type(exc).__name__}
    code = 1
finally:
    del secret
tmp = state / "last.tmp"
tmp.write_text(json.dumps({"at": time.time(), **result}), encoding="utf-8")
os.replace(tmp, state / "last.json")
raise SystemExit(code)
