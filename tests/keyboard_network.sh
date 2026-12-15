#!/bin/bash
# Launch both browsers and both HTTP servers in a disposable user/network
# namespace. No forwarding, no physical interface, no changes to the host.
set -euo pipefail
test -r dist/sw.js
export PATH="$PATH:/usr/sbin"
for cmd in ip tc unshare nsenter node; do command -v "$cmd" >/dev/null; done
export STVORHY_OUTER_NET=$(readlink /proc/self/ns/net)
unshare --user --map-root-user --net --mount-proc --pid --fork --kill-child bash -euo pipefail <<'INNER'
test "$(readlink /proc/self/ns/net)" != "$STVORHY_OUTER_NET"
test "$$" = 1
test "$(ip -o link |wc -l)" -eq 1
tmp=$(mktemp -d)
export HOME=$tmp
trap 'rm -rf -- "$tmp"' EXIT
# Only this virtual cable connects the two stacks. The remote browser
# inherits the Playwright control pipe, never a TCP debugging endpoint.
unshare --net sleep 300 &
peer=$!
export STVORHY_PEER_PID=$peer
for unused in {1..100};do
 if test "$(readlink /proc/$peer/ns/net)" != "$(readlink /proc/self/ns/net)"; then break;fi
 sleep .02
done
test "$(readlink /proc/$peer/ns/net)" != "$(readlink /proc/self/ns/net)"
in_class() { nsenter --net="/proc/$peer/ns/net" -- "$@"; }
ip link add lesson-a type veth peer name lesson-b
ip link set lesson-b netns "$peer"
ip link set lo up
in_class ip link set lo up
ip addr add 192.0.2.1/32 dev lesson-a
in_class ip addr add 198.51.100.2/32 dev lesson-b
ip link set lesson-a up
in_class ip link set lesson-b up
ip route add default dev lesson-a
in_class ip route add default dev lesson-b
tc qdisc add dev lesson-a root netem delay 45ms 4ms
in_class tc qdisc add dev lesson-b root netem delay 45ms 4ms
export STVORHY_REMOTE_BROWSER=$tmp/inside
cat > "$STVORHY_REMOTE_BROWSER" <<'BROWSER'
#!/bin/sh
exec nsenter --net="/proc/$STVORHY_PEER_PID/ns/net" -- "$STVORHY_CHROME" "$@"
BROWSER
chmod 700 "$STVORHY_REMOTE_BROWSER"
node tools/server.mjs &
localserver=$!
in_class node tools/server.mjs &
remoteserver=$!
sleep 1
kill -0 "$localserver" "$remoteserver"
.venv-test/bin/python -u tests/keyboard_network.py
tc -s qdisc show dev lesson-a
in_class tc -s qdisc show dev lesson-b
kill "$remoteserver" "$localserver" "$peer" || :
INNER
