"""No GPU, weights, account or network access needed for the host contracts."""

from itertools import product
import gzip
import os
from io import BytesIO
from hashlib import sha256
from http.client import HTTPConnection
from http.server import HTTPServer
from pathlib import Path
from queue import Queue
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Event, Thread
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import fission


class Host(unittest.TestCase):
    def test_prefetch_is_verified_and_excludes_large_instrument_models(self):
        downloaded = []

        def download(url, path, hash_prefix):
            self.assertIn(f"/{fission.REVISION}/", url)
            self.assertEqual(url.split("/")[-1], path.name)
            self.assertEqual(hash_prefix, path.stem.split("-")[-1])
            downloaded.append(path.name)
            path.write_bytes(b"test")

        spec = SimpleNamespace(encoder_weights="enc-abc.pt", separator_weights={
            ("vocals",): "v-def.pt", ("bass",): "b-123.pt", ("drums",): "d-456.pt",
        })
        torch = SimpleNamespace(hub=SimpleNamespace(set_dir=lambda path: None))
        package = SimpleNamespace(models=SimpleNamespace(MODELS={"v1-Large": spec}))
        with TemporaryDirectory() as folder, patch.object(Path, "cwd", return_value=Path(folder)), \
                patch.dict(sys.modules, torch=torch, stem_fission=package):
            self.assertIsNone(fission.prefetch(""))
            with patch.object(fission, "download_weight", download):
                fission.prefetch("v1-Large")(fission.no_progress)
            self.assertCountEqual(downloaded, ["enc-abc.pt", "v-def.pt"])
            with patch.object(fission, "download_weight", side_effect=ValueError("hash mismatch")):
                with self.assertRaisesRegex(ValueError, "hash mismatch"):
                    fission.prefetch("v1-Large")(fission.no_progress)

    def test_resume_checked_weight(self):
        def response(data, total, start=None):
            stream = BytesIO(data)
            stream.headers = {"Content-Length": str(total)}
            stream.status = 200
            if start is not None:
                stream.status = 206
                stream.headers["Content-Range"] = f"bytes {start}-5/6"
            return stream

        url = "https://example.invalid/weight"
        digest = sha256(b"abcdef").hexdigest()
        for resumed in (True, False):
            tail = response(b"def", 3, 3) if resumed else response(b"abcdef", 6)
            with TemporaryDirectory() as folder, patch("time.sleep"), patch(
                "urllib.request.urlopen", side_effect=[response(b"abc", 6), TimeoutError(), tail]
            ) as fetch:
                path = Path(folder) / "weight"
                fission.download_weight(url, path, digest)
                self.assertEqual(path.read_bytes(), b"abcdef")
                self.assertEqual(fetch.call_args.args[0].get_header("Range"), "bytes=3-")
                self.assertEqual(list(Path(folder).iterdir()), [path])
        with TemporaryDirectory() as folder, patch(
            "urllib.request.urlopen", return_value=response(b"bad", 3)
        ) as fetch:
            path = Path(folder) / "weight"
            with self.assertRaisesRegex(ValueError, "hash mismatch"):
                fission.download_weight(url, path, digest)
            self.assertFalse(path.exists())
            fetch.assert_called_once()

    def test_real_chunk_callback_counts_and_restoration(self):
        class Separator:
            overlap = 4

            def _separate_chunk(self, x):
                return x * 2

            def separate(self, audio, rate):
                return [self._separate_chunk(i) for i in range(11)]

        stages = []
        with patch.dict(sys.modules, {"stem_fission.pipeline": SimpleNamespace(CHUNK_LENGTH=8)}):
            engine = Separator()
            actual = fission.separate_windows(engine, SimpleNamespace(size=lambda _: 16),
                                              lambda *args: stages.append(args))
            self.assertEqual(actual, [i * 2 for i in range(11)])
            self.assertEqual(stages, [("separate", i, 11) for i in range(12)])
            self.assertNotIn("_separate_chunk", vars(engine))

    def test_cuda_retry_fresh_process_before_install(self):
        def result(detail):
            return subprocess.CompletedProcess([], int(bool(detail)), stderr=detail)

        stages = []
        with patch.object(fission, "native_cuda_driver", return_value=None), patch.object(subprocess, "run", side_effect=[
            result(b"802\n"), result(b"100\n"), result(b""),
        ]) as run, patch("time.sleep") as sleep:
            fission.wait_for_cuda(stages.append)
        self.assertEqual(stages, ["cuda"])
        self.assertEqual([c.args[0] for c in sleep.call_args_list], [2, 4])
        self.assertEqual(run.call_count, 3)
        for call in run.call_args_list:
            self.assertEqual(call.args[0], [sys.executable, "-I", "-c", fission.CUDA_PROBE])
            self.assertLessEqual(call.kwargs["timeout"], 15)

    def test_cuda_recovery_uses_the_validated_driver_for_both_workers(self):
        driver = "/usr/lib/x86_64-linux-gnu/libcuda.so.595.112.13"
        attempts = [subprocess.CompletedProcess([], 1, stderr=b"803"),
                    subprocess.CompletedProcess([], 0, stderr=b"")]
        with patch.dict(os.environ, LD_PRELOAD="existing.so"), \
                patch.object(fission, "native_cuda_driver", return_value=driver), \
                patch.object(subprocess, "run", side_effect=attempts) as run, \
                patch("ctypes.CDLL") as load, patch("time.sleep"):
            fission.wait_for_cuda(lambda _: None)
            self.assertIsNone(run.call_args_list[0].kwargs["env"])
            self.assertEqual(run.call_args.kwargs["env"]["STVORHY_CUDA_WARM"], "1")
            self.assertEqual(run.call_args.kwargs["env"]["LD_PRELOAD"], driver + " existing.so")
            load.assert_called_once()
            self.assertEqual(load.call_args.args[0], driver)
            self.assertEqual(os.environ["LD_PRELOAD"], driver + " existing.so")

    def test_cuda_bounded_retry_and_private_error_codes(self):
        for detail, reason, count in [
            (b"803", "incompatible:0:0:803", 5),
            (b"804", "incompatible:0:0:804", 5),
            (b"100", "device:0:0:100", 5),
            (b"802", "initializing:0:0:802", 5),
            (b"driver", "driver:0:0:0", 5),
            (b"uvm", "uvm:0:0:0", 5),
            (b"999", "cuda:0:0:999", 5),
            (b"private", "cuda:0:0:0", 5),
        ]:
            result = subprocess.CompletedProcess([], 1, stderr=b"secret\n" + detail + b"\n")
            with patch.object(subprocess, "run", return_value=result) as run, patch("time.sleep"), \
                    patch.object(fission, "uvm_recovery", return_value=None), \
                    self.assertRaises(fission.CudaFailure) as exc:
                fission.install(lambda stage: self.assertEqual(stage, "cuda"))
            self.assertEqual(run.call_count, count)
            self.assertEqual(fission.failure_status("cuda", exc.exception), "error:cuda:" + reason)

    def test_repeated_uvm_io_failure_uses_driver_recovery_action(self):
        eio = subprocess.CompletedProcess([], 1, stderr=b"uvm\n")
        for action, reason in [(b"Reboot", "uvmreboot"), (b"Reset", "uvmreset"), (b"None", None),
                               (b"Drain and Reset", "uvmreset"), (b"N/A", None)]:
            smi = subprocess.CompletedProcess([], 0, stdout=b"  GPU Recovery Action    : " + action + b"\n")
            with patch.object(subprocess, "run", side_effect=[eio, eio, smi, subprocess.CompletedProcess([], 0)]) as run, \
                    patch.object(fission, "native_cuda_driver", return_value=None), patch("time.sleep"):
                if reason:
                    with self.assertRaises(fission.CudaFailure) as exc:
                        fission.wait_for_cuda(lambda _: None)
                    self.assertEqual(exc.exception.reason, reason)
                    self.assertEqual(run.call_count, 3)
                else:
                    fission.wait_for_cuda(lambda _: None)
                    self.assertEqual(run.call_count, 4)
                self.assertEqual(run.call_args_list[2].args[0], ["nvidia-smi", "-q"])

    def test_cuda_probe_distinguishes_host_uvm_io_error(self):
        # The same CUDA 999 may also be transient. Diagnose the host only
        # when opening its UVM device returns EIO.
        import errno

        def fail(*args, **kwargs):
            raise RuntimeError("CUDA unknown error")

        torch = SimpleNamespace(version=SimpleNamespace(cuda="12.8"), ones=fail, bfloat16="bf16")
        driver = SimpleNamespace(cuInit=lambda _: 999)
        for code, detail in [(errno.EIO, "uvm"), (errno.EACCES, "999")]:
            with patch.dict(sys.modules, torch=torch), patch("ctypes.CDLL", return_value=driver), \
                    patch("os.open", side_effect=OSError(code, "private")) as opened, \
                    self.assertRaises(SystemExit) as exc:
                exec(fission.CUDA_PROBE, {})
            opened.assert_called_once_with("/dev/nvidia-uvm", os.O_RDWR)
            self.assertEqual(exc.exception.code, detail)

    def test_cuda_compute_does_not_depend_on_direct_uvm_access(self):
        class Tensor:
            def __matmul__(self, other):
                return self

            def __getitem__(self, index):
                return self

            def item(self):
                return 16

        def ones(shape, dtype, device):
            self.assertEqual((shape, dtype, device), ((16, 16), "bf16", "cuda:0"))
            return Tensor()

        torch = SimpleNamespace(version=SimpleNamespace(cuda="12.8"), ones=ones, bfloat16="bf16")
        with patch.dict(sys.modules, torch=torch), patch("os.open", side_effect=OSError(5, "EIO")) as opened:
            exec(fission.CUDA_PROBE, {})
        opened.assert_not_called()

    def test_private_error_codes(self):
        for error, expected in (
            (RuntimeError("CUDA"), "cuda:0:0"),
            (RuntimeError("CUDA out of memory"), "vram:0:0"),
            (OSError(28, "private path"), "disk:0:0"),
            (subprocess.CalledProcessError(-9, ["private"]), "signal:-9:0"),
            (subprocess.CalledProcessError(1, ["secret"], output=b"No matching distribution for private-package"), "version:1:0"),
            (subprocess.CalledProcessError(2, ["private"], output=b"HTTP Error 503 https://secret/"), "failed:2:503"),
        ):
            self.assertEqual(fission.failure_status("audio", error), "error:audio:" + expected)

    def test_authenticated_startup_and_inference_failure(self):
        for fail_install in (True, False):
            port = Queue()
            release, finished = Event(), Event()
            progress_seen = Event()
            bundle = gzip.compress(b"mock")

            class Stop(Exception):
                pass

            class LocalServer(HTTPServer):
                def __init__(self, address, handler):
                    super().__init__(("127.0.0.1", 0), handler)
                    port.put(self.server_port)

                def handle_request(self):
                    self.timeout = 0.02
                    if finished.is_set():
                        raise Stop()
                    super().handle_request()

            def prepare(report):
                report("audio")
                if not release.wait(3):
                    raise TimeoutError()
                if fail_install:
                    raise subprocess.CalledProcessError(1, ["private"], output=b"ECONNRESET token")

            def infer(data, report):
                report("separate", 31, 122)
                if not progress_seen.wait(3):
                    raise TimeoutError()
                report("duet")
                raise RuntimeError("CUDA out of memory")

            def serve():
                try:
                    fission.serve("test", infer, analysis_hash=sha256(bundle).hexdigest(), prepare=prepare)
                except Stop:
                    pass

            with patch("http.server.HTTPServer", LocalServer), patch.object(Path, "write_bytes"):
                thread = Thread(target=serve, daemon=True)
                thread.start()
                try:
                    local_port = port.get(timeout=3)

                    def request(path="/status", body=None, auth="test"):
                        conn = HTTPConnection("127.0.0.1", local_port, timeout=2)
                        try:
                            conn.request("GET" if body is None else "POST", path, body, {"Authorization": "Bearer " + auth})
                            response = conn.getresponse()
                            if path == "/status" and response.status == 200:
                                self.assertRegex(response.getheader("X-Stvorhy-Worker"), r"^[a-f0-9]{16}$")
                                self.assertEqual(response.getheader("Access-Control-Expose-Headers"), "X-Stvorhy-Worker")
                            return response.status, response.read()
                        finally:
                            conn.close()

                    def expect(value):
                        for _ in range(100):
                            result = request()
                            if result == (200, value):
                                return
                            finished.wait(0.01)
                        self.fail(result)

                    expect(b"install:audio")
                    self.assertEqual(request(auth="bad")[0], 403)
                    self.assertEqual(request("/analysis", bundle)[0], 409)
                    self.assertEqual(request("/input/0", b"mock")[0], 409)
                    release.set()
                    if fail_install:
                        expect(b"error:audio:network:1:0")
                        self.assertEqual(request("/input/0", b"mock")[0], 409)
                        expect(b"error:audio:network:1:0")
                    else:
                        expect(b"setup")
                        self.assertEqual(request("/analysis", bundle)[0], 204)
                        self.assertEqual(request("/input/0", b"mock")[0], 204)
                        self.assertEqual(request("/run/4", b"")[0], 202)
                        expect(b"running:separate:31:122")
                        self.assertEqual(request(auth="bad")[0], 403)
                        progress_seen.set()
                        expect(b"error:duet:vram:0:0")
                    self.assertEqual(request(auth="bad")[0], 403)
                finally:
                    progress_seen.set()
                    release.set()
                    finished.set()
                    thread.join(2)
                    self.assertFalse(thread.is_alive())

    def test_concurrent_upload_and_one_inference(self):
        port, inputs = Queue(), []
        stopped = Event()

        class Stop(Exception):
            pass

        class Loopback(HTTPServer):
            def __init__(self, address, handler):
                super().__init__(("127.0.0.1", 0), handler)
                port.put(self.server_port)

            def handle_request(self):
                self.timeout = 0.02
                if stopped.is_set():
                    raise Stop()
                super().handle_request()

        def run():
            def infer(data):
                inputs.append(bytes(data))
                return bytes(data)[::-1]

            try:
                fission.serve("test", infer)
            except Stop:
                pass

        with patch("http.server.HTTPServer", Loopback), patch.object(fission, "CHUNK", 4):
            thread = Thread(target=run, daemon=True)
            thread.start()
            local_port = port.get(timeout=2)
            auth = {"Authorization": "Bearer test"}

            def connection():
                return HTTPConnection("127.0.0.1", local_port, timeout=2)

            def request(path, body=None):
                conn = connection()
                try:
                    conn.request("GET" if body is None else "POST", path, body, auth)
                    response = conn.getresponse()
                    return response.status, response.read()
                finally:
                    conn.close()

            slow = connection()
            try:
                # Leave a POST body incomplete. Other requests must not queue behind it.
                slow.request("POST", "/input/4", b"ef", {**auth, "Content-Length": "4"})
                self.assertEqual(request("/input/8", b"ij")[0], 204)
                self.assertEqual(request("/input/8", b"ij")[0], 204)
                self.assertEqual(request("/input/8", b"XX")[0], 409)
                self.assertEqual(request("/input/0", b"abcd")[0], 204)
                self.assertEqual(request("/input/0", b"abc")[0], 409)
                self.assertEqual(request("/input/1", b"bcde")[0], 413)
                self.assertEqual(request("/run/4", b"")[0], 409)
                self.assertEqual(request("/run/10", b"")[0], 409)
                slow.send(b"gh")
                self.assertEqual(slow.getresponse().status, 204)
                self.assertEqual(request("/input/4", b"efgh")[0], 204)
                self.assertEqual(request("/run/10", b"")[0], 202)
                self.assertEqual(request("/run/10", b"")[0], 202)
                self.assertEqual(request("/input/0", b"XXXX")[0], 409)
                for _ in range(100):
                    if request("/status") == (200, b"done:10"):
                        break
                    stopped.wait(0.01)
                self.assertEqual(inputs, [b"abcdefghij"])
                self.assertEqual(request("/output/8"), (200, b"ba"))
                self.assertEqual(request("/output/0"), (200, b"jihg"))
                self.assertEqual(request("/output/4"), (200, b"fedc"))
            finally:
                slow.close()
                stopped.set()
                thread.join(2)
                self.assertFalse(thread.is_alive())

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

    def test_ordered_vocal_options_are_large_only(self):
        for remote, bgv, reverb, duet in product((False, True), repeat=4):
            fields = ["swift", "-55"] if remote else []
            options = (["gabox"] if bgv else []) + (["deeffect"] if reverb else [])
            if duet:
                options.append('unmixx')
            header = " ".join(["v1-Large medium vocals 2", *fields, *options])
            data = (header + "\n").encode() + bytes(16)
            *_, analysis, passes = fission.parse(data, remote)
            self.assertEqual((analysis, passes), (fields, options))
            if options:
                with self.assertRaises(ValueError):
                    fission.parse(data.replace(b"Large", b"Small"), remote)
        for bad in ("gabox gabox", "deeffect gabox", "unmixx gabox", "unmixx unmixx", "dereverb=high", "unknown"):
            with self.assertRaises(ValueError):
                fission.parse(f"v1-Large high vocals 1 {bad}\n".encode() + bytes(16), False)

    def test_one_process_per_phase(self):
        wet, dry, backing = (bytes([i]) * 16 for i in (13, 7, 20))
        modes = ("mftfa", "split", "swift", "rmvpe", "fcpe")
        cases = product(modes, ("vocals", "all"), (1, 2), (False, True), (False, True))
        with patch.dict(sys.modules, torch=SimpleNamespace(cuda=SimpleNamespace(empty_cache=lambda: None))):
            for mode, tracks, channels, dereverb, bgv in cases:
                with self.subTest(mode=mode, tracks=tracks, channels=channels, dereverb=dereverb, bgv=bgv):
                    stages = []
                    mix = bytes(range(16 * channels))
                    guide = dry if dereverb else wet
                    stems = guide + (backing if tracks == "all" else b"")
                    stems += (b"B" * 16 if bgv else b"") + (wet if dereverb else b"")
                    header = f"v1-Large highest {tracks} {channels} {mode} -55"
                    header += (" gabox" if bgv else "") + (" deeffect" if dereverb else "")
                    data = (header + "\n").encode() + mix

                    def separate(audio, remote, report):
                        stages.append("separate")
                        self.assertTrue(remote)
                        self.assertEqual(audio, data)
                        return stems

                    def analyze(cmd, input, check):
                        stages.append(cmd[2])
                        self.assertEqual(cmd[3:], [mode, "1", "-55"])
                        self.assertEqual(bytes(input), guide)

                    with (
                        patch.object(fission, "separate", separate),
                        patch.object(fission.subprocess, "run", analyze),
                        patch.object(Path, "read_bytes", return_value=b"analysis"),
                    ):
                        self.assertEqual(fission.process_song(data), stems + b"analysis")
                    melody = ["melody"] if mode in ("mftfa", "split") else []
                    self.assertEqual(stages, ["separate", *melody, "after"])

    def test_two_guides_share_one_separation(self):
        a, b = b"A" * 16, b"B" * 16
        stems = a + bytes(48) + b
        for mode in ("swift", "split", "mftfa", "fcpe", "rmvpe"):
            data = f"v1-Large high all 2 {mode} -55 gabox deeffect unmixx\n".encode() + bytes(32)
            with (
                patch.dict(sys.modules, torch=SimpleNamespace(cuda=SimpleNamespace(empty_cache=lambda: None))),
                patch.object(fission, "separate", return_value=stems) as split,
                patch.object(fission.subprocess, "run") as analyze,
                patch.object(Path, "read_bytes", side_effect=[b"1A", b"B2!"]),
            ):
                self.assertEqual(fission.process_song(data), stems + (2).to_bytes(4, "little") + b"1AB2!")
                split.assert_called_once_with(data, remote=True, report=fission.no_progress)
                phases = ["melody", "after"] if mode in ("split", "mftfa") else ["after"]
                self.assertEqual(
                    [(call.args[0][2], bytes(call.kwargs["input"])) for call in analyze.call_args_list],
                    [(phase, guide) for guide in (a, b) for phase in phases],
                )

    def test_duet_pitch_provider_overlaps_separation_and_stays_on_gpu(self):
        for mode, available in [("swift", False), ("rmvpe", True), ("rmvpe", False)]:
            begun, separated = Event(), Event()

            def provider():
                begun.set()
                if not separated.wait(2):
                    raise TimeoutError("separation was blocked by optional CUDA setup")
                return available

            def separate(*args, **kwargs):
                if mode != "swift":
                    self.assertTrue(begun.wait(2))
                separated.set()
                return b"A" * 16 + b"B" * 16

            data = f"v1-Large highest vocals 1 {mode} -55 unmixx\n".encode() + bytes(16)
            with (
                patch.dict(sys.modules, torch=SimpleNamespace(cuda=SimpleNamespace(empty_cache=lambda: None))),
                patch.object(fission, "separate", separate),
                patch.object(fission.subprocess, "run") as run,
                patch.object(Path, "read_bytes", return_value=b"pitch"),
            ):
                if mode != "swift" and not available:
                    with self.assertRaisesRegex(RuntimeError, "CUDA"):
                        fission.process_song(data, install_provider=provider)
                    run.assert_not_called()
                    continue
                if mode == "rmvpe":
                    run.side_effect = [subprocess.CalledProcessError(1, "node"), None, None]
                fission.process_song(data, install_provider=provider)
                self.assertEqual(begun.is_set(), mode != "swift")
                self.assertEqual(run.call_count, 3 if mode == "rmvpe" else 2)
                for call in run.call_args_list:
                    cpu = call.kwargs.get("env", {}).get("STVORHY_POD_CPU")
                    self.assertIsNone(cpu)
        with patch.object(subprocess, "run", side_effect=subprocess.TimeoutExpired("node", 120)):
            self.assertFalse(fission.install_pitch_cuda())

    def test_missing_duet_plane_fails_before_pitch(self):
        data = b"v1-Large high all 1 rmvpe -55 unmixx\n" + bytes(16)
        with (
            patch.dict(sys.modules, torch=SimpleNamespace(cuda=SimpleNamespace(empty_cache=lambda: None))),
            patch.object(fission, "separate", return_value=bytes(32)),
            patch.object(fission.subprocess, "run") as analyze,
            self.assertRaisesRegex(ValueError, "stem layout"),
        ):
            fission.process_song(data)
        analyze.assert_not_called()

    def test_small_preserves_original_pitch(self):
        mix, guide = bytes(range(32)), b"g" * 16
        data = b"v1-Small medium vocals 2 split -55\n" + mix
        with (
            patch.dict(sys.modules, torch=SimpleNamespace(cuda=SimpleNamespace(empty_cache=lambda: None))),
            patch.object(fission, "separate", return_value=guide),
            patch.object(fission.subprocess, "run") as run,
            patch.object(Path, "read_bytes", return_value=b"analysis"),
        ):
            fission.process_song(data)
        self.assertEqual(
            [(call.args[0][2], bytes(call.kwargs["input"])) for call in run.call_args_list],
            [("before", mix), ("after", guide)],
        )

    def test_retry_cuda_failure_keeps_final_guide(self):
        data = b"v1-Large high vocals 2 rmvpe -55 gabox deeffect\n" + bytes(32)
        guide = b"g" * 16
        stems = guide + b"b" * 16 + b"w" * 16
        with (
            patch.dict(sys.modules, torch=SimpleNamespace(cuda=SimpleNamespace(empty_cache=lambda: None))),
            patch.object(fission, "separate", return_value=stems),
            patch.object(fission.subprocess, "run", side_effect=[fission.subprocess.CalledProcessError(1, "node"), None]) as run,
            patch.object(Path, "read_bytes", return_value=b"analysis"),
        ):
            self.assertEqual(fission.process_song(data), stems + b"analysis")
        first, retry = run.call_args_list
        self.assertEqual(first.args, retry.args)
        self.assertEqual(bytes(retry.kwargs["input"]), guide)
        self.assertEqual(retry.kwargs["env"]["STVORHY_POD_CPU"], "1")

    def test_incomplete_dereverb_output_never_reaches_analysis(self):
        data = b"v1-Large highest vocals 2 swift -55 deeffect\n" + bytes(32)
        with (
            patch.dict(sys.modules, torch=SimpleNamespace(cuda=SimpleNamespace(empty_cache=lambda: None))),
            patch.object(fission, "separate", return_value=bytes(16)),
            patch.object(fission.subprocess, "run") as run,
            self.assertRaisesRegex(ValueError, "stem layout"),
        ):
            fission.process_song(data)
        run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
