# Pi Subagents Runtime Selection

Local, read-only metadata patch for published `pi-subagents@0.78.0` (upstream commit `a4c8ced69a8176cdf4179b127feddc8875e3418f`). No new dependencies, settings, permissions, sessions, or launch behavior.

A successful normal `subagent({action:"get",agent:"…"})` retains the definition as an exact text prefix and appends the report within its **first text block**, with the same JSON in `details.asyncSdkSelection`. Other content and existing details are preserved without mutating the original result. Pi Subagents' custom management renderer reads only the first block, so adding a separate second block would hide the report in that view. Empty or non-text-first results receive a new first text block. This source-level rendering fix does not explain or verify any particular live host's response.

The projection reads the **existing module-cached async launch root**, not a new package resolution. It reports that root's declared SDK version and captured manifest hash only while the manifest's identity and bytes remain unchanged. A missing, invalid, changed, oversized, or symlinked manifest, or the binary-host launch route, reports `status: "unavailable"`. Reads are descriptor-bound and limited to 64 KiB.

This is **not** verification of loaded SDK bytes, the parent application's version, foreground or external-runner selection, future filesystem stability, child tool availability, native ownership, or Graph acceptance. `loadedSdkBytesVerified` is always `false`. Consumers must still check the intended native async route, root/version/hash, definition, tool and extension selections, all existing source pins, and their separately required releases. Metadata never grants permission to launch.

## Files

- `async-sdk-selection.mjs`: metadata helper copied to `src/runs/background/async-sdk-selection.mjs` in the installed package.
- `pi-subagents-0.78.0.patch`: four narrowly scoped package changes wiring the cached root to normal GET, with exported type declarations.
- `async-sdk-selection.test.mjs`: isolated Node tests using disposable fake manifests, never the Pi SDK or a real session.

## Verification

```sh
node --test --experimental-test-coverage "$HOME/.agents/scripts/pi-subagents-runtime-selection/async-sdk-selection.test.mjs"
```

The published tarball was verified before preparing the patch:

```text
sha512-AsOvPL1xaVFV4bqIlheQKNI2LmAoiAKTPXXxi39/BsWJTdMJIqAkZJ3iLi6bTsh2PZHG7Ur08b7VJOtgAMIAig==
```

All four targeted installed files must match the published baseline before applying. Preserve originals and review the exact helper and patch; never force a patch onto unknown changes. Reinstalling/updating `pi-subagents` can remove this local patch.

**Restart Pi fully after installation.** `/reload` cannot be assumed to replace already-loaded native ESM modules. Before accepting live metadata, verify it through the normal public tool in a genuinely new host; importing a getter into a separate process is not live-host proof.

Shared package files are inputs to the older frozen Graph source admission. That admission becomes stale after this approved update: retain it unchanged and do not claim its original source checks still pass. Graph needs separate current source review/admission and runtime releases; do not rebaseline historical attempts, working-tree census, evidence, or deadlines.
