"""No GPU, weights, account or network access needed for the host contracts."""

from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import fission


class Host(unittest.TestCase):
    def test_accelerators_are_timed_and_failed_devices_excluded(self):
        torch = SimpleNamespace(
            float32="float32",
            bfloat16="bfloat16",
            cuda=SimpleNamespace(
                is_available=lambda: True, device_count=lambda: 2, get_device_capability=lambda i: (8, 0)
            ),
            xpu=SimpleNamespace(is_available=lambda: True, device_count=lambda: 1),
        )
        threads = []
        torch.set_num_threads = threads.append

        def probe(_, device, dtype):
            if device == "cuda:0":
                raise RuntimeError("unsupported STFT")
            if device == "cpu":
                return 2 if threads[-1] == 2 else 3
            return {"cuda:1": 4, "xpu:0": 1}[device]

        with patch.object(fission, "probe", probe):
            self.assertEqual(
                fission.local_devices(torch),
                [("xpu:0", "float32"), ("cpu", "float32"), ("cuda:1", "bfloat16")],
            )
        self.assertIn(threads[-1], [1, 2])

    def test_protocol(self):
        for size in ("Small", "Large"):
            for quality in ("medium", "high", "highest"):
                for stems in ("all", "vocals"):
                    data = f"v1-{size} {quality} {stems} 2\n".encode() + bytes(16)
                    self.assertEqual(fission.parse(data, False)[:4], ("v1-" + size, quality, stems, 2))
                    with self.assertRaises(ValueError):
                        fission.parse(data, True)
                    with self.assertRaises(ValueError):
                        fission.parse(data[:-1], False)
        with self.assertRaises(ValueError):
            fission.parse(b"v1-Small fast all 2\n" + bytes(16), False)

    def test_dereverb_is_large_only_and_has_independent_effort(self):
        for remote in (False, True):
            for quality in ("medium", "high", "highest"):
                header = "v1-Large medium vocals 2" + (" swift -55 -" if remote else "")
                request = (header + " dereverb=" + quality + "\n").encode() + bytes(16)
                *_, analysis, effort = fission.parse(request, remote)
                self.assertEqual(effort, quality)
                self.assertEqual(analysis, ["swift", "-55", "-"] if remote else [])
                with self.assertRaises(ValueError):
                    fission.parse(request.replace(b"Large", b"Small"), remote)
                with self.assertRaises(ValueError):
                    fission.parse(request.replace(b"dereverb=", b"dereverb=bad"), remote)

    def test_one_process_per_phase(self):
        mix, vocals, backing = bytes(range(32)), bytes(16), bytes([20]) * 16
        with patch.dict(sys.modules, torch=SimpleNamespace(cuda=SimpleNamespace(empty_cache=lambda: None))):
            for mode in ("mftfa", "split", "swift", "rmvpe", "fcpe"):
                for tracks in ("vocals", "all"):
                    stages = []
                    stems = vocals + (backing if tracks == "all" else b"") + bytes([13]) * 16
                    data = f"v1-Large highest {tracks} 2 {mode} -55 ja dereverb=high\n".encode() + mix

                    def separate(audio, remote):
                        stages.append("separate")
                        self.assertTrue(remote)
                        self.assertEqual(audio, data)
                        return stems

                    def analyze(cmd, input, check):
                        stages.append(cmd[2])
                        self.assertEqual(cmd[3:], [mode, "2", "-55", "ja"])
                        self.assertEqual(bytes(input), mix if cmd[2] == "before" else vocals)

                    with (
                        patch.object(fission, "separate", separate),
                        patch.object(fission.subprocess, "run", analyze),
                        patch.object(Path, "read_bytes", return_value=b"analysis"),
                    ):
                        self.assertEqual(fission.process_song(data), stems + b"analysis")
                    before = ["before"] if mode in ("mftfa", "split") else []
                    self.assertEqual(stages, before + ["separate", "after"])


if __name__ == "__main__":
    unittest.main()
