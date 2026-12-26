"""Build the same Chrome ZIP on Windows and macOS using only the Python standard library."""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
from zipfile import ZipFile, ZipInfo, ZIP_STORED

root = Path(__file__).resolve().parents[1]
files = ("manifest.json", "skip.js", "worker.js")


def build():
    version = json.loads((root / "manifest.json").read_text(encoding="utf-8"))["version"]
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
        raise ValueError("Expected a three-part version")
    buf = BytesIO()
    with ZipFile(buf, "w") as archive:
        for name in files:
            data = (root / name).read_bytes()
            if b"\r\n" in data:
                raise ValueError(f"{name} must use LF line endings")
            # Fixed order, metadata and uncompressed bytes avoid OS and zlib differences.
            entry = ZipInfo("YouTubeSkip/" + name, date_time=(1980, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data, compress_type=ZIP_STORED)
    payload = buf.getvalue()
    target = root / "dist" / f"YouTubeSkip-{version}.zip"
    target.parent.mkdir(exist_ok=True)
    target.write_bytes(payload)
    checksum = sha256(payload).hexdigest() + "  " + target.name + "\n"
    target.with_suffix(".zip.sha256").write_bytes(checksum.encode("ascii"))
    print(checksum, end="")


if __name__ == "__main__":
    build()
