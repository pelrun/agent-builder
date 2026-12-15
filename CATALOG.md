# Catalog contents & state

Companion to [`README.md`](README.md): documents the *current* content of
`catalog.json`, and the pi-master seed. Editing rules and invariants live in [`AGENTS.md`](AGENTS.md).

## Features

Emitted in catalog order (this is also the build order, with the merged
apt-packages entry last):

| Feature | Kind | Notes |
|---|---|---|
| `common-utils` | ghcr.io | locked on — non-root user + sudo + CLI utils |
| `node` | ghcr.io | v26 default, no pnpm; global npm installs work without sudo |
| `python` | ghcr.io | `os-provided` (matches apt python3), no tooling |
| `rust` | ghcr.io | Rust via rustup — cargo/rustc/rust-std on the `minimal` profile plus rustfmt + clippy; rust-analyzer/rust-src deliberately omitted (editor-oriented; addable via the `components` option); `version`/`profile` prompted, extra cross-targets via `targets` |
| `pi` | local, **locked** | pi coding agent, npm global (`--ignore-scripts`); hard `requires: node` |
| `renode` | local | portable simulator; version option |
| `jadx` | local | dex decompiler; `requires_packages: openjdk-25-jdk` |
| `ghidra` | local | see below; installs the MCPSERVER-selected agent skill (currently `ghidrassist`) |
| `usbip` | local | usbip client + `usbip-list`/`usbip-attach`/`usbip-detach` helpers; manually attach devices shared by the host or any remote machine; creates the node in-container via mknod (no /dev/bus mount); installs the `usbip` agent skill; `requires_addons: usb-cgroup` |
| `glasgow` | local | Glasgow Interface Explorer software via pipx from git `main` at build time (no PyPI releases or upstream tags); apt `libusb-1.0-0` runtime (the PyPI libusb1 wheel bundles nothing); toolchain option: `native` (apt yosys + nextpnr-ice40 + fpga-icestorm/chipdb — the toolchain probe requires icepack/icetime, default) / `yowasp` (WASM via pip) / `none`; numpy/http extras opt-in; installs the `glasgow` agent skill; hard `requires: usbip` (device attach path); the uaccess udev rule is host-side only and deliberately not installed |
| `shared-bin` | local | puts the host agent-builder `shared-bin/` dir (tsk, wt, …) on PATH at `/opt/shared-bin` — PATH baked via feature `containerEnv` (docker expands `${PATH}` at build, unlike config-level env); content arrives via the hidden `shared-bin-mount` bind (`requires_addons`); host dir must exist before container creation (docker silently auto-creates missing bind sources) |
| `esp-idf` | local | ESP-IDF at `/opt/esp-idf`, toolchains + Python venv under `/opt/espressif` (`IDF_TOOLS_PATH`/`IDF_PATH` baked as image env) — nothing in `$HOME`; version pins the git tag (default 5.4.4) or `latest`; `target` = install.sh target (`esp32` family, default / `all`); system deps self-installed by the feature; build env via `. /opt/esp-idf/export.sh` |

Policies:

- **`java` feature deliberately absent.** The ghcr.io java feature is far
  slower to build than installing `openjdk-25-jdk` as a package — use the
  `jdk` apt group instead.
- **`pi` is locked** (always installed, hidden from pickers and prompts,
  version `latest`) with node as a hard feature dependency.
- **`ghidra`** installs Ghidra plus the ghidrassist MCP server
  (`mcpServer` option; the catalog offers `ghidrassist` only):

  | Option | Stack | Transport | Notes |
  |---|---|---|---|
  | `ghidrassist` (default) | symgraph/GhidrAssistMCP — native MCP server extension, no bridge | HTTP :8080 (`/mcp` streamable + `/sse`) | release assets are built **per Ghidra minor version**; the installer picks the matching one (exact API-version match) |

  Path: extension unpacked into `Ghidra/Extensions/` (headless
  auto-enables), one-time PyGhidra enrollment for the target user, and a few
  unauthenticated GitHub API calls per build. Headless: start
  via the `GAMCPStartServerScript.java` pre-script (`analyzeHeadless ...
  -preScript GAMCPStartServerScript.java "host=127.0.0.1" "port=8080"`).

## apt groups

| Group | Packages | Notes |
|---|---|---|
| `core` (locked) | build-essential, binutils, file, kitty-terminfo, xxd, vim, ripgrep, jq, curl, unzip, less | common toolset in every container |
| `arm-embedded` | gcc-arm-none-eabi, libnewlib-arm-none-eabi, libstdc++-arm-none-eabi-newlib, binutils-arm-none-eabi, gdb-multiarch, python3-pyocd | Cortex-M toolchain + debug; the newlib/stdlib runtime packages are explicit — `gcc-arm-none-eabi` does not pull them |
| `arm-cross-binutils` | binutils-aarch64-linux-gnu, binutils-arm-linux-gnueabihf | cross-object inspection only |
| `android-re` | aapt, apktool, dexdump, libsmali-java, zstd, ltrace, adb, e2fsprogs, openjdk-25-jdk, python3-capstone, libcapstone-dev | Android RE; includes the JDK |
| `logic-analyzer` | sigrok-cli, sigrok-firmware-fx2lafw | sigrok CLI |
| `cpc-build` | bison, flex, clang, libboost-dev, zlib1g-dev, libfreeimage-dev | SDCC/CPCtelera build deps |
| `jdk` | openjdk-25-jdk | standalone JDK |

