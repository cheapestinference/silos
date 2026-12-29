#!/bin/bash
set -euo pipefail

# Root never reads a config file pi can write (.curlrc, .bashrc): gosu gives pi its own HOME, /data.
export HOME=/root
export ROAM_HOST="${ROAM_PUBLIC_HOST:-${RAILWAY_PUBLIC_DOMAIN:-localhost}}"

# The volume is mounted as root's.
mkdir -p /data
[ "$(stat -c %u /data)" = 1000 ] || chown pi:pi /data
chmod 0700 /data
cd /data

stop() {
  trap - TERM INT
  gosu pi pi-roam stop || true
  [ -z "${caddy:-}" ] || kill "$caddy" 2>/dev/null || true
  exit 0
}
trap stop TERM INT

bundled="$(cat /opt/roam/version)"
versions=/data/.roam-versions
wanted="${ROAM_VERSION:-$bundled}"

# Installs release $1 on the volume, unless it is there or in this image.
install_release() {
  [ "$1" != "$bundled" ] || return 0
  [ ! -x "$versions/$1/node_modules/.bin/pi-roam" ] || return 0
  echo "Installing Roam $1..."
  gosu pi rm -rf "$versions/.new"
  gosu pi mkdir -p "$versions/.new"
  gosu pi timeout 600 npm install --prefix "$versions/.new" --cache /tmp/npm-cache \
    --ignore-scripts --no-audit --no-fund --loglevel=error "@earendil-works/pi-roam@$1" || return 1
  gosu pi rm -rf "${versions:?}/$1"
  gosu pi mv "$versions/.new" "$versions/$1"
}

if [ "$wanted" = latest ]; then
  version="$(gosu pi timeout 60 npm view @earendil-works/pi-roam@latest version --cache /tmp/npm-cache 2>/dev/null || true)"
  if ! [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || ! install_release "$version"; then
    version="$(cat "$versions/last" 2>/dev/null || echo "$bundled")"
    [ -x "$versions/$version/node_modules/.bin/pi-roam" ] || version="$bundled"
    echo "Could not get the latest Roam, staying on $version."
  fi
elif [[ "$wanted" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  version="$wanted"
  install_release "$version" || { echo "Could not install Roam $version. Check that this release exists: https://www.npmjs.com/package/@earendil-works/pi-roam?activeTab=versions"; exit 1; }
else
  echo "ROAM_VERSION must be a release number such as $bundled, or \"latest\". It is \"$wanted\"."
  exit 1
fi
echo "$version" > /run/roam-version
gosu pi mkdir -p "$versions"
echo "$version" | gosu pi bash -c 'rm -f "$1"; cat > "$1"' _ "$versions/last"
# Keep only the release in use.
gosu pi find "$versions" -mindepth 1 -maxdepth 1 -type d ! -name "$version" -exec rm -rf {} +

# A model provider made by the device policy when its key is given: cheapestinference by default,
# any OpenAI-compatible endpoint with ROAM_PROVIDER_URL. The key stays in a file only the server user reads.
if [ -n "${ROAM_PROVIDER_KEY:-}" ]; then
  provider_name="${ROAM_PROVIDER_NAME:-cheapestinference}"
  provider_url="${ROAM_PROVIDER_URL:-https://api.cheapestinference.com/v1}"
  # Outside the volume, in a root-owned folder: nothing pi controls is written as root.
  install -d -m 0750 -o root -g pi /run/roam-provider
  (umask 027; printf '%s' "$ROAM_PROVIDER_KEY" > /run/roam-provider/key)
  chgrp pi /run/roam-provider/key && chmod 0440 /run/roam-provider/key
  # Roam applies a compatible endpoint only with its models listed: read them from the endpoint itself.
  models="$(curl -q -fsS -m 20 -H "Authorization: Bearer $ROAM_PROVIDER_KEY" "$provider_url/models" 2>/dev/null \
    | jq -c '[.data[]? | {id: .id}]' 2>/dev/null || true)"
  if [ -n "$models" ] && [ "$models" != "[]" ]; then
    jq -n --arg name "$provider_name" --arg url "$provider_url" --argjson models "$models" \
      '{providers: {($name): {baseUrl: $url, api: "openai-completions", apiKey: "!cat /run/roam-provider/key", models: $models}}}' > /etc/pi/models.json
    chmod 0644 /etc/pi/models.json
    echo "Model provider $provider_name: $(jq length <<<"$models") models."
  else
    rm -f /etc/pi/models.json
    echo "Model provider $provider_name: its model list did not load (check the key); Roam starts without it."
  fi
else
  rm -f /etc/pi/models.json
fi
unset ROAM_PROVIDER_KEY

echo "Starting Roam $version..."
gosu pi pi-roam start 2>&1 >/dev/null
gosu pi caddy run --config /etc/caddy/Caddyfile --adapter caddyfile &
caddy=$!
until curl -q -fsS -m 5 -o /dev/null "http://127.0.0.1:${PORT:-8080}/healthz" 2>/dev/null; do
  kill -0 "$caddy" 2>/dev/null || { echo "Caddy did not start"; exit 1; }
  sleep 1
done

echo "Roam is ready."
# The one-time owner link signs in whoever holds it: it goes to the logs only when asked
# (ROAM_PRINT_LINK=1, set by whoever reads them, e.g. Silos); otherwise run roam-link in a shell here.
link=""
[ "${ROAM_PRINT_LINK:-0}" != 1 ] || link="$(roam-link || true)"
if [ "${ROAM_PRINT_LINK:-0}" != 1 ]; then
  echo "Run 'roam-link' in a shell on this service for a one-time sign-in link."
elif [ -n "$link" ]; then
  echo "OPEN THIS LINK TO SIGN IN (one use, valid 10 minutes, keep it private):"
  echo "$link"
  echo "Expired? Restart the service for a new link."
else
  echo "No sign-in link: check that the service has a public domain, then redeploy."
fi

# Roam's supervisor restarts it after a crash; give up, and let Railway restart us, only if it stays down.
failed=0
while kill -0 "$caddy" 2>/dev/null; do
  sleep 15 & wait $! || true
  if curl -q -fsS -m 10 -o /dev/null "http://127.0.0.1:${PORT:-8080}/healthz"; then failed=0; else failed=$((failed + 1)); fi
  [ "$failed" -lt 8 ] || { echo "Roam has not answered for 2 minutes"; gosu pi pi-roam stop || true; exit 1; }
done
exit 1
