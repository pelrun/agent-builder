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
  verify dry-run.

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

