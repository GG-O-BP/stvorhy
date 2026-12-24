"""Build the bundled on-device reading candidates from the local IPA dictionary.

Optional reproducible resource preparation only. No downloads, no user input.
Debian mecab-ipadic 2.7.0-20070801+main-3. See public/licenses/IPADIC.txt.
"""
from array import array
import csv
import gzip
from pathlib import Path
import shutil
import sys

source = Path("/usr/share/mecab/dic/ipadic")
notice = Path("/usr/share/doc/mecab-ipadic/copyright")
public = Path(__file__).resolve().parents[1] / "public"
target = public / "dictionaries"
target.mkdir(exist_ok=True)
shutil.copyfile(notice, public / "licenses/IPADIC.txt")


def write(name, data):
    with (target / (name + ".bin")).open("wb") as dest:
        with gzip.GzipFile(filename="", fileobj=dest, mode="wb", mtime=0, compresslevel=9) as f:
            f.write(data)


# Indexed at runtime by UTF-16 code units. Keep surface forms and both
# orthographic and spoken readings, including particle pronunciations.
entries = set()
for path in sorted(source.glob("*.csv")):
    with path.open(encoding="euc_jp", newline="") as f:
        for row in csv.reader(f):
            word, left, right, cost = row[:4]
            reading, sound = row[11:13]
            if not word or not reading or reading == "*" or "\t" in word:
                continue
            entries.add("\t".join([word, left, right, cost, reading, sound if sound != reading else ""]))
serialized = "\n".join(sorted(entries, key=lambda row: row.encode("utf-16-be")))
write("ipadic", serialized.encode())
with (source / "matrix.def").open() as f:
    rows, cols = map(int, f.readline().split())
    costs = array("h", [rows, cols] + [0] * (rows * cols))
    for record in f:
        previous, current, cost = map(int, record.split())
        costs[2 + rows * current + previous] = cost
    if sys.byteorder == "big":
        costs.byteswap()
    write("connections", costs.tobytes())
print(f"{len(entries)} lexical entries, {rows} × {cols} connections")
