"""Condense synthetic ORT benchmarks, retaining first runs, failures and output agreement."""

import argparse
import csv
import sys
from pathlib import Path

from bench_summary import read, summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("web", type=Path)
    parser.add_argument("precision", type=Path)
    parser.add_argument("--disabled", type=Path)
    parser.add_argument("--software", type=Path)
    parser.add_argument("--android", type=Path)
    parser.add_argument("--hardware", type=Path)
    args = parser.parse_args()
    out = csv.writer(sys.stdout, lineterminator="\n")
    out.writerow(
        [
            "모델",
            "실행기",
            "조건",
            "그래프",
            "바이트",
            "초기화 ms",
            "첫 실행 ms",
            "반복 N",
            "중앙 ms",
            "P95 ms",
            "최대 ms",
            "동일 플랫폼 CPU 1과 해시 일치",
            "출력 최대 절대차",
            "평균 절대차",
            "실행 결과",
        ]
    )
    baseline = {}
    for path, label in [
        (args.web, "브라우저"),
        (args.disabled, "브라우저"),
        (args.software, "SwiftShader"),
        (args.hardware, "WebGPU Vulkan"),
        (args.precision, "Python CPU"),
        (args.android, "Android"),
    ]:
        if not path:
            continue
        rows = read(path)
        if path == args.android:
            # Provider order rotates between graphs. Compare named outputs
            # within the same runtime, without assuming Web's output order.
            baseline = {
                r["model"]: r["hashes"]
                for r in rows
                if r["provider"] == "cpu" and "hashes" in r
            }
        for r in rows:
            model = r["model"]
            config = r.get("variant") or r["provider"]
            runtime = f"{label} {r['abi']}" if "abi" in r else label
            if path == args.hardware:
                runtime += " " + " ".join(r["requestedAdapter"])
            line = [model, runtime, config, r.get("opt", "all"), r.get("bytes", "")]
            if "error" in r:
                message = "어댑터 없음" if r["error"] == "no adapter" else "실패"
                out.writerow([*line, *([""] * 9), message])
                continue
            times = r.get("times") or r["wall"]
            metrics = [r["init"], times[0], *summary(times[1:])]
            hashes = ""
            if path == args.web and config == "1":
                baseline[model] = r["hashes"]
            if "hashes" in r and model in baseline:
                hashes = "일치" if baseline[model] == r["hashes"] else "다름"
            out.writerow(
                [
                    *line,
                    *(round(v, 5) for v in metrics),
                    hashes,
                    r.get("maximum", ""),
                    r.get("mae", ""),
                    "반복 출력 차이" if r.get("changed") else "완료",
                ]
            )


if __name__ == "__main__":
    main()
