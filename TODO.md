# TODO

## Split apt into per-group/per-addon features for layer caching

Replace the single merged `apt-packages:1` entry with generated local
features, one per apt group / addon `apt_packages` set / extras, so a package
edit only rebuilds its own Docker layer instead of the whole apt set.

- **Mechanism**: `features` object keys are unique — the rocker
  `apt-packages:1` ref cannot repeat. dcgen instead generates
  `.devcontainer/features/apt-<group>/` (and `apt-<addon>`, `apt-extra`)
  two-file features (`devcontainer-feature.json` + `install.sh`), referenced
  as `./features/apt-<id>`; each gets its own layer.
- **Packages stay catalog-sourced**: `catalog.json` remains the single source
  of truth; generated install.sh files bake the list in (`apt-get update &&
  apt-get install -y --no-install-recommends <pkgs>`).
- `apt-get update` in every layer (no cross-layer index coupling); clean
  `/var/lib/apt/lists` only in the final apt layer.
- Generated dirs must be **excluded from `--sync-features`** (dcgen output,
  not submodule content) — match on a `apt-` prefix or a marker file.
- `--verify` keeps working via existing basename normalization; migration is
  free (`.devcontainer/` is gitignored output, re-run dcgen per repo).
- Expected gain: modest — the current single entry is emitted last, so its
  invalidation already stops at one layer. Split narrows "re-run all apt
  installs" (~30-60s) to "re-run the touched group" (~5-15s); bigger win if
  features ever get ordered after apt, or for volatile `extras`.
- Effort: moderate — template + copy path in `write_output`, sync exclusion,
  verify dry-run. If this lands, consider generalizing the generated-feature
  plumbing for addons/apt groups that carry MCP or skill content — see the
  generated-features entry below.

## Generalize the pi seed machinery (de-couple dcgen from pi)

dcgen is agent-agnostic everywhere except the config-seed machinery, which is
single-instance and pi-branded. Not needed while the fleet is pi-standardized,
but keep in mind for changes that touch generation, addons, or sync.

- **Current coupling** (audited 2026-11-26): `resolve_pi_master()` reads the
  `pi_master` catalog key + `DCGEN_PI_MASTER` env; `write_output()` hardcodes
  the materialization destination `.devcontainer/pi`; the addon `materializes`
  value is only a trigger, never the destination; `--sync-pi` syncs the same
  hardcoded dir; the `_materialize_pi` spec flag allows exactly one
  materializable dir.
- **Already catalog-swappable**: the agent itself is plain data — the `pi`
  feature (locked, `requires: node`) with its identity in
  `features/pi/install.sh`, the `pi-config` addon (mount + env), and preset
  references. A custom catalog can already replace pi as the installed agent;
  docker auto-creates missing bind sources, so an unseeded config dir works
  but boots empty (no credential seeding).
- **Design direction when needed**: honor each addon's `materializes` value as
  the destination; resolve a master dir per addon (per-addon key like
  `materializes_from`, or a top-level `seed_dirs` map); rename `--sync-pi` →
  generic `--sync-seed` (keep `--sync-pi` as alias during migration).
  `sync_tree()` semantics (bootstrap-only, copy-if-older, never delete
  target-only files) are already generic — reuse as-is.
- **Constraint while making other changes**: don't deepen the coupling — no
  new code paths that assume the seed dir is pi's, no second use of
  `_materialize_pi`, keep addon seed semantics data-driven.
- **Trigger**: implement when a second agent needs a seeded config dir
  (the point of the machinery is seeding gitignored credentials, not the
  mount itself).
- Effort: small — ~30-line refactor plus catalog schema docs; migration is
  free (`.devcontainer/` is regenerated output).

## Feature-carried mcp.json fragments

Non-universal MCP servers (ghidrassist, docling, gdb, logic-analyzer) sit in
pi-master's mcp.json for every container; pi lists disabled servers, so
containers without ghidra see a ghidrassist entry. Goal: feature-scoped
servers exist only where the feature is selected.

