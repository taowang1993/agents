# OrbStack and Nix Storage

Use this reference during a full Mac storage audit or an OrbStack, Docker, or containerized Nix cleanup request.

## Inspect Host Storage

Measure the space the image occupies on macOS. The sparse image's logical capacity is much larger than its allocation. Check the configured data location if OrbStack has moved it.

```bash
orbstack_data="$HOME/Library/Group Containers/HUAQ24HBR6.dev.orbstack/data"
if [ -d "$orbstack_data" ]; then
  du -sk "$orbstack_data"
  for image in "$orbstack_data/data.img" "$orbstack_data/data.img.raw"; do
    [ -f "$image" ] && stat -f "%b allocated 512-byte blocks, %z logical bytes %N" "$image"
  done
fi
if command -v orbctl >/dev/null; then orbctl status || true; fi
df -k /System/Volumes/Data
```

## Inspect Guest Storage

- While OrbStack is running, confirm `docker context inspect orbstack` identifies the local OrbStack Unix socket. Use `docker --context orbstack system df -v`, `docker --context orbstack volume ls`, and `orbctl list` to inventory image and build cache, named volumes, and Linux machines. Keep the named context on each Docker query.
- While OrbStack is stopped, use the host allocation and a suitable read-only filesystem reader if one is available. Leave the image unmounted. Report which guest categories you measured and which require a live inventory. If the requested work authorizes starting OrbStack headlessly, check for existing workloads and restore its prior state when the task finishes.
- Report volume data, filesystem metadata, and shared extents when available. Treat volumes that persist after their containers exit as data to review. A live Docker reclaimable estimate and a Nix NAR size describe guest usage. Measure APFS separately for space returned to macOS.

## Audit TockTeam's Nix Stores

Look for `tockteam-nix-store`, `tockteam-nix-store-amd64`, and `tockteam-nix-store-arm64`. Inspect each present store separately and report its usage and what it contains. For a GC preview or cleanup, verify the named local volume and match its installed Nix version and architecture. Check for other containers using the volume.

1. Run `nix-store --gc --print-roots`, `--print-live`, and `--print-dead` in the affected store. Check the handoff and current build state for resume dependencies. A preview can include unrooted local build outputs and source snapshots.
2. For authorized cleanup, hold the roots, unique local outputs, source snapshots, and their required references and derivations. Only collect reviewed paths. When removing duplicates, verify matching NAR content and references and retain the matching copy. Use `nix-store --delete` with normal liveness checks and keep the named volumes and VM image intact.
3. Verify the retained registrations and roots after cleanup. Measure the change in the image's APFS allocation and the net Mac free space. Report both measurements.

[OrbStack disk storage](https://docs.orbstack.dev/faq#why-is-there-an-8-tb-data-file) · [Docker disk usage](https://docs.docker.com/reference/cli/docker/system/df/) · [Nix garbage collection](https://nix.dev/manual/nix/2.34/command-ref/nix-store/gc)
