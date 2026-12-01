"""为 AWS 测试实例收集共享钱包实际依赖，不打包本机状态或商户凭据。"""
import hashlib
import re
import sys
import zipfile
from pathlib import Path

app = Path(__file__).resolve().parents[1]
build = sys.argv[1]
if not re.fullmatch(r"[a-zA-Z0-9_-]+", build):
    raise ValueError("构建号无效")
output = app / "update/merchant-test-wallet" / f"merchant-test-wallet-{build}.zip"
output.parent.mkdir(parents=True, exist_ok=True)
files = {
    app / name for name in (
        "shared-wallet.mjs", "wallet-settings.mjs", "online-test.mjs", "gateway-client.mjs",
        "deploy/install.sh", "deploy/provision.mjs", "deploy/ledger-transfer.mjs", "package.json", "package-lock.json",
        "public/wallet.html", "public/wallet.js", "public/history.js", "public/style.css",
        "lib/shared/database/worker.js", "migrations/postgres/0001-baseline.json",
        "migrations/postgres/0001-game-events.sql",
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
print(output)
print(hashlib.sha256(output.read_bytes()).hexdigest())
