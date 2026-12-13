# AGENTS.md

## Development Guidelines

- Prefer low-cost Luna subagents for well-scoped mechanical work, easy tasks, and straightforward implementation once requirements and boundaries are clear—for example, repetitive edits, documentation updates, fixture/test additions, and prescribed verification. Give each subagent explicit scope and acceptance checks; keep concurrent writers isolated. Keep ambiguous requirements, architecture, security-sensitive decisions, and final review with a stronger model, and verify subagent results before accepting them. Handle tiny tasks directly when delegation would cost more than it saves.
- If a file or directory looks different after your work, treat it as externally owned until you identify who changed it. First check whether another active agent or session is working in the same repository and verify ownership with that agent (use Intercom when available). If another agent owns the path, coordinate with them and do not touch their changes without explicit confirmation. If no agent owns it, assume the user changed it and stop to ask the user before touching that path. Never delete, revert, restore, overwrite, stage, commit, undo, or recreate user-owned changes without explicit permission, even if they conflict with your plan or prior edits.
- When updating a skill against the upstream, only update the content below the frontmatter and never overwrite the frontmatter.
- After creating or modifying an agent skill, use the skill-validator skill to audit it.
- Before importing or installing third-party agent skills, scan them with SkillSpector.
- When the user's intent is unclear enough that different interpretations would materially change the work, clarify before planning or implementing. Read relevant files first; ask one focused question in ordinary chat, briefly state your current interpretation, and wait for the reply. For broader uncertainty about goals, scope, constraints, or success criteria, load and follow the `interview` skill. Ask directly for a single missing detail. Do not ask about routine implementation choices, repeat settled questions, or treat silence as agreement. Respect explicit delegation within its stated boundaries.
- When asking users to choose an option, always use non-technical terms.
- Never take control of the user's cursor, mouse, keyboard, or active app without explicit permission immediately beforehand; use background or app-scoped automation instead, and stop to ask if foreground or OS-level automation is unavoidable.
- Temporary macOS Electron or Chromium verification must pass `--use-mock-keychain` before overriding `HOME`; prefer isolating `--user-data-dir` and application data roots while preserving `HOME`. Never interact with, reset, or modify the user's Keychain; if SecurityAgent appears, stop and verify the full launched process tree before continuing.
- Must clean up temporary test installations, app copies, and disposable build outputs after every run, including failures, cancellations, and timeouts. Track the exact paths created by the run. In a teardown handler, stop the test processes, verify the paths are idle, remove only the artifacts the run owns, and confirm removal. Preserve user data and required evidence. Record the path, reason, and cleanup trigger for anything kept for recovery or a pending test. Remove it when that need ends.
- For TockLauncher, create each test installation on demand from the verified build for that check. Keep failure reports and logs separately. Remove the installation during teardown and verify that no idle test installations remain between runs.
- Never create worktrees unless asked.
- When sharing any local file or report in Pi TUI, print its full absolute filesystem path in a standalone code block. Markdown link labels may not be Command-clickable; never provide only a link label or relative path. This also applies to HTML pages and galleries intended for browser viewing, so their paths can be copied into the address bar.

### Git

- Must make small and frequent commits to prevent accidental work loss.

### Copy

**Title Case** applies to all UI surface text that is not a full sentence. Use standard title case, not every-word capitalization:

- Capitalize the first and last word.
- Capitalize nouns, pronouns, verbs, adjectives, adverbs, and subordinating conjunctions.
- Lowercase articles (`a`, `an`, `the`), coordinating conjunctions (`and`, `but`, `for`, `nor`, `or`, `so`, `yet`), and short prepositions (`as`, `at`, `by`, `in`, `of`, `on`, `to`, `up`, `via`) unless they are the first or last word.
- UI labels and button text
- Menu items, menu group labels, and dropdown options
- Section headers, panel names, and card titles
- Chips, badges, and status labels
- Table headings, column headers, and row labels
- Nav items, tab labels, and breadcrumb segments
- Trigger labels and standalone phrases

