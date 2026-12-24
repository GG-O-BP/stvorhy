"""Summarize paired local JSONL runs using the nearest-rank P95. Times in milliseconds."""

import argparse
import csv
import json
import math
import statistics
import sys
from pathlib import Path


def read(file):
    return [
        json.loads(line)
        for line in file.read_text().splitlines()
        if line.startswith("{")
    ]


def summary(values):
    values = sorted(values)
    if not values or not all(math.isfinite(v) for v in values):
        raise ValueError("Missing or non-finite observations")
    return (
        len(values),
        statistics.median(values),
        values[math.ceil(0.95 * len(values)) - 1],
        values[-1],
    )


def compare(
    prefix,
    before,
    after,
    old_port,
    new_port,
    web,
    builds=None,
    monitor=None,
    startup=None,
    raster=None,
    clips=None,
    fcpe=None,
    asr=None,
    vowels=None,
):
    def add(metric, state, a, b):
        sa, sb = summary(a), summary(b)
        sign = 1 if metric == "fps" else -1
        change = round(sign * 100 * (sb[1] / sa[1] - 1), 3) if sa[1] else ""
        writer.writerow(
            [prefix, metric, state, *(round(v, 5) for v in (*sa, *sb)), change]
        )

    if not before or len(before) != len(after):
        raise ValueError("Use complete pairs")
    if {row["points"] for row in before} != {row["points"] for row in after}:
        raise ValueError("Different vowel traces")
    for key in ("init", "rss"):
        add(key, "프로세스", [r[key] for r in before], [r[key] for r in after])
    for clock in ("times", "processor"):
        for key in before[0][clock]:
            values = [[row[clock][key] for row in group] for group in (before, after)]
            add(clock + "." + key, "최초", *[[x[0] for x in rows] for rows in values])
            add(
                clock + "." + key,
                "반복",
                *[[v for x in rows for v in x[1:]] for rows in values],
            )
    for source, label, metrics in [
        (raster, "같은 창", ["expert", "raster"]),
        (clips, "선택 구간", ["preview", "wav", "webm"]),
        (fcpe, "분리·피치", ["first", "second", "total"]),
        (asr, "가사·정렬", ["seconds"]),
    ]:
        if not source:
            continue
        sides = [
            [r for r in source if r["side"] == side and not r.get("retry")]
            for side in ["before", "after"]
        ]
        indices = [r["pair"] for r in sides[0]]
        if not indices or indices != [r["pair"] for r in sides[1]]:
            raise ValueError("Missing pairs in " + label)
        for a, b in zip(*sides):
            for key in ("hashes", "sha", "digest"):
                if a.get(key) != b.get(key):
                    raise ValueError("Output changed in " + label)
        if source is clips and "wavDom" in sides[0][0]:
            metrics = [*metrics, "wavDom", "webmDom"]
        for name in metrics:
            if name == "raster":
                for i, n in enumerate([4096, 1024, 8192]):
                    for j, phase in enumerate(["새 화면", "스크롤"]):
                        add(
                            "raster." + str(n),
                            phase,
                            *[[r[name][2 * i + j] for r in side[1:]] for side in sides],
                        )
            else:
                values = [[r[name] for r in side] for side in sides]
                if source is raster:
                    add(name, "최초 묶음", *[v[:1] for v in values])
                    values = [v[1:] for v in values]
                add(label + "." + name, "처리", *values)
    if vowels:
        for mode in ("serial", "parallel", "fail", "praat"):
            pair = [[r for r in side if r["mode"] == mode] for side in vowels]
            indices = [[r.get("trial", 0) for r in side] for side in pair]
            if (
                not indices[0]
                or indices[0] != indices[1]
                or len(set(indices[0])) != len(indices[0])
            ):
                raise ValueError("Incomplete vowel trials " + mode)
            if len({r["sha"] for side in pair for r in side}) != 1:
                raise ValueError("Changed vowel trace " + mode)
            if len({len(r["times"]) for side in pair for r in side}) != 1:
                raise ValueError("Unequal vowel repetitions " + mode)
            add(
                "vowel." + mode,
                "최초",
                *[[r["times"][0] for r in side] for side in pair],
            )
            if len(pair[0][0]["times"]) > 1:
                add(
                    "vowel." + mode,
                    "반복",
                    *[[v for r in side for v in r["times"][1:]] for side in pair],
                )
    if web:
        sides = [[r for r in web if r["port"] == port] for port in (old_port, new_port)]
        if not sides[0] or len(sides[0]) != len(sides[1]):
            raise ValueError("Expected both builds in JSONL")
        for key in (
            "ready",
            "fcp",
            "mic",
            "requestToNote",
            "packetToNote",
            "fps",
            "heap",
            "gaps",
        ):
            add(key, "새 탭", *[[r[key] for r in side] for side in sides])
        add(
            "frameMs",
            "A4 이후",
            *[[v for r in side for v in r["frameMs"]] for side in sides],
        )
    if startup:
        if len({r.get("warm", False) for r in startup}) > 1:
            raise ValueError("Do not combine cold and warm starts")
        sides = [
            [r for r in startup if r["port"] == port] for port in (old_port, new_port)
        ]
        if not sides[0] or [r["round"] for r in sides[0]] != [
            r["round"] for r in sides[1]
        ]:
            raise ValueError("Use complete startup pairs")
        for key in (
            "ready",
            "fcp",
            "resources",
            "bytes",
            "network",
            "dom",
            "ScriptDuration",
            "LayoutDuration",
            "TaskDuration",
            "RecalcStyleDuration",
        ):
            add(
                key,
                "재시작" if startup[0].get("warm") else "시작",
                *[[r[key] for r in side] for side in sides],
            )
    if builds:
        sides = [[r for r in builds if r["side"] == key] for key in ("before", "after")]
        if not sides[0] or [r["pair"] for r in sides[0]] != [
            r["pair"] for r in sides[1]
        ]:
            raise ValueError("Use complete build pairs")
        for key in ("tsc", "vite", "build"):
            add(key, "빌드", *[[r[key] for r in side] for side in sides])
    if monitor:
        sides = [
            [r for r in monitor if r["port"] == port] for port in (old_port, new_port)
        ]
        if not sides[0] or len(sides[0]) != len(sides[1]):
            raise ValueError("Use complete monitor pairs")
        for key in ("cpuPct", "pssKiB"):
            samples = [
                [p[key] for r in side for p in r["usage"] if p.get(key) is not None]
                for side in sides
            ]
            if all(samples):
                add(key, "모니터", *samples)
        for key in ("gaps", "fps"):
            add(key, "모니터", *[[r[key] for r in side] for side in sides])
        add(
            "frameMs",
            "모니터",
            *[[v for r in side for v in r["frameMs"]] for side in sides],
        )


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("before", type=Path)
    cli.add_argument("after", type=Path)
    cli.add_argument("--web", type=Path)
    cli.add_argument("--startup", type=Path)
    cli.add_argument("--builds", type=Path)
    cli.add_argument("--monitor", type=Path)
    for name in ["raster", "clips", "fcpe", "asr"]:
        cli.add_argument("--" + name, type=Path)
    vowel_files = cli.add_mutually_exclusive_group()
    vowel_files.add_argument("--vowels", type=Path, nargs=2)
    vowel_files.add_argument("--paired-vowels", type=Path)
    cli.add_argument("--ports", type=int, nargs=2, default=[1426, 1421])
    cli.add_argument("--label", default="비교")
    cli.add_argument(
        "--exact",
        action="store_true",
        help="Require identical acoustic, pitch and vowel outputs",
    )
    args = cli.parse_args()
    old, new = read(args.before), read(args.after)
    if args.exact and old:
        for key in ("values", "hz", "count", "points"):
            if any(r[key] != old[0][key] for r in old + new):
                raise ValueError("Changed analysis output " + key)
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(
        [
            "실험",
            "지표",
            "구분",
            "이전 N",
            "이전 중앙값",
            "이전 P95",
            "이전 최대",
            "적용 N",
            "적용 중앙값",
            "적용 P95",
            "적용 최대",
            "중앙값 개선율 %",
        ]
    )
    vowels = None
    if args.paired_vowels:
        paired = read(args.paired_vowels)
        vowels = [
            [r for r in paired if r["side"] == side] for side in ("before", "after")
        ]
    elif args.vowels:
        vowels = [read(path) for path in args.vowels]
    compare(
        args.label,
        old,
        new,
        *args.ports,
        read(args.web) if args.web else None,
        read(args.builds) if args.builds else None,
        read(args.monitor) if args.monitor else None,
        read(args.startup) if args.startup else None,
        read(args.raster) if args.raster else None,
        read(args.clips) if args.clips else None,
        read(args.fcpe) if args.fcpe else None,
        read(args.asr) if args.asr else None,
        vowels,
    )
