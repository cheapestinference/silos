#!/bin/bash
# Runs the Pi Roam release the entrypoint chose: one kept on the volume, or the one in this image.
version="$(cat /run/roam-version 2>/dev/null || cat /opt/roam/version)"
kept="/data/.roam-versions/$version/node_modules/.bin/pi-roam"
if [ "$version" != "$(cat /opt/roam/version)" ] && [ -x "$kept" ]; then exec "$kept" "$@"; fi
exec /opt/roam/node_modules/.bin/pi-roam "$@"
