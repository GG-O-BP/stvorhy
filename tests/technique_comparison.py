"""Compare two complete VocalSet runs and the independent December 21 resonance table."""

import csv
import json
from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path


def load(path, expected):
    items = [
        json.loads(line)
        for line in path.read_text(encoding="utf8").splitlines()
        if line.startswith("{")
    ]
    *measurements, summary = items
    rows = {row["sha256"]: row for row in measurements}
    assert len(rows) == len(measurements) == len(expected) == summary["files"]
    assert rows.keys() == expected.keys()
    assert summary["condition"] == "original"
    assert summary["frames"] == sum(r["frames"] for r in rows.values())
    assert summary["changed"] == sum(bool(r["differences"]) for r in rows.values())
    for digest, row in rows.items():
        assert row["file"] == expected[digest]
        assert row["frames"] > 0
    return rows, summary


def compare(before, after):
    expected = {
        sha256(p.read_bytes()).hexdigest(): p.name
        for p in Path("public/vocalset").glob("*.wav")
    }
    assert len(expected) == 26
    old, a = load(before, expected)
    new, b = load(after, expected)
    with Path("docs/twang-results-20261221.csv").open(encoding="utf-8-sig") as f:
        table = {r["sha256"]: r for r in csv.DictReader(f)}
    for digest, row in new.items():
        assert old[digest] == row, (expected[digest], old[digest], row)
        recorded = table[digest]
        for key, value in {
            "active": row["frames"],
            "resonance_attempts": row["resonanceAttempts"],
            "resolved": row["resolved"],
            "twang": row["counts"].get("트왱", 0),
            "twang_belt": row["counts"].get("트왱 벨팅", 0),
            "dropped_belt": row["dropped"],
        }.items():
            assert int(recorded[key]) == value, (
                expected[digest],
                key,
                recorded[key],
                value,
            )
    assert a == b
    print(f"{len(new)} VocalSet files, {b['frames']} frames, all counters equal")
    print(
        "December 21 resonance reference matched, differences from December 16:",
        b["changed"],
    )


if __name__ == "__main__":
    cli = ArgumentParser(description=__doc__)
    cli.add_argument("before", type=Path)
    cli.add_argument("after", type=Path)
    args = cli.parse_args()
    compare(args.before, args.after)
