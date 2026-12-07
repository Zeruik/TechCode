#!/usr/bin/env bash
set -euo pipefail
# These community-maintained target userspaces share the CI host kernel.
work=$(mktemp -d)
chmod 755 "$work"
cid=$(docker create node@sha256:c94b82f9827cab6e421b350965a9ef11b25b13ffbd1030536203d541f55dcbe2)
docker cp "$cid:/usr/local/bin/node" "$work/node"
docker rm "$cid" >/dev/null
check() {
  local id=$1 label=$2 image=$3 dir="$work/$1"
  local deb=(out/*-"$label"-desktop-x64.deb)
  test "${#deb[@]}" -eq 1
  test "$(dpkg-deb -f "${deb[0]}" Architecture)" = amd64
  test "$(dpkg-deb -f "${deb[0]}" X-TechCode-Desktop)" = "$id"
  dpkg-deb -x "${deb[0]}" "$dir"
  docker run --rm --read-only --network=none --cap-drop ALL --security-opt no-new-privileges --user 1000:1000 --tmpfs /tmp \
    -v "$dir:/package:ro" -v "$work/node:/node:ro" -v "$PWD/tests/linux-desktop-pty.cjs:/smoke.cjs:ro" \
    --entrypoint /bin/sh "$image" -ec 'cat /etc/os-release; getconf GNU_LIBC_VERSION; /node /smoke.cjs'
}
check uos UOS ghcr.io/distrotwin/uos@sha256:75f870b776bd5124c9dc59a361dd984e63ab07568b52438c5f9d105572ea8349
check kylin Kylin ghcr.io/distrotwin/kylin@sha256:0ea2312019a256dd31984b370b9ec262523883613e74b04ecb6acc23803c3589