- **Why not install-time**: features cannot write `~/.pi` at build — the
  pi-config bind mount masks image content (same trap as skills).
- **Why not project overlay**: pi's `.pi/mcp.json` can only override fields
  of a user-level entry (no absent-override), so it cannot remove listings;
  it is also the hand-maintained enable/disable file.
- **Why not postCreate jq merge**: duplicate merge logic in shell, no clean
  removal semantics, invisible to dcgen tooling.
- **Design**: `features/<id>/mcp.json` (`{"mcpServers": {...}}`, entries
  disabled by default). During bootstrap and `--sync-pi`, dcgen resolves the
  target's local feature refs from its devcontainer.json (respects
  `features/` vs `local-features/` path styles) and merges each fragment's
  entries into `agent/mcp.json`, tagging them with `"_dcgen_feature": "<id>"`
  (safe: pi ignores unknown keys). Same-name entries without our marker warn
  and win (hand-authored). Marked entries whose feature is no longer
  referenced are removed on sync — a precise carve-out from "never deletes"
  (tool-managed config entries only, never files, never unmarked entries).
- **Migration**: ghidrassist entry moves from master mcp.json to
  `features/ghidra/mcp.json`; universal zai-* stay in master. docling, gdb,
  logic-analyzer are project-scoped (no owning feature) — stay in master
  until a feature owns them; per-project enablement keeps working via
  `.pi/mcp.json` overrides either way.
- **Ordering**: run `--sync-features` before `--sync-pi` so fragment content
  in the repo is current (a stale fragment is harmless; next sync fixes).
- **Migration**: ghidrassist entry moves from master mcp.json to
  `features/ghidra/mcp.json`; universal zai-* stay in master. docling, gdb,
  logic-analyzer are project-scoped (no owning feature) — stay in master
  until a feature owns them; per-project enablement keeps working via
  `.pi/mcp.json` overrides either way. Non-feature catalog components with
  MCP content could join via generated features — see the generated-features
  entry below.
- **Ordering**: run `--sync-features` before `--sync-pi` so fragment content
  in the repo is current (a stale fragment is harmless; next sync fixes).
- Effort: small-medium — ~80 lines of dcgen merge/provenance/removal logic,
  docs, one-entry migration, `--sync-pi` across repos.

## Generate features for addons / apt groups with MCP or skill content

Only features can currently carry agent content (skills, mcp.json
fragments). Some non-feature catalog components have or will have it — e.g.
the logic-analyzer apt group pairs with a logic-analyzer MCP server
(project-bound in master mcp.json today), and an addon may want to bundle a
helper skill. Rather than growing pi-master with per-component entries,
generate a feature for such components at container generation time.

- **Idea**: catalog entries gain optional agent content — `skills/` dirs and
  an `mcp.json` sidecar, mastered in this repo beside the catalog. dcgen
  dynamically generates `.devcontainer/features/<id>/` for content-bearing
  addons/apt groups, same mechanism as the per-group apt feature entry
  above; the generated install.sh copies bundled skills, and the mcp-fragments
  merge picks up the generated feature's mcp.json like any feature's.
- **Scoped to content-bearing components only** — addons that only tweak
  env/mounts/runArgs (host-gateway, ssh-mount, ...) stay as plain fragments;
  no feature generation, no extra build weight.
- **Dependencies**: rides on the apt-split generated-feature mechanism
  (template + copy path in `write_output`); shares its `--sync-features`
  exclusion rule — generated dirs are dcgen output, not source-of-truth
  feature dirs (marker file or prefix). MCP fragments depend on the
  feature-carried mcp.json entry above landing first.
- **Interaction with sync**: regeneration replaces the generated feature dir
  in place (catalog is the source of truth), same as local features are
  replaced from the features dir today.
- **Trigger**: when the first addon/apt group actually ships MCP or skill
  content (likely logic-analyzer); implement together with the apt split to
  share the generated-feature plumbing.
- Effort: medium, mostly shared with the apt split.

