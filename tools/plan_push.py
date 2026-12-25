#!/usr/bin/env python
"""Encrypt private plan files and put them in the secret sync gist (see docs/PLAN.md).

    py tools/plan_push.py path/to/forge-plan.json [path/to/canto-plan.json]
    py tools/plan_push.py --out some/folder path/to/forge-plan.json     (encrypt only; import the result by hand)

The plan files hold trip dates, appointment times and a meeting link, so they live OUTSIDE this public repository
(.gitignore refuses *-plan.json as a second guard). A secret gist is unlisted, not private, so each file is encrypted
before it leaves this PC, the same way js/sync.js encrypts the sync file: AES-GCM with a key from PBKDF2-SHA256.

You type the passphrase here yourself; it is never printed, logged or stored. Use the same passphrase as Forge's sync
and the app opens the plan by itself; with a different one, each app asks for it once.

Needs: the `cryptography` package, and the GitHub CLI (`gh`) signed in with the `gist` scope (not needed with --out).
"""
import base64
import getpass
import hashlib
import json
import os
import shutil
import subprocess
import sys

ITER = 210000
NAMES = {"forge-plan.json", "canto-plan.json"}
SYNC = "forge-sync.json"
DESC = "Forge sync — private training data (secret gist; don’t share the link)"


def encrypt(text, passphrase):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    salt, iv = os.urandom(16), os.urandom(12)
    key = hashlib.pbkdf2_hmac("sha256", passphrase.encode("utf-8"), salt, ITER, dklen=32)
    data = AESGCM(key).encrypt(iv, text.encode("utf-8"), None)   # ciphertext + tag, as WebCrypto lays it out
    b64 = lambda b: base64.b64encode(b).decode("ascii")
    return json.dumps({"forgeEncrypted": 1, "cipher": "AES-GCM", "kdf": "PBKDF2-SHA256", "iter": ITER,
                       "salt": b64(salt), "iv": b64(iv), "data": b64(data)})


def gh_path():
    for p in (shutil.which("gh"), r"C:\Program Files\GitHub CLI\gh.exe"):
        if p and os.path.exists(p):
            return p
    sys.exit("The GitHub CLI (gh) was not found.")


def gh(args, body=None):
    r = subprocess.run([gh_path(), "api"] + args, input=body, capture_output=True, text=True, encoding="utf-8")
    if r.returncode:
        sys.exit("GitHub said: " + (r.stderr.strip() or r.stdout.strip())[:400])
    return json.loads(r.stdout) if r.stdout.strip() else None


def find_gist():
    page = 1
    while page <= 10:
        gists = gh([f"gists?per_page=100&page={page}"])
        for want in ([SYNC], sorted(NAMES)):          # the sync gist first, else one that already holds a plan
            for g in gists:
                if any(n in g.get("files", {}) for n in want):
                    return g["id"]
        if len(gists) < 100:
            return None
        page += 1
    return None


def main(argv):
    out = None
    if argv[:1] == ["--out"]:
        out, argv = argv[1], argv[2:]
    if not argv:
        sys.exit(__doc__)
    plans = {}
    for path in argv:
        name = os.path.basename(path)
        if name not in NAMES:
            sys.exit(f"{name}: the file has to be called forge-plan.json or canto-plan.json")
        with open(path, encoding="utf-8") as f:
            text = f.read()
        try:
            plan = json.loads(text)
        except ValueError as e:
            sys.exit(f"{name}: not valid JSON ({e})")
        if plan.get("v") != 1 or not isinstance(plan.get("rev"), int) or plan["rev"] < 1:
            sys.exit(f'{name}: needs "v": 1 and a whole-number "rev" that goes up with every new plan')
        plans[name] = (json.dumps(plan, ensure_ascii=False), plan["rev"])

    first = getpass.getpass("Passphrase (nothing shows as you type): ")
    if len(first) < 8:
        sys.exit("Use at least 8 characters.")
    if getpass.getpass("Again: ") != first:
        sys.exit("They don't match.")
    files = {name: encrypt(text, first) for name, (text, _) in plans.items()}
    del first

    if out:
        os.makedirs(out, exist_ok=True)
        for name, enc in files.items():
            with open(os.path.join(out, name.replace(".json", ".enc.json")), "w", encoding="utf-8") as f:
                f.write(enc)
        print("Encrypted:", ", ".join(f"{n} (rev {plans[n][1]})" for n in files), "->", out)
        return
    gid = find_gist()
    body = {"files": {name: {"content": enc} for name, enc in files.items()}}
    if gid:
        gh(["-X", "PATCH", "gists/" + gid, "--input", "-"], json.dumps(body))   # only these files change
    else:
        body.update({"description": DESC, "public": False})
        gid = gh(["-X", "POST", "gists", "--input", "-"], json.dumps(body))["id"]
    print("Sent:", ", ".join(f"{n} (rev {plans[n][1]})" for n in files), "-> your secret gist. The apps show a card the next time they open.")


if __name__ == "__main__":
    main(sys.argv[1:])
