#!/bin/bash
# Start services of .github/compose.yml on a GitHub-hosted runner, and wait until they are ready.
# Usage: bash .github/start-services.sh mysql redis

set -eo pipefail

# Keep the images and containers in memory. Creating containers on the runner's disk takes 10 seconds,
# because it waits until the images that were just pulled are written.
# This restarts Docker with empty storage, so don't set it in a job that uses Docker for something else.
if [ "$DOCKER_IN_MEMORY" = true ]; then
  sudo systemctl stop docker.socket docker containerd
  for dir in /var/lib/docker /var/lib/containerd; do
    sudo mkdir -p "$dir"
    sudo mount -t tmpfs tmpfs "$dir"
  done
  sudo systemctl start docker
fi

# The registries fail now and then. If the last attempt fails too, the next command reports the error.
for delay in 2 5 10; do
  docker compose -f .github/compose.yml pull "$@" && break
  sleep $delay
done

docker compose -f .github/compose.yml up --detach --wait "$@"
