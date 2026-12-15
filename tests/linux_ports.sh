set -eu
base=$(mktemp -d)
export PULSE_RUNTIME_PATH="$base" PULSE_STATE_PATH="$base" PULSE_SERVER=unix:$base/pulse
pulseaudio -n --daemonize=no --exit-idle-time=-1 --load="module-native-protocol-unix socket=$base/pulse" >"$base/pulse.log" 2>&1 &
pulse=$!
trap 'kill "$pulse" || true;wait "$pulse" || true;rm -r "$base"' EXIT
sleep .7
for id in Loop Primo Secondo Singer;do
pactl load-module module-null-sink sink_name=$id rate=48000 channels=2 >/dev/null
pactl load-module module-remap-source master=$id.monitor source_name=Check$id source_properties=device.description=Check$id >/dev/null
done
pactl set-default-source CheckLoop
pactl set-default-sink Loop
pactl load-module module-sine sink=Primo frequency=220 >/dev/null
pactl load-module module-sine sink=Secondo frequency=440 >/dev/null
.venv-test/bin/python -u tests/linux_ports.py
