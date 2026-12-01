"""为 AWS 测试实例收集共享钱包实际依赖，不打包本机状态或商户凭据。"""
import hashlib
import re
import argparse
import zipfile
from pathlib import Path

app = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("--artifact", required=True, choices=["merchant-test-wallet", "merchant-Test"])
parser.add_argument("--build-id", required=True)
options = parser.parse_args()
if not re.fullmatch(r"[a-zA-Z0-9_-]+", options.build_id):
    raise ValueError("构建号无效")
desktop = options.artifact == "merchant-Test"
output = app / "update" / options.artifact / f"{options.artifact}-{options.build_id}.zip"
output.parent.mkdir(parents=True, exist_ok=True)
if desktop:
    files = {app / name for name in ("server.mjs", "catalog-data.json", "README.md", "package.json")}
    files.update((app / "public").glob("*"))
    files.update((app / "frontend/game-covers/images").glob("*.png"))
else:
    files = {
        app / name for name in (
            "shared-wallet.mjs", "deploy/install.sh", "deploy/provision.mjs", "deploy/ledger-transfer.mjs",
            "package.json", "package-lock.json", "public/wallet.html", "public/wallet.js",
            "public/history.js", "public/style.css", "lib/shared/database/worker.js",
            "migrations/postgres/0001-baseline.json", "migrations/postgres/0001-game-events.sql",
        )
    }
pending = [file for file in files if file.suffix in {".js", ".mjs"}]
pattern = re.compile(r"""(?:from\s+|import\s*\(\s*|import\s+)["'](\.[^"']+\.m?js)["']""")
while pending:
    file = pending.pop()
    for name in pattern.findall(file.read_text(encoding="utf-8")):
        dependency = (file.parent / name).resolve()
        dependency.relative_to(app)
        if dependency not in files:
            files.add(dependency)
            pending.append(dependency)

with zipfile.ZipFile(output, "x", compression=zipfile.ZIP_DEFLATED) as archive:
    for file in sorted(files):
        archive.write(file, "merchant-Test/" + file.relative_to(app).as_posix())
    if desktop:
        archive.writestr("start.cmd", '@echo off\r\ncd /d "%~dp0"\r\nnode merchant-Test/server.mjs\r\nif errorlevel 1 pause\r\n')
        archive.writestr("package.json", '{"private":true,"scripts":{"start":"node merchant-Test/server.mjs"}}')
        archive.write(app / "README.md", "README.md")
print(output)
print(hashlib.sha256(output.read_bytes()).hexdigest())
