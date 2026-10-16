# Restrictive Worker Policy Repair

This user-approved local repair lets the existing request planner accept `process-fork`, `file-read-metadata`, and `process-exec` with one or more absolute literal paths. It preserves the existing policy grammar, deny-default header, size bound, same-sandbox cleanup restriction, and final GUI/Apple Event denials.

- The patch's reviewed before SHA-256 is `32d113a1d71575cc9cd7b6b9bbd981d0fc2692cc609994a5a7b822a017e103c8`; after is `3201f4080e710688dc7ece18b26a79ae93d7034dd0299537e16a6d5963bcfe17`.
- The shared file already contains unrelated user-owned changes. Only this patch and its pure-source tests are checkpointed here; those existing changes are not staged or committed.
- `finite-policy.test.cjs` exercises public `planRequest()` only. It does not create a broker, launch jobs/apps, import the SDK, or prove macOS policy viability or Graph acceptance.

Run the test with the approved Node runtime and source-verification environment: `node --test scripts/extended-display-policy/finite-policy.test.cjs`. Do not apply the patch to a different before image, bypass source review, or treat passing planner tests as permission to launch anything.
