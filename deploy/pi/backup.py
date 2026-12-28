#!/usr/bin/env python3
"""Nightly copy of the game's database, safe to run while the game is up. Keeps the last 7."""
import datetime, pathlib, sqlite3

data = pathlib.Path("/home/jahwyat/mindvault/data")
out = data / "backups"
out.mkdir(exist_ok=True)
src = sqlite3.connect(f"file:{data / 'mindvault.db'}?mode=ro", uri=True)
dst = sqlite3.connect(out / f"mindvault-{datetime.date.today()}.db")
src.backup(dst)
dst.close()
src.close()
for old in sorted(out.glob("mindvault-*.db"))[:-7]:
    old.unlink()