Selected groups currently merge into one deduplicated `apt-packages` entry.

## Addons

Default ✓ = pre-checked in the wizard.

| Addon | Default | Notes |
|---|---|---|
| `host-gateway` | ✓ | `host.docker.internal` resolves to the host |
| `usb-cgroup` | | hidden from the wizard; rw bind of the host vhci sysfs dir + device-cgroup rule for USB nodes (major 189) — no /dev/bus mounts; auto-selected by the `usbip` feature; needs `vhci_hcd` loaded on the host **before container creation** |
| `host-ipc` | | share the host IPC namespace |
| `host-network` | | share the host network namespace (`--network=host`) — LAN-local devices (cameras, debug probes) reachable without published ports |
| `gui-bridge` | | X11/Wayland GUI apps from the host display |
| `pi-config` | ✓ | bind-mount the repo's `.devcontainer/pi` as `~/.pi` (materialized from `pi-master`) |
| `pi-update-extensions` | | `pi update --extensions -na` post-create — npm-refreshes `~/.pi/agent/npm` packages once per container create; updates stay container-local (`--sync-pi` never pushes back to pi-master); listed explicitly in every preset (not transitive) so it can be dropped per container; needs registry access at create time |
| `shared-bin-mount` | | hidden from the wizard; bind-mounts host `${localEnv:HOME}/Projects/agent-builder/shared-bin` to `/opt/shared-bin` (rw, `consistency=cached`); auto-selected by the `shared-bin` feature; host dir must exist before container creation |
| `ssh-mount` | | bind-mount host `~/.ssh` — for HTTPS git auth prefer `git-credential-libsecret` |
| `uv` | | install `uv` (post-create) |
| `remote-user` | | run as `vscode` user, match host UID |
| `polywork-mounts` | | machine-specific: mount the other repos into `/workspaces` (host layout `~/github/*`, `~/Projects/*`) |
| `git-credential-libsecret` | ✓ | host libsecret credential helper over D-Bus: mounts the host session bus, builds the helper post-create from git's `contrib` (Debian does not ship the binary), registers it globally with `credential.useHttpPath` (per-repo credential scoping); pairs with the host `.gitconfig` that devcontainers copy in |

## Presets

| Preset | Adds beyond the common base* |
|---|---|
| `agent-builder` | usbip; `polywork-mounts` (cross-repo mounts, machine-specific) |
| `blackmagic` | arm-embedded group |
| `blepoolsensor` | renode 1.17.0, ghidra feature, usbip, jdk/arm-embedded/logic-analyzer groups, host-ipc, gui-bridge, ssh-mount, uv |
| `cisco-camera-control` | ghidra feature (default `ghidrassist` MCP), host-network, glasgow feature (native toolchain; pulls usbip), firmware/image-inspection packages (cpio, mtools, qemu-user-static, squashfs-tools, u-boot-tools) |
| `cpc-workspace` | cpc-build group, usbip |
| `headunit` | ghidra + jadx 1.5.6, arm-embedded/arm-cross-binutils/android-re groups |
| `nas-cleanup` | ssh-mount |
| `silent-radio` | renode 1.17.0, ghidra (ghidrassist), usbip, arm-embedded/arm-cross-binutils/logic-analyzer groups, uv; extra mount |
| `witrn` | renode 1.17.0, ghidra 12.2, usbip, arm-embedded group |
| `aur` | — (common base only) |
| `picoz80` | usbip, esp-idf 5.4.4 (ESP32 firmware builds) |

\* common base in every preset: `base:trixie`, common-utils, node 26, python os-provided,
**pi feature**, `shared-bin` (host shared-bin dir on PATH), core apt group, host-gateway,
pi-config, pi-update-extensions, git-credential-libsecret.

The `usb-cgroup` and `shared-bin-mount` addons are never listed in presets —
they auto-attach via `requires_addons` at generation time. Presets carry
explicit selections only; dependency closure is the resolver's job. Unlike
those two, `pi-update-extensions` is deliberately explicit in every
preset rather than auto-selected, so a single container can opt out by
removing it from its preset.

## pi-master MCP inventory (`agent/mcp.json`)

Every MCP server used across the managed repos is collated here; only the
universally-used ones are enabled.

| Server | Source repos | State |
|---|---|---|
| `zai-search`, `zai-reader`, `zai-zread`, `zai-vision` | all | **enabled** |
| `docling` (PDF→markdown, uvx) | agent-builder, blackmagic, headunit | disabled |
| `ghidrassist` (native, :8080/mcp, `MCPSERVER=ghidrassist`) | all ghidra containers (default) | disabled |
| `gdb` (gdb-mcp v0.4.0) | blepoolsensor | disabled |
| `logic-analyzer` (project-bound cwd → blepoolsensor) | blepoolsensor | disabled |

Enable per project without touching master via a `.pi/mcp.json` override,
e.g. `{"mcpServers": {"docling": {"enabled": true}}}`.