**Sentence case** applies only to:

- Body copy and paragraph text
- Descriptions, helper text, and field hints
- Full sentences in tooltips, dialogs, or alerts

**ASCII and Text Diagrams:**

- Box labels and diagram titles are standalone phrases — apply Title Case
- Arrow text and flow descriptions are body copy — use sentence case

**Preserve exact on-screen capitalization** when writing markdown reports, plans, and docs.

## Versioned Local Agent Assets

| Asset             | Versioned Path                   | Pi Path                                   |
| ----------------- | -------------------------------- | ----------------------------------------- |
| Extensions        | `/Users/max/.agents/extensions`  | `/Users/max/.pi/agent/extensions` symlink |
| Prompt Templates  | `/Users/max/.agents/prompts`     | `/Users/max/.pi/agent/prompts` symlink    |
| Codex Automations | `/Users/max/.agents/automations` | `/Users/max/.codex/automations` symlink   |

Prompt templates are global Pi slash-command snippets. Add new templates as `prompts/<name>.md`; Pi loads the directory non-recursively. Codex automation runtime state such as `.run-jitter-salt` stays ignored.

## Package Managers

| Manager        | Path                                         |
| -------------- | -------------------------------------------- |
| Homebrew       | `/opt/homebrew/bin/brew`                     |
| pnpm           | `/Users/max/Library/pnpm/pnpm`               |
| npm / npx      | `/Users/max/.nvm/versions/node/v22.22.0/bin` |
| uv             | `/Users/max/.local/bin/uv`                   |
| cargo / rustup | `/Users/max/.cargo/bin`                      |
| mise           | `/opt/homebrew/bin/mise`                     |
| gem (Ruby)     | `/usr/bin/gem`                               |

## CLI Tools

