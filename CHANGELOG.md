# Changelog

Historical record of notable changes. The primary docs (README.md,
CATALOG.md, AGENTS.md) describe current state only.

## 2026-12-04

- `esp-idf` added to the picoZ80 preset (catalog defaults only — version
  5.4.4 matches the project's `dependencies.lock`, target `esp32`): the
  container bakes the SDK at build, replacing the doc's manual setup
  (ESP32_DEVCONTAINER_SETUP.md steps 1+2; step 3a's `/project` symlink is
  not feature-carried — the owning agent handles project-specific wiring).
  picoZ80's repo isn't checked out here, so no `--verify` was possible.
- `esp-idf` feature (from the picoZ80 agent's ESP32_DEVCONTAINER_SETUP.md,
  generalized): ESP-IDF installed at build time to `/opt/esp-idf` with
  toolchains + venv under `/opt/espressif` (`IDF_PATH`/`IDF_TOOLS_PATH` as
  image env — the doc's `$HOME` locations deliberately not used). Options:
  `version` (git tag pin, default 5.4.4 = the tzpuPico
  `dependencies.lock` pin), `target` (install.sh arg, `esp32` family
  default, covers esp32s3). System deps
  (ninja-build, flex, bison, ccache, libffi/libssl/libncurses-dev +
  python3-venv, git, cmake) self-installed by the feature, glasgow-style:
  features build before the merged apt entry, and IDF's installer needs
  python3+venv at feature time. Opt-in; no preset selects it — wiring
  projects is the owning agent's job.
- `shared-bin` added to every preset (agent-builder included, where the
  workspace bind already exposes the dir — the feature adds the canonical
  PATH there too): each preset gains the feature explicitly; the hidden
  `shared-bin-mount` addon still auto-attaches via `requires_addons`.
  Existing repos pick up feature + mount at their next regeneration.
- `shared-bin` feature + hidden `shared-bin-mount` addon: puts the host
  agent-builder checkout's `shared-bin/` helper scripts (tsk, wt, …) on the
  container PATH at `/opt/shared-bin`. The mount lives in the addon (catalog
  mounts go through devcontainer.json, where `${localEnv:HOME}` substitution
  is proven); the PATH lives in the feature's `containerEnv` — feature-level
  env is baked as unescaped Dockerfile ENV, so docker expands `${PATH}` at
  build against the accumulated image env. Config-level `containerEnv` would
  NOT work: the CLI escapes `$` when baking it (verified against the
  devcontainers CLI source, `generateContainerEnvs(..., escapeDollar=true)`),
  so `${PATH}` from devcontainer.json survives literally. Opt-in; no preset
  selects it yet.
- `rust` feature added to the catalog (ghcr.io/devcontainers/features/rust:1,
  v1.6.1): rustup toolchain pinned to version `latest`, profile `minimal`,
  components `rustfmt,clippy` (rust-analyzer/rust-src omitted — editor
  oriented, addable via the option). Opt-in (`default: false`), prompted for
  version and profile in the wizard; no preset selects it yet.
- dcgen bug fix: `build_config` no longer mutates the caller's selection
  spec — the `requires`/`requires_addons` closure is resolved on a copy,
  and the pi materialization flag is returned explicitly instead of being
  written back into the spec. Previously the wizard's save-as-preset
  snapshot and `--preset X --show` captured the closure as explicit
  selections: a wizard-created preset selecting usbip was saved with
  `usb-cgroup` (hidden addon) listed explicitly, and `--show` leaked
  auto-added `usbip` into the printed entry. Explicit selections only,
  per policy. Generated output is byte-identical for all eleven presets
  (diffed before/after); picoz80's catalog entry cleaned of the leaked
  `usb-cgroup`.
- `arm-embedded` apt group gains `libnewlib-arm-none-eabi` +
  `libstdc++-arm-none-eabi-newlib`: Debian's `gcc-arm-none-eabi` does not
  depend on its C-library/C++-stdlib runtime, so bare-metal builds failed
  with missing headers/libs. Affects blackmagic, blepoolsensor, headunit,
  silent-radio, witrn, picoz80 at their next regeneration.
- Pi Herdr integration seed resolves session JSONL paths to host paths for this
  fleet's `.devcontainer/pi` bind mounts: it asks Herdr for the pane's host
  workspace, verifies that the workspace copy and `~/.pi` are the same mounted
  directory inside the container, and reports the host-absolute path when the
  transcript exists. Otherwise it retains the original container path. Reports
  include a custom resume command (`herdr-devcontainer-status exec pi --session
  <id>`) using Pi's session ID so Herdr can restore inside the devcontainer
  independently of the host transcript path. This changes the seed only; live
  configs require an operator-directed `--sync-pi` and Pi extension reload.
- `pi-update-extensions` addon: runs `pi update --extensions -na` as a
  postCreateCommand, so container creation npm-refreshes the extensions in
  `~/.pi/agent/npm` (post-create is the earliest hook that sees the mounted
  `~/.pi` — anything a feature writes there at build time is masked by the
  pi-config bind). `-na` keeps the non-interactive create from hanging on
  an approval prompt; updates land in the bind-mounted `~/.pi` and stay
  container-local (`--sync-pi` is master→target only). Listed explicitly in
  all presets rather than auto-selected via `requires_addons`, so a
  container that must not touch the registry at create can drop it from its
  preset. Existing repos pick it up at their next regeneration (operator's
  call, per policy).

## 2026-12-02

- glasgow 0.1.2: native toolchain now also installs `fpga-icestorm` +
  `fpga-icestorm-chipdb` — Glasgow's system-toolchain probe requires
  icepack (and icetime needs the chipdb), so with only yosys/nextpnr the
  probe failed with "examined: nix/builtin/system (missing icepack)".
  Verified live in the agent-builder container: after installing the
  packages, `glasgow build --rev C3 uart` produced a cached bitstream
  (~/.cache/GlasgowEmbedded). Found by the agent in the
  cisco-camera-control container.
- glasgow 0.1.1: apt `libusb-1.0-0` added — the PyPI libusb1 wheel loads
  the shared library via ctypes and bundles nothing (contrary to the
  initial assumption), so `glasgow list` died in `usb1._libusb1` without
  it. Verified live: with libusb installed the CLI enumerates; the node
  opened but device `open()` still fails in this running container because
  it predates the usb-cgroup device-cgroup rule — expected to resolve at
  the next rebuild (agent-builder preset already carries usbip +
  usb-cgroup).
- Agent policy, recorded in AGENTS.md after an unsolicited refresh of two
  dormant repo checkouts: `--refresh` / `--sync-features` / `--sync-pi`
  never run without explicit direction, for any repo including this one.
  Validation is read-only only (`--list`, `--dry-run`, `--verify`); drift
  found by `--verify` is reported, not fixed.
- Presets now carry explicit selections only: dependency-derived entries
  (`usb-cgroup` everywhere; `usbip` in cisco-camera-control, where glasgow
  pulls it) were stripped from catalog.json. Resolution already happens
  inside `build_config` on every path (wizard, preset, `--modify`,
  `--refresh`), so persisting resolvable entries froze stale catalog state
  into presets. The cleanup exposed two genuinely stale repo configs:
  blepoolsensor (pre-TZ, old `/dev/bus/usb` mount, `ghidramcp` pin) and
  cpc-workspace (pre-usbip, `--device=/dev/bus/usb`) — both regenerated
  from their presets, along with agent-builder and cisco-camera-control;
  all four verify clean. Policy recorded in AGENTS.md (presets section)
  and CATALOG.md (preset table footnote).
- New `glasgow` feature: Glasgow Interface Explorer software (pipx from git
  `main` at build time — upstream ships no PyPI releases or tags; package
  lives in the `software/` subdirectory), native gateware toolchain by
  default (apt yosys + nextpnr-ice40; `yowasp` WASM and `none` are options;
  Glasgow probes nix/builtin/system in that order so PATH tools win when
  the yowasp extra is absent), numpy/http extras opt-in, and a `glasgow`
  agent skill. Hard `requires: usbip` — the uaccess udev rule upstream
  ships is host-side only; in-container device access is the usbip
  feature's mknod+chmod 666 path. Validated live in the agent-builder
  container (install.sh end-to-end, `glasgow --version`, toolchain
  detection); host still needs `usbip bind` to export the device.
- pi-goal-x keybindings: the extension's `ctrl+shift+*` defaults are
  unreachable here (kitty binds them for tab/viewport control, and the
  host tmux layer doesn't encode Shift), so goal-x now ships rebound
  dashboard keys — `alt+t` expand, `alt+j`/`alt+k` scroll, `alt+a` auditor
  (free in Pi, ESC-prefixed through kitty/tmux). Seeded globally in
  `pi-master/agent/pi-goal-x-settings.json` and copied to each managed
  workspace's `.pi/pi-goal-x-settings.json`.

## 2026-11-30

- Feature-carried agent skills, implemented: features may bundle
  `skills/<name>/` (Agent Skills format); `install.sh` copies them to
  `/usr/local/share/agent-notes/skills/` at build time, and pi-master's
  `settings.json` gained `"skills": ["/usr/local/share/agent-notes/skills"]`
  so pi discovers them (progressive disclosure, `/skill:name`). Features
  must never write into `~/.pi` — the pi-config bind mount masks image
  content. ghidra 1.5.0 installs the MCPSERVER-selected skill (dir named
  after the server; currently `ghidrassist`); usbip 1.1.0 installs `usbip`.
- usbip skill de-scoped from pi-master (universal master only for
  universal content; usbip is an opt-in feature). `--sync-pi` never deletes
  target-only files, so existing containers keep their `~/.pi/agent/skills/
  usbip` copy — remove it manually if a name-collision warning appears
  after a rebuild installs the feature copy.
- ghidramcp removed entirely: the ghidra feature's wizard prompt and the
  `MCPSERVER` option accept `ghidrassist` only (option plumbing retained),
  the installer's bethington-fork branch (extension + uv bridge, :8089) is
  gone, the blepoolsensor preset uses the ghidrassist default, and the
  pi-master `ghidra` (bridge) MCP entry is gone. blepoolsensor's live
  config still pins `MCPSERVER=ghidramcp` — its container keeps building
  the bridge until regenerated from the preset (which now means
  ghidrassist).
- Fleet additions: `witrn` preset (renode, ghidra 12.2, usbip,
  arm-embedded); silent-radio gains usbip (usb-cgroup) and a personal
  extra mount.

## 2026-11-26

- Onboarded `cisco-camera-control` as a catalog preset: common base + ghidra
  (default `ghidrassist` MCP) and the new `host-network` addon
  (`--network=host`, for LAN-local camera access). Regenerating the repo
  adds the fleet-wide `TZ` containerEnv and `git-credential-libsecret`
  (fleet default, absent from its hand-maintained config); `--verify`
  passes.
- Presets can now carry `extra_packages` (merged into the apt entry after
  addon packages; round-tripped by `--show`/save-preset, shown by `--list`,
  and pre-seeded by `--modify` — previously the wizard silently dropped a
  base spec's extras). The "cannot be captured" save-preset warning is gone.
  Policy: per-agent packages/mounts go straight into the preset; promote to
  an apt group or addon only when multiple presets share the need.
- Folded agent drift back in: `polywork-mounts` gains the
  cisco-camera-control repo mount; the cisco preset carries its
  firmware-inspection extras (cpio, mtools, qemu-user-static,
  squashfs-tools, u-boot-tools). Both repos regenerate to `--verify` OK.
- Extra-mount inputs now rewrite home shorthands to `${localEnv:HOME}`
  (leading `~`, `$HOME`, `${HOME}` in the source; applied in the wizard and
  again at generation time for stored presets). Bare home roots (`~`,
  `$HOME`) and sources that keep a shell shorthand (`~user/...`) warn —
  docker cannot resolve shell expansion in bind sources; only
  `${localEnv:...}`/`${localWorkspaceFolder}` survive verbatim.

## 2026-11-25

- usbip investigation resolved: device attachment is managed on the host
  (devices are not permanently connected), so no container-side usbip
  component is needed — usbip-attached (vhci) devices land on the host bus
  like physical ones and surface through `usb-hotplug`'s existing
  /dev/bus/usb mount + cgroup rule. Verified empirically: the container
  shares the host kernel's sysfs (host USB devices visible) but not its
  devtmpfs, so device nodes never propagate into a container's private
  /dev without the bind-mount.

- Catalog cleanup: removed the deprecated ghidra addons (`ghidra-mount`,
  `ghidra-home-env`, `ghidra-mcp-bridge`) and `pi-env` (its env vars moved
  into `pi-config`). Presets migrated to the ghidra feature (blepoolsensor
  selects `MCPSERVER=ghidramcp`; headunit drops the mount; nas-cleanup
  intentionally drops Ghidra entirely).
- Documentation restructure: agent-facing fine print split into AGENTS.md;
  docs now carry current state only, history lives here.
- `--show`: print any selection (`--preset` / `--refresh` / wizard) as a
  paste-ready catalog.json preset entry; interactive generation ends with
  an offer to save the configuration as a preset (id prompt, overwrite
  confirmation; extras and custom images are warned as not capturable).
- `--verify` reports apt package differences as set differences (only the
  packages unique to each side) instead of dumping both package lists.
- `--modify [PRESET]`: re-run the wizard pre-seeded from a specified or
  detected preset — all-defaults modify regenerates a byte-identical config.
  Also fixes a wizard bug where prompt-less selected features (usbip) were
  dropped, and prompt answers equal to the shown default are no longer
  stored as redundant overrides.
- Wizard: `hidden` property for addons — never shown in the pickers, for
  addons that exist only to be auto-selected (`usb-cgroup`).
- Extra workspace mounts: presets gain an optional `extra_mounts` list
  (merged after addon mounts) and the wizard asks for them — a bare host
  path is shorthand for `source=<path>,target=/workspaces/<basename>,type=bind`.
  `--list` marks presets carrying them.
- Catalog-wide `containerEnv` support; sets `TZ: Australia/Melbourne` in
  every generated container (the container clock was previously UTC, so
  commits recorded UTC dates after local midnight).
- `usbip` feature + `usb-cgroup` addon: network-shared USB devices attach
  manually from the container (host or remote machines) with zero
  /dev/bus mounts — the helper mknods the node locally and the addon's
  device-cgroup rule allows opening it. Host side: usbipd + modprobe
  vhci_hcd.
- USB addons replaced: `usb-hotplug` / `usb-basic` (host /dev/bus mounts)
  removed from the catalog; blepoolsensor and cpc-workspace presets migrated
  to the `usbip` feature + `usb-cgroup` addon. The addon bind-mounts the
  host's vhci sysfs dir onto its canonical path (rw bind — the container's
  own sysfs is read-only, and vhci attach is a sysfs write; no SYS_ADMIN)
  and carries the USB device-cgroup rule. `vhci_hcd` must be loaded on the
  host before container creation. `usbip` skill added to pi-master.

## 2026-11-24

- `git-credential-libsecret` addon: host libsecret credential helper over
  D-Bus (helper built post-create from git's contrib, `credential.useHttpPath`
  for per-repo credential scoping); added to the agent-builder preset.
- Wizard: catalog `comment` split into a short one-liner plus optional
  `help`, shown on `h`; apt entry comment now lists only groups + addons.
- `--verify` works standalone: the wizard (or preset re-apply prompt) can
  supply the configuration to compare.
- `--refresh` re-applies the preset matching an existing devcontainer, with
  detection precedence: `// generated by dcgen from preset:` marker, then
  config `name`, then directory name.
- Features flattened: the feature-starter submodule is gone; local features
  live in `features/` (one dir per feature) in this repo.

## Migration history (from the original repo configs, now complete)

Expected-diff notes from `--verify` against the managed repos, resolved as
the presets were adopted:

- **All presets**: pi migration — `./features/pi` feature added, the old
  pi-agent post-create removed.
- **blackmagic**: devcontainer name fixed (`car-headunit` → `blackmagic`);
  arm-embedded group corrected (`binutils-arm-none-eabi`,
  `gdb-multiarch` added).
- **headunit**: apt dedupe (`dexdump`, `vim`, `xxd` were listed twice).
- **blepoolsensor**: invalid package `arm-none-eabi-gcc` (a binary name, not
  a Debian package) replaced by `gcc-arm-none-eabi` + `python3-pyocd`.
- Data quirk absorbed by the lenient parser: nas-cleanup's original
  devcontainer.json had a missing comma.
