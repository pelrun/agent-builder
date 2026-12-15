#!/usr/bin/env bash

set -e

IDF_VERSION=${VERSION:-"5.4.4"}
IDF_TARGET=${TARGET:-"esp32"}
IDF_DIR=/opt/esp-idf
TOOLS_DIR=/opt/espressif

export DEBIAN_FRONTEND=noninteractive

# Features build before the merged apt-packages entry, so self-install the
# system deps the SDK needs at install time (python3+venv for the IDF venv,
# git for the clone) and at firmware build time (ninja, flex, bison, ccache,
# the dev headers). Dedup with the merged apt entry is harmless; git/cmake are
# already in the devcontainers base image.
echo "Installing ESP-IDF system dependencies..."
apt-get update
apt-get install -y --no-install-recommends \
	git cmake python3 python3-venv \
	ninja-build flex bison ccache \
	libffi-dev libssl-dev libncurses-dev

echo "Cloning ESP-IDF to ${IDF_DIR} (tools: ${TOOLS_DIR})..."
CLONE_ARGS=(--depth 1 --recursive --shallow-submodules)
if [ "${IDF_VERSION}" != "latest" ]; then
	CLONE_ARGS+=(-b "v${IDF_VERSION}")
fi
mkdir -p "$(dirname "${IDF_DIR}")"
git clone "${CLONE_ARGS[@]}" https://github.com/espressif/esp-idf.git "${IDF_DIR}"

echo "Installing toolchains (target: ${IDF_TARGET})..."
cd "${IDF_DIR}"
IDF_TOOLS_PATH="${TOOLS_DIR}" ./install.sh "${IDF_TARGET}"

echo "ESP-IDF ${IDF_VERSION} installed."
echo "Before idf.py, source the env in the current shell:"
echo "  . /opt/esp-idf/export.sh   (do NOT pipe through tail/head)"