| Tool                | Description                    |
| ------------------- | ------------------------------ |
| `afdocs`            | Agent-friendly docs auditor    |
| `agent-browser`     | browser automation             |
| `aws`               | AWS CLI                        |
| `bat`               | cat with syntax highlighting   |
| `bun` / `bunx`      | JavaScript runtime & PM        |
| `bx`                | Brave Search CLI               |
| `cargo`             | Rust package manager           |
| `cargo-audit`       | Rust security audit            |
| `cargo-clippy`      | Rust linter                    |
| `cargo-deny`        | Rust license/deps checker      |
| `cargo-geiger`      | Unsafe Rust code finder        |
| `cargo-miri`        | Rust MIR interpreter           |
| `cmake`             | build system                   |
| `cmux`              | terminal multiplexer           |
| `cocoapods`         | iOS dependency manager         |
| `code`              | VS Code editor                 |
| `codex`             | OpenAI Codex CLI               |
| `codexpilot`        | Codexpilot AI coding agent     |
| `copilot`           | GitHub Copilot CLI             |
| `corepack`          | Node.js PM manager             |
| `cursor`            | Cursor editor                  |
| `dedao-dl`          | Dedao content download CLI     |
| `docker`            | Docker CLI                     |
| `docker-compose`    | Docker Compose                 |
| `docsee`            | AGENTS.md doc index sync       |
| `edge-cdp`          | Edge CDP tool                  |
| `elixir`            | Elixir runtime                 |
| `erlang`            | Erlang runtime                 |
| `fallow`            | JS/TS codebase health scanner  |
| `fallow-lsp`        | Fallow language server         |
| `fallow-mcp`        | Fallow MCP server              |
| `fd`                | find alternative               |
| `ffmpeg`            | audio/video processing         |
| `firecrawl`         | web scraping CLI               |
| `forge`             | _(unknown)_                    |
| `fzf`               | fuzzy finder                   |
| `gemini`            | Google Gemini CLI              |
| `gh`                | GitHub CLI                     |
| `git-lfs`           | Git Large File Storage         |
| `gitleaks`          | Git secret scanner             |
| `hf`                | Hugging Face CLI               |
| `hub-tool`          | Docker Hub CLI                 |
| `jar`               | JAR archiver                   |
| `java`              | Java runtime launcher          |
| `javac`             | Java compiler                  |
| `javadoc`           | Java API doc generator         |
| `jcmd`              | JVM diagnostic command tool    |
| `jdb`               | Java debugger                  |
| `jscpd`             | copy-paste detector            |
| `kilo`              | KiloCode AI coding agent       |
| `kiro-cli`          | Kiro CLI                       |
| `kiro-cli-chat`     | Kiro chat mode                 |
| `kiro-cli-term`     | Kiro terminal mode             |
| `knip` / `knip-bun` | unused code analyzer           |
| `kubectl`           | Kubernetes CLI                 |
| `livekit-cli`       | LiveKit real-time audio        |
| `maestro`           | mobile E2E testing             |
| `mcporter`          | MCP server manager             |
| `mitmproxy`         | HTTPS proxy & debugger         |
| `ngrok`             | tunnel / ingress               |
| `npm` / `npx`       | Node.js package manager        |
| `opencode`          | OpenCode CLI                   |
| `opencode-desktop`  | OpenCode desktop app           |
| `orb` / `orbctl`    | OrbStack Docker alternative    |
| `pandoc`            | document converter             |
| `pi`                | Pi coding agent                |
| `playwright-cli`    | browser automation & testing   |
| `pm2`               | Node.js PM (daemon)            |
| `rustfmt`           | Rust formatter                 |
| `rustup`            | Rust toolchain manager         |
| `semgrep`           | multi-lang SAST & code scanner |
| `skill-validator`   | agent skill package validator  |
| `add-skill`         | Install an agent skill         |
| `skills`            | agent skill manager            |
| `stripe`            | Stripe CLI                     |
| `swift`             | Apple Swift compiler           |
| `pm2-dev`           | PM2 development mode           |
| `pm2-docker`        | PM2 Docker integration         |
| `pm2-runtime`       | PM2 container runtime          |
| `pnpm` / `pnpx`     | fast, disk-efficient PM        |
| `prettier`          | code formatter                 |
| `python3`           | Python 3.13 runtime            |
| `qwen`              | Qwen Code AI coding agent      |
| `react-doctor`      | React code quality checker     |
| `ripgrep` (`rg`)    | fast grep                      |
| `rust-analyzer`     | Rust LSP server                |
| `rustc`             | Rust compiler                  |
| `rustdoc`           | Rust doc generator             |
| `terminal-notifier` | macOS notification sender      |
| `tldx`              | domain name checker            |
| `tokei`             | code line counter              |
| `tree`              | directory tree viewer          |
| `tree-sitter`       | parser generator               |
| `trufflehog`        | secret scanner                 |
| `uv` / `uvx`        | Python package & PM            |
| `vercel` / `vc`     | Vercel deployment CLI          |
| `wrangler`          | Cloudflare Workers CLI         |
| `mise`              | polyglot runtime manager       |
| `beads`             | Memory for your coding agent   |
| `codegraph`         | Cde intelligence for AI agents |
| `clawpatch`         | Code review that lands fixes   |

| `herdr` | Agent multiplexer that lives in your terminal |

| `git` | Distributed revision control system |

## Launch Agents

| Agent                       | Script                                                |
| --------------------------- | ----------------------------------------------------- |
| `com.max.cleanup-processes` | `.agents/cron/cleanup-processes/cleanup-processes.sh` |
| `com.max.codex-relay`       | `.agents/cron/codex-relay/codex-relay.sh`             |
| `com.max.nightshift`        | `.agents/cron/nightshift/nightshift.sh`               |
| `com.max.tailscale`         | `.agents/cron/tailscale/tailscale.sh`                 |
| `com.max.update-packages`   | `.agents/cron/update-packages/update-packages.sh`     |
| `com.max.update-repos`      | `.agents/cron/update-repos/update-repos.sh`           |
