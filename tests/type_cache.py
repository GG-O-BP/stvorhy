"""Verify dependency invalidation under the project's incremental TypeScript settings."""

import json
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

root = Path(__file__).resolve().parents[1]
with TemporaryDirectory() as temp:
    work = Path(temp)
    build_info = work / "tsconfig.tsbuildinfo"
    settings = {
        "extends": str(root / "tsconfig.json"),
        "compilerOptions": {"tsBuildInfoFile": str(build_info), "types": []},
        "include": ["*.ts"],
    }
    (work / "tsconfig.json").write_text(json.dumps(settings), encoding="utf-8")
    (work / "consumer.ts").write_text(
        "import { rate } from './audio.ts'\nexport const hz: number = rate\n",
        encoding="utf-8",
    )

    def verify(valid=True):
        result = subprocess.run(
            [
                "node",
                root / "node_modules/typescript/bin/tsc",
                "--noEmit",
                "--pretty",
                "false",
            ],
            cwd=work,
            text=True,
            check=False,
            capture_output=True,
        )
        errors = result.stdout + result.stderr
        assert (result.returncode == 0) == valid, errors
        if not valid:
            assert "consumer.ts" in errors and "TS2322" in errors, errors
        assert build_info.is_file() and not list(work.glob("*.js"))

    dependency = work / "audio.ts"
    dependency.write_text("export const rate = 44100\n", encoding="utf-8")
    verify()
    verify()
    dependency.write_text("export const rate = '44100'\n", encoding="utf-8")
    verify(False)
    verify(False)
    dependency.write_text("export const rate = 48000\n", encoding="utf-8")
    verify()
    print("Incremental TypeScript caught the changed dependency, retained the error and accepted the fix")
