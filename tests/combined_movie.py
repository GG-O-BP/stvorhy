"""Check the actual WebM copied out of Android after a full-length take."""
import argparse
import json
import math
import subprocess
from pathlib import Path


def check(path, seconds):
    probe = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-of", "json", "-show_entries",
        "stream=index,codec_name,width,height:packet=stream_index,pts_time,duration_time:format=duration",
        path,
    ]))
    streams = {s["codec_name"]: s for s in probe["streams"]}
    assert len(probe["streams"]) == 2 and set(streams) == {"vp8", "opus"}, streams
    video = streams["vp8"]
    assert (video["width"], video["height"]) == (960, 1080), video
    assert abs(float(probe["format"]["duration"]) - seconds) < 0.05

    # WebM timecodes are rounded to milliseconds. Opus includes encoder delay.
    frames = 0
    audio_end = 0
    for packet in probe["packets"]:
        pts = float(packet["pts_time"])
        if packet["stream_index"] == video["index"]:
            assert abs(pts - frames / 24) <= 0.001, (frames, pts)
            frames += 1
        else:
            assert abs(pts - audio_end) <= (0.02 if audio_end == 0 else 0.001), (audio_end, pts)
            audio_end = pts + float(packet["duration_time"])
    assert frames == math.ceil(seconds * 24), frames
    assert abs(audio_end - seconds) < 0.05, audio_end

    # Counts and timestamps alone cannot detect a damaged compressed frame.
    decode = ["ffmpeg", "-nostdin", "-v", "error", "-xerror"]
    subprocess.run([*decode, "-i", path, "-map", "0:v", "-map", "0:a", "-f", "null", "-"], check=True)
    last = subprocess.check_output([
        *decode, "-sseof", "-0.25", "-i", path, "-frames:v", "1", "-an", "-pix_fmt", "gray",
        "-f", "rawvideo", "-",
    ])
    assert len(last) == 960 * 1080, "Could not seek to the end of the movie"
    print(f"{frames} VP8 frames, {audio_end:.3f}s Opus, full decode and end seek OK")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("movie", type=Path)
    parser.add_argument("--seconds", type=float, default=210)
    args = parser.parse_args()
    check(args.movie, args.seconds)
