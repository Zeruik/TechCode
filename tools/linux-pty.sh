#!/usr/bin/env bash
set -euo pipefail
# Compile against glibc 2.28 using the node-pty sources from the lockfile.
image=node@sha256:c94b82f9827cab6e421b350965a9ef11b25b13ffbd1030536203d541f55dcbe2
work=$(mktemp -d)
addon=$(node -p "require('path').dirname(require.resolve('node-addon-api/package.json',{paths:[require.resolve('node-pty/package.json')]}))")
docker run --rm --network=none --user "$(id -u):$(id -g)" --read-only --tmpfs /tmp --cap-drop ALL \
  -v "$PWD/node_modules/node-pty:/source:ro" -v "$addon:/include:ro" -v "$work:/out" "$image" sh -ec '
  g++ -std=c++17 -O2 -D_FORTIFY_SOURCE=2 -fPIC -shared -pthread -DNAPI_VERSION=8 -DNODE_GYP_MODULE_NAME=pty -I/usr/local/include/node -I/include /source/src/unix/pty.cc -lutil -o /out/pty.node
  node -e "require(\"/out/pty.node\")"
  readelf -W -V /out/pty.node
  '
install -m 755 "$work/pty.node" node_modules/node-pty/build/Release/pty.node
