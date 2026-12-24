set -eu
# PulseAudio claims a session-wide bus name before it creates the private
# socket. Keep the fixture independent of a desktop daemon and other tests.
if [ "${STVORHY_PRIVATE_TEST_BUS:-}" != 1 ]; then
  export STVORHY_PRIVATE_TEST_BUS=1
  exec dbus-run-session -- bash "$0" "$@"
fi
unset STVORHY_PRIVATE_TEST_BUS
# Chrome is allowed to see exactly these virtual devices and no host sound card.
# This test never writes to the running desktop's PulseAudio server.
base=$(mktemp -d)
export HOME=$base XDG_CACHE_HOME=$base/cache XDG_DATA_HOME=$base/data XDG_CONFIG_HOME=$base/config
export PULSE_RUNTIME_PATH="$base" PULSE_STATE_PATH="$base" PULSE_SERVER=unix:$base/pulse
mkdir -p "$XDG_CACHE_HOME" "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$base/runtime"
chmod 700 "$base/runtime"
pulseaudio -n --use-pid-file=false --daemonize=no --exit-idle-time=-1 \
  --load="module-native-protocol-unix socket=$base/pulse" >"$base/pulse.log" 2>&1 &
pulse=$!
trap 'kill "$pulse" || :;wait "$pulse" || :;rm -r "$base"' EXIT
for i in $(seq 1 60); do
  if pactl info >/dev/null 2>&1; then break; fi
  sleep .1
done
pactl load-module module-null-sink sink_name=Room sink_properties=device.description=Audience rate=48000 channels=2 >/dev/null
in_ear=$(pactl load-module module-null-sink sink_name=Headphones sink_properties=device.description=InEar rate=48000 channels=2)
pactl load-module module-null-sink sink_name=Demo rate=48000 channels=2 >/dev/null
pactl load-module module-sine sink=Demo frequency=440 >/dev/null
pactl load-module module-remap-source master=Demo.monitor source_name=TestKeys source_properties=device.description=TestKeys >/dev/null
pactl set-default-source TestKeys
pactl set-default-sink Room
shots=${STVORHY_SHOTS:-"$base/shots"}
mkdir -p "$shots"
export STVORHY_SHOTS="$(realpath "$shots")"
export STVORHY_URL=http://127.0.0.1:1421
# Bind only the test distribution, with a private loopback and the same
# PulseAudio server visible to the portable web launcher and Chrome.
bwrap --die-with-parent --unshare-pid --unshare-net --ro-bind / / --proc /proc --dev /dev \
  --ro-bind "$(realpath "${STVORHY_TEST_DIST:-dist}")" "$PWD/dist" \
  --tmpfs /tmp --tmpfs /run --bind "$base" "$base" --bind "$STVORHY_SHOTS" "$STVORHY_SHOTS" \
  --setenv XDG_RUNTIME_DIR "$base/runtime" --unsetenv WAYLAND_DISPLAY \
  --unsetenv DBUS_SESSION_BUS_ADDRESS --unsetenv PIPEWIRE_REMOTE \
  -- dbus-run-session -- bash -eu -c '
    node tools/server.mjs &
    server=$!
    trap "kill $server || :; wait $server || :" EXIT
    for i in $(seq 1 80); do
      if curl -sf "$STVORHY_URL/" >/dev/null; then break; fi
      sleep .1
    done
    .venv-test/bin/python -u tests/linux_outputs.py "$1"
  ' outputs "$in_ear"
