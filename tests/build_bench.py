"""Alternate two prepared checkouts, using each one's installed Node and build tools."""

import argparse
import json
import os
import re
import subprocess
from pathlib import Path
from time import perf_counter


def measure(command, root, env):
    start = perf_counter()
    result = subprocess.run(
        command,
        cwd=root,
        env=env,
        text=True,
        check=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    return (perf_counter() - start) * 1000, result.stdout


def run(root, node):
    env = dict(os.environ)
    env["PATH"] = os.pathsep.join([str(node.parent), env["PATH"]])
    env["NO_COLOR"] = "1"
    name = subprocess.check_output([node, "-v"], text=True).strip()
    tsc, _ = measure([root / "node_modules/.bin/tsc", "--noEmit"], root, env)
    build, log = measure(["npm", "run", "build"], root, env)
    vite = re.search(r"built in ([0-9.]+)(ms|s)", log)
    assert vite, log[-400:]
    return {
        "node": name,
        "tsc": tsc,
        "build": build,
        "vite": float(vite[1]) * (1 if vite[2] == "ms" else 1000),
    }


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("before", type=Path)
    cli.add_argument("after", type=Path)
    cli.add_argument("--old-node", type=Path, required=True)
    cli.add_argument("--new-node", type=Path, required=True)
    cli.add_argument("--pairs", type=int, default=4)
    args = cli.parse_args()
    if args.before.samefile(args.after) or args.pairs < 1:
        cli.error("Use two distinct working copies and at least one pair")
    cases = [
        ("before", args.before, args.old_node),
        ("after", args.after, args.new_node),
    ]
    for i in range(args.pairs):
        for side, root, node in cases if i % 2 else cases[::-1]:
            try:
                sample = run(root.resolve(), node.resolve(strict=True))
            except subprocess.CalledProcessError as cause:
                raise SystemExit(cause.stdout[-2500:]) from cause
            print(json.dumps({"pair": i + 1, "side": side, **sample}), flush=True)


if __name__ == "__main__":
    main()
