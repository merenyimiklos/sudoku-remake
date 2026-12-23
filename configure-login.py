"""Run interactively on the server. Never pass credentials as arguments."""
import getpass
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

if not sys.stdin.isatty():
    raise SystemExit("Interaktív terminál szükséges.")
os.chdir(Path(__file__).resolve().parent)
os.umask(0o077)
folder = Path("private")
folder.mkdir(exist_ok=True, mode=0o700)
target = folder / "oauth.json"
provider = input("Szolgáltató (google / github): ").strip().lower()
if provider not in ("google", "github"):
    raise SystemExit("Ismeretlen szolgáltató.")
client = input("Client ID: ").strip()
secret = getpass.getpass("Client secret (rejtett bevitel): ").strip()
if not client or not secret or any(x.isspace() for x in client + secret):
    raise SystemExit("Hiányos vagy hibás adat. A konfiguráció változatlan.")
config = json.loads(target.read_text()) if target.exists() else {}
config[provider] = {"id": client, "secret": secret}
with tempfile.NamedTemporaryFile("w", dir=folder, delete=False) as out:
    json.dump(config, out)
os.replace(out.name, target)
subprocess.run(["docker", "compose", "restart", "liget"], check=True)
print("A beállítást mentettem. Frissítsd a Sudoku Liget oldalát.")
