"""Check the 95 agreed cases and five static-only exceptions against the original ledger.

This script checks documents and paths. The full npm run audit:references
command also checks the TypeScript source graph without running the app.
"""

import re
from pathlib import Path

root = Path(__file__).resolve().parents[1]
docs = root / "docs"
static_ids = {"R017", "R076", "R088", "R096", "R098"}


def check(condition, detail):
    # Keep the acceptance criteria enabled under python -O, too.
    if not condition:
        raise SystemExit(f"레퍼런스 대조 실패 · {detail}")


original = (docs / "vocal-benchmark.md").read_text()
audit = (docs / "reference-audit.md").read_text()
products = original.split("## 제품·교재·도구 100개 비교", 1)[1].split("\n## ", 1)[0]
source = re.findall(
    r"^\| (\d+) +· [^|]*?\*\*(.+?)\*\* ([^|]+)\| (.+?) \| (.+?) \|$",
    products,
    re.MULTILINE,
)
rows = re.findall(
    r'^\| <a id="r(\d+)"></a>R(\d+) \| (.+?) \| (.+?) \| (.+?) \| (.*) \|$',
    audit,
    re.MULTILINE,
)
check(len(rows) == len(source) == 100, f"원문 {len(source)}건, 대장 {len(rows)}건")
static = set()
completed = set()
files = set()
for number, (input_row, entry) in enumerate(zip(source, rows, strict=True), start=1):
    index, name, citations, action, teaching = input_row
    anchor, reference, product, task, lesson, status = entry
    ref = "R" + reference
    check(
        int(index) == number and anchor == reference == f"{number:03d}",
        f"{ref} 번호 또는 순서",
    )
    check("](https://" in citations or "](http://" in citations, f"{ref} 원문 출처")
    check(
        (product, task, lesson) == (name, action, teaching),
        f"{ref} 제품명 또는 요구사항 변경",
    )
    if ref in static_ids:
        check(status.startswith("◇ 정적 검증 · "), f"{ref} 정적 검증 대상 분류")
        check("](../tests/reference_paths.mjs)" in status, f"{ref} 정적 검사 경로")
        static.add(ref)
    else:
        check(status.startswith("☑ 구현 완료 · "), f"{ref} 완료 표시 누락")
        completed.add(ref)
    links = re.findall(r"\]\((\.\./[^)]+)\)", status)
    for folder in ("src", "tests"):
        check(
            any(link.startswith(f"../{folder}/") for link in links),
            f"{ref} {folder} 연결 누락",
        )
    for link in links:
        path = (docs / link.split("#")[0]).resolve()
        check(
            path.is_relative_to(root) and path.is_file() and path.stat().st_size,
            f"{ref} {link}",
        )
        files.add(path)

check(len(completed) == 95 and static == static_ids, "완료 95건과 정적 검증 5건의 범위")
checklist = (docs / "vocal-checklist.md").read_text().split("\n## ", 2)[1]
marked = re.findall(
    r"^- \[x\] \[(R\d{3})\]\(reference-audit.md#(r\d{3})\)", checklist, re.MULTILINE
)
check(
    sorted(marked) == sorted((ref, ref.lower()) for ref in static_ids),
    "정적 검증 체크리스트와 대장 불일치",
)
for text in (audit, checklist):
    check("완료 95/95" in text and "정적 검증 5/5" in text, "요약 건수 불일치")

for code, count in {"L": 40, "T": 28, "E": 12, "G": 6, "P": 10}.items():
    table = re.findall(rf"^\| {code}(\d+) \| (.*) \|$", audit, re.MULTILINE)
    check(
        [int(number) for number, _ in table] == list(range(1, count + 1)),
        f"{code} 항목 누락 또는 순서 변경",
    )
    for index, row in table:
        if code == "L":
            check("☑ 구현" in row and "../src/" in row, f"{code}{index} 구현 경로")
        else:
            related = re.findall(r"\[R(\d+)\]\(#r(\d+)\)", row)
            check(
                related
                and all(a == b and 1 <= int(a) <= len(rows) for a, b in related),
                f"{code}{index} 관련 항목",
            )

quality = (docs / "training-quality.md").read_text()
groups = re.findall(
    r"^\| [^|]+ \| (\d+) \| (R\d{3}(?: R\d{3})*) \|$", quality, re.MULTILINE
)
mapped = []
for count, ids in groups:
    group = ids.split()
    check(len(group) == int(count), f"품질 점검 묶음의 건수 불일치 · {ids}")
    mapped.extend(group)
check(sorted(mapped) == sorted(completed), "품질 점검의 누락·중복 또는 정적 항목 포함")
evidence = set()
for line in quality.splitlines():
    cells = [value.strip() for value in line.split("|")]
    if len(cells) != 5 or not cells[2].startswith("R"):
        continue
    ids = cells[2].split()
    check(set(ids) <= completed, f"품질 점검 범위 밖 번호 · {ids}")
    evidence.update(ids)
    paths = re.findall(r"\]\((\.\./[^)]+)\)", cells[3])
    check(any(x.startswith("../tests/") for x in paths), f"검사 경로 누락 · {ids}")
    for target in paths:
        check((docs / target).is_file(), f"품질 점검의 연결 파일 누락 · {target}")
check(evidence == completed, f"품질 근거 누락 · {sorted(completed - evidence)}")
print(f"품질 점검 {len(groups)}개 묶음 · {len(evidence)}개 과업의 검사 경로 확인")

print(f"제품 요구사항 {len(rows)}건 원문 일치 · 연결 파일 {len(files)}개")
print("수업 절차 40개 · 강사·기관 28건 · 과제 12종 · 장르 6종 · 교육·연구 10건 대조")
print(
    f"대장 기준 완료 {len(completed)}/95 · 정적 검증 {len(static)}/5 · 실환경 검증은 집계 제외",
    *sorted(static),
)
