#!/usr/bin/env bash
# Glasgow Interface Explorer: pipx install from git + native gateware toolchain.
#
# Upstream publishes no PyPI releases (placeholder 0.0.0) and no git tags,
# so the software always comes from the git repository; 'main' is the
# release. The package lives in the software/ subdirectory. Bitstreams are
# built with yosys/nextpnr-ice40 from PATH (apt) unless the yowasp WASM
# toolchain is selected; Glasgow probes nix/builtin/system in that order,
# so with only the apt tools installed "system" wins automatically.
#
# Device access is the usbip feature's job (nodes appear chmod 666, so any
# container user can open the device); the uaccess udev rule upstream ships
# only applies on a host running udev, not inside a container.
#
# libusb comes from apt (libusb-1.0-0): the PyPI libusb1 wheel loads the
# shared library via ctypes and bundles nothing.

set -e

TOOLCHAIN=${TOOLCHAIN:-"native"}
REV=${REV:-"main"}
NUMPY=${NUMPY:-"false"}
HTTP=${HTTP:-"false"}

export DEBIAN_FRONTEND=noninteractive
export PIPX_HOME=/opt/pipx
export PIPX_BIN_DIR=/usr/local/bin

echo "Installing pipx..."
apt-get update
apt-get install -y --no-install-recommends git pipx libusb-1.0-0

if [ "$TOOLCHAIN" = "native" ]; then
	echo "Installing native gateware toolchain (yosys, nextpnr-ice40, icestorm)..."
	# icepack/icetime (fpga-icestorm) are required by Glasgow's system
	# toolchain alongside yosys/nextpnr; icetime needs the chipdb files.
	apt-get install -y --no-install-recommends yosys nextpnr-ice40 \
		fpga-icestorm fpga-icestorm-chipdb
fi

EXTRAS=()
if [ "$TOOLCHAIN" = "yowasp" ]; then EXTRAS+=("builtin-toolchain"); fi
if [ "$NUMPY" = "true" ]; then EXTRAS+=("numpy"); fi
if [ "$HTTP" = "true" ]; then EXTRAS+=("http"); fi

SPEC="glasgow"
if [ "${#EXTRAS[@]}" -gt 0 ]; then SPEC="${SPEC}[${EXTRAS[*]}]"; fi
REV_SPEC=""
if [ -n "$REV" ] && [ "$REV" != "main" ]; then REV_SPEC="@${REV}"; fi

echo "Installing Glasgow software via pipx (${SPEC}${REV_SPEC:+ $REV_SPEC})..."
pipx install "${SPEC} @ git+https://github.com/GlasgowEmbedded/glasgow.git${REV_SPEC}#subdirectory=software"

# Agent skill (pi discovers it via the skills setting pointing at
# /usr/local/share/agent-notes/skills; outside ~/.pi, which pi-config's bind
# mount masks at runtime).
echo "Installing glasgow agent skill..."
mkdir -p /usr/local/share/agent-notes/skills
cp -r "$(dirname "$0")/skills/glasgow" /usr/local/share/agent-notes/skills/

echo "Glasgow software installed: $(glasgow --version)"
if [ "$TOOLCHAIN" != "none" ]; then
	command -v yosys >/dev/null && echo "yosys: $(yosys -V)"
	command -v nextpnr-ice40 >/dev/null && echo "nextpnr-ice40: $(nextpnr-ice40 --version 2>&1 | head -1)"
fi
echo "Attach the device with 'usbip-attach -b <busid>' (requires the usbip feature), then check 'glasgow list'."
