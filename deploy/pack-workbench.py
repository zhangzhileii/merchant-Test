"""仅打包测试人员的本机工作台。"""
import argparse
import json
from pathlib import Path
import re
import zipfile

args = argparse.ArgumentParser()
args.add_argument("--artifact", required=True, choices=["merchant-Test"])
args.add_argument("--build-id", required=True)
version = args.parse_args().build_id
if not re.fullmatch(r"[a-zA-Z0-9_-]+", version):
    raise ValueError("构建号无效")
root = Path(__file__).resolve().parents[1]
output = root / "update/merchant-Test" / f"merchant-Test-{version}.zip"
output.parent.mkdir(parents=True, exist_ok=True)
files = {root / name for name in ("server.mjs","catalog-data.json","public/app.js","public/index.html","public/style.css","public/history.js","README.md")}
imports = re.compile(r"""(?:from\s+|import\s*\(\s*|import\s+)["'](\.[^"']+\.m?js)["']""")
pending = [root/"server.mjs"]
while pending:
    file = pending.pop()
    for name in imports.findall(file.read_text(encoding="utf-8")):
        dependency = (file.parent/name).resolve()
        dependency.relative_to(root)
        if dependency not in files:
            files.add(dependency)
            pending.append(dependency)
for image in (root/"frontend/game-covers/images").glob("*.png"):
    with image.open("rb") as stream:
        hdr = stream.read(29)
    if hdr[:8] != b"\x89PNG\r\n\x1a\n" or hdr[12:16] != b"IHDR" or hdr[28] != 1:
        raise ValueError(f"封面须为 Adam7 PNG：{image.name}")
    files.add(image)
with zipfile.ZipFile(output, "x", compression=zipfile.ZIP_DEFLATED) as bundle:
    for file in sorted(files):
        bundle.write(file, file.relative_to(root).as_posix())
    bundle.writestr("package.json",json.dumps({"name":"gtt-merchant-test","private":True,"type":"module","engines":{"node":">=24.17.0"},"scripts":{"start":"node server.mjs"}}))
    bundle.writestr("start.cmd",'@echo off\r\ncd /d "%~dp0"\r\nnode server.mjs\r\nif errorlevel 1 pause\r\n')
print(output)
