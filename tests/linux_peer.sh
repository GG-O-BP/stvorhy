set -eu
# PulseAudio claims a session-wide bus name before it creates the private
# socket. Keep the fixture independent of a desktop daemon and other tests.
if [ "${STVORHY_PRIVATE_TEST_BUS:-}" != 1 ]; then
  export STVORHY_PRIVATE_TEST_BUS=1
  exec dbus-run-session -- bash "$0" "$@"
fi
unset STVORHY_PRIVATE_TEST_BUS
# One isolated profile and a silent private PulseAudio server for both apps.
# The WebView's test camera is a generated canvas, no physical camera is opened.
base=$(mktemp -d)
export HOME=$base XDG_CACHE_HOME=$base/cache XDG_DATA_HOME=$base/data XDG_CONFIG_HOME=$base/config
export WEBKIT_DISABLE_DMABUF_RENDERER=1 LIBGL_ALWAYS_SOFTWARE=1
export PULSE_RUNTIME_PATH="$base" PULSE_STATE_PATH="$base" PULSE_SERVER=unix:$base/pulse
mkdir -p "$XDG_CACHE_HOME" "$XDG_DATA_HOME" "$XDG_CONFIG_HOME"
pulseaudio -n --daemonize=no --exit-idle-time=-1 --load="module-native-protocol-unix socket=$base/pulse" >"$base/pulse.log" 2>&1 &
pulse=$!
trap 'kill "$pulse" || :; wait "$pulse" || :;rm -r "$base"' EXIT
sleep .6
pactl load-module module-null-sink sink_name=Solo rate=48000 channels=2 >/dev/null
pactl load-module module-null-sink sink_name=Demo rate=48000 channels=2 >/dev/null
pactl load-module module-sine sink=Demo frequency=440 >/dev/null
pactl load-module module-remap-source master=Demo.monitor source_name=TestKeys source_properties=device.description=TestKeys >/dev/null
pactl set-default-source TestKeys
pactl set-default-sink Solo
# A JS device stub alone is insufficient. Give both processes a private /dev
# without cameras, sound cards or access to the desktop's media portals.
# The host ALSA sequencer is the only device needed for the virtual keys.
shots=${STVORHY_SHOTS:-"$base/shots"}
mkdir -p "$shots" "$base/runtime"
chmod 700 "$base/runtime"
export STVORHY_SHOTS="$(realpath "$shots")"
# Self-contained checks need neither the host network nor a MIDI port.
resources=(--dev-bind /dev/snd/seq /dev/snd/seq)
if [[ "${2:-}" == trainer || "${2:-}" == pitch-video ]]; then
  resources=(--unshare-net)
fi
bwrap --die-with-parent --unshare-pid --ro-bind / / --proc /proc \
  --dev /dev "${resources[@]}" \
  --tmpfs /tmp --tmpfs /run --bind "$base" "$base" \
  --bind "$STVORHY_SHOTS" "$STVORHY_SHOTS" \
  --setenv XDG_RUNTIME_DIR "$base/runtime" --unsetenv WAYLAND_DISPLAY \
  --unsetenv DBUS_SESSION_BUS_ADDRESS --unsetenv PIPEWIRE_REMOTE \
  -- dbus-run-session -- xvfb-run -a -s '-screen 0 1380x910x24' \
  .venv-test/bin/python -u tests/linux_peer.py "$@"
