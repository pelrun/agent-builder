#!/usr/bin/env bash

set -e

# The shared-bin-mount addon (auto-selected via requires_addons) bind-mounts
# the host's agent-builder shared-bin dir onto /opt/shared-bin at container
# creation. This script only guarantees the PATH target exists at build time,
# so the image env stays valid even before the mount is applied.
echo "Preparing /opt/shared-bin (content arrives via the shared-bin-mount bind)..."
mkdir -p /opt/shared-bin
