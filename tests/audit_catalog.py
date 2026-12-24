"""Validate the practice catalogue in a working copy or an unpacked source build."""
from pathlib import Path
import runpy
import subprocess

root = Path(__file__).resolve().parents[1]
subprocess.run(
    ["node", "--experimental-strip-types", "--test", "tests/next-index.test.ts"],
    cwd=root, check=True,
)
# The development archive and its checks stay together in the checkout.
# A missing file in a checkout must still fail its original checks.
archive = root / "tests/audit_references.py"
# Initializing Git in a packaged copy should not turn it into a checkout
# that requires the historical files. Check the index only if both are gone.
present = archive.exists() or (root / "docs/reference-audit.md").exists()
if not present and (root / ".git").exists():
    present = bool(subprocess.check_output(
        ["git", "ls-files", "--", "tests/audit_references.py", "docs/reference-audit.md"],
        cwd=root,
    ))
if present:
    runpy.run_path(str(archive), run_name="__main__")
