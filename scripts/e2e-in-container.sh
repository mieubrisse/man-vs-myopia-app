#!/usr/bin/env bash
# Runs `make e2e` in a container, for a machine without Node, Java or make, such as Kevin's factory
# box. Needs Podman or Docker. Arguments go to `make`. Downloads are kept in the volume
# `mvm-e2e-cache`, so the first run is the slow one.
set -euo pipefail

IMAGE="localhost/mvm-e2e"
CACHE_VOLUME="mvm-e2e-cache"

cd "$(dirname "${BASH_SOURCE[0]}")/.."

container_cli="$(command -v podman || command -v docker)" || {
  echo "Neither podman nor docker is on the PATH" >&2
  exit 1
}

# package.json pins Playwright exactly, so this is also the version npm installs.
playwright_version="$(sed -n 's/.*"@playwright\/test": "\([0-9.]*\)".*/\1/p' app/package.json)"
if [[ -z "${playwright_version}" ]]; then
  echo "app/package.json does not pin @playwright/test to an exact version" >&2
  exit 1
fi

"${container_cli}" build --quiet --tag "${IMAGE}" \
  --build-arg "PLAYWRIGHT_VERSION=${playwright_version}" app/e2e

exec "${container_cli}" run --rm --init --shm-size=1g \
  --volume "${PWD}:/work" --volume "${CACHE_VOLUME}:/root" --workdir /work \
  "${IMAGE}" make e2e "$@"
