#!/bin/bash
# Start services of .github/compose.yml on a GitHub-hosted runner, and wait until they are ready.
# Usage: bash .github/start-services.sh mysql redis

set -eo pipefail

# Keep the images and containers in memory. Creating containers on the runner's disk takes 10 seconds,
# because it waits until the images that were just pulled are written.
sudo systemctl stop docker.socket docker containerd
for dir in /var/lib/docker /var/lib/containerd; do
  sudo mkdir -p "$dir"
  sudo mount -t tmpfs tmpfs "$dir"
done
sudo systemctl start docker

docker compose -f .github/compose.yml up --detach --wait "$@"
