# Roam (npm @earendil-works/pi-roam) as a container any host can run: Railway, Docker, a VPS.
# Adapted from dielect/pi-roam-railway (MIT, see NOTICE).
FROM caddy:2 AS caddy

# Roam needs glibc and Node 26.15.1 or newer.
FROM node:26-trixie-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      bash ca-certificates curl git gosu jq less openssh-client procps ripgrep tini unzip xz-utils \
 && rm -rf /var/lib/apt/lists/* \
 && groupmod -n pi node \
 && usermod -l pi -d /data node

COPY --from=caddy /usr/bin/caddy /usr/local/bin/caddy

# The release in the image; ROAM_VERSION at run time picks another, kept on the volume.
ARG ROAM_RELEASE=1.11.0
RUN npm install --prefix /opt/roam --ignore-scripts --no-audit --no-fund --cache /tmp/npm "@earendil-works/pi-roam@$ROAM_RELEASE" \
 && rm -rf /tmp/npm \
 && echo "$ROAM_RELEASE" > /opt/roam/version \
 && gosu pi env HOME=/tmp /opt/roam/node_modules/.bin/pi-roam --version

# Installed by device policy: both must belong to root and be writable by nobody else.
COPY plugin/ /opt/roam-plugins/public-host/
COPY pi.json /etc/pi/pi.json
COPY Caddyfile /etc/caddy/Caddyfile
COPY entrypoint.sh /usr/local/bin/entrypoint
COPY roam-link.sh /usr/local/bin/roam-link
COPY pi-roam.sh /usr/local/bin/pi-roam
RUN chmod -R u=rwX,go=rX /opt/roam-plugins /etc/pi /etc/caddy \
 && chmod 0755 /usr/local/bin/entrypoint /usr/local/bin/roam-link /usr/local/bin/pi-roam

WORKDIR /data
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/entrypoint"]
