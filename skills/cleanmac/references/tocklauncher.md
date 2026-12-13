# TockLauncher Test Apps

On December 13, 2026 the audit counted 24 test installations, two test backups and 54 private builds. Together they reported 295.6 GB when measured separately. APFS can share blocks between copies. Use the change in available bytes on the Data volume to report net space recovered.

## Where to Look

- Test installations and backups live under `~/projects/tockteam/.cache/raycast-installed-proof.noindex-*/transition.noindex/{Applications,Backups}/`.
- Private builds can occur under `~/projects/tockteam/.cache/raycast-private-mac-package.noindex-*/`, `/private/var/tmp/tockteam-*.noindex-*/` and the run's Codex workspace. Include detached verification builds with a different bundle identifier.
- One verified obsolete copy was `/Users/taowang/projects/tockteam/.cache/raycast-installed-proof.noindex-H5TzPh/transition.noindex/Applications/TockTeam Desktop.app`. Treat this as a historical example. Rebuild the inventory for each cleanup.

## How to Check Each Copy

1. Count the outer bundle once. Stop traversal at each `.app`. Check its Info.plist, executable, Electron framework and app.asar. Installer tests often leave stub directories. Exclude nested helpers, Electron dependencies, release outputs, unrelated products and normal installations.
2. Read the current handoff and execution state. Follow the active test configurations to their prepared copies, source builds and recovery inputs. Exclude those paths, active jobs, explicit holds, and unverified failures. Compare canonical paths, including case-insensitive aliases, and device and inode numbers. A superseded entry may still appear in historical records.
3. Match each candidate to its original preparation, build or disposable-installation receipt. Check the exact path, owner, identity, archive digest where available, and file timestamps. For a backup, prove it was created by that disposable run. A claim file requires checking the terminal record and cleanup result. Preserve any bundle with unexplained changes or incomplete ownership evidence.
4. After the owning processes have exited, check `lsof +D "$app"` and process references. Skip busy or inconclusive results. Recheck each allowed path just before removal. Remove only the verified obsolete bundle. Keep receipts, logs, profiles, user files and parent directories intact.
5. Verify absence and recheck kept copies and source builds against their receipts. Record exact removed paths, measured free space before and after, and the reason and release condition for each exception. Never reuse a retired test copy or count cleanup as a passing product test.
