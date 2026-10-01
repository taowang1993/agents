# Cron Manager

This directory is the source-of-truth workspace for Max's user-created launchd jobs.

## Layout

```text
~/.agents/cron/
├── jobs.json                 # Managed job inventory
├── manage.sh                 # CLI manager
├── cleanup-processes/
├── shutdown-stale-simulators/
├── update-packages/
├── update-pi/
└── update-repos/
```

## Versioned LaunchAgents

The canonical plist files live in this directory so they can be versioned with the scripts:

```text
~/.agents/cron/cleanup-processes/com.max.cleanup-processes.plist
~/.agents/cron/shutdown-stale-simulators/com.max.shutdown-stale-simulators.plist
~/.agents/cron/update-packages/com.max.update-packages.plist
~/.agents/cron/update-pi/com.max.update-pi.plist
~/.agents/cron/update-repos/com.max.update-repos.plist
```

`~/Library/LaunchAgents/com.max.*.plist` files are symlinks back to these canonical plist files. Edit/version the files under `~/.agents/cron`, then use `manage.sh reload <job>` to refresh launchd.

## Commands

```bash
~/.agents/cron/manage.sh list
~/.agents/cron/manage.sh status
~/.agents/cron/manage.sh status cleanup-processes
~/.agents/cron/manage.sh doctor
~/.agents/cron/manage.sh logs update-repos
~/.agents/cron/manage.sh run cleanup-processes
~/.agents/cron/manage.sh enable update-repos
~/.agents/cron/manage.sh disable cleanup-processes
~/.agents/cron/manage.sh reload update-packages
```

`enable`, `disable`, and `reload` call `launchctl` for the current user's `gui/$UID` domain through the symlinked `~/Library/LaunchAgents` plist path. `run` executes the script directly outside launchd.

## Notes

- `update-pi/` runs `pi update` and `pi update --extensions` daily at 6 AM. General package updates remain weekly on Monday at 6 AM. Sleeping Macs run missed calendar jobs when they wake.
- Both update scripts source `env.sh` to find pnpm binaries and load NVM when Node is missing from launchd's PATH.
- After copying this directory to another Mac, update the canonical plists' home-directory paths and recreate the LaunchAgent symlinks before reloading jobs.
- Run `bash ~/.agents/cron/updates.test.sh` for the updater and launchd-status regression checks.
- `shutdown-stale-simulators/` shuts down unattended booted iOS simulators after 30 minutes.
- Use `doctor` after edits to catch missing scripts, broken LaunchAgent symlinks, label mismatches, and executable-bit issues.
