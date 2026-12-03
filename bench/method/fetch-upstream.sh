#!/bin/sh
# Fetches superpowers at the pinned tag into bench/method/.upstream (ignored
# by git) and checks the tag object and the commit. Arms B, B-inline and D
# load it from there; run.ts refuses any other commit.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
dest="$here/.upstream/superpowers-v7.0.2"
tag=v7.0.2
tag_object=c62ffea8267a70de07583e153544d355b6748a56
commit=22f0b463e7a5e579904dd6211a520321035526f7
if [ ! -d "$dest/.git" ]; then
  mkdir -p "$here/.upstream"
  git clone -q --depth 1 --branch "$tag" https://github.com/obra/superpowers.git "$dest"
fi
got=$(git -C "$dest" rev-parse HEAD)
[ "$got" = "$commit" ] || { echo "superpowers is at $got, expected $commit" >&2; exit 1; }
remote=$(git ls-remote --tags https://github.com/obra/superpowers.git "refs/tags/$tag" | cut -f1)
[ "$remote" = "$tag_object" ] || { echo "tag $tag is $remote upstream, expected $tag_object" >&2; exit 1; }
echo "superpowers $tag ($tag_object → $commit) at $dest"
