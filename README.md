# Tao's Agent Toolset

## Pi Extensions

Extensions for the [Pi Coding Agent](https://github.com/vercel-labs/pi).

### auto-proceed

Auto-continue implementation tasks triggered by `Implement it` or `Implement the plan` until the agent says the plan is fully implemented.

### clarify

Add per-turn guidance that tells Pi to ask when the request is ambiguous.

### compact-checkpoint

Let the model schedule Pi conversation compaction at a natural checkpoint without context-pressure nudges.

### copy-prompt

Copy prompt content (text and images) to the system clipboard.

### context

Create or refresh `.agents/context` repository documentation.

### inline-prompts

Expand no-argument prompt templates inline when `/template` appears in prompt text.

### notification

Play a system sound (`Funk.aiff`) when the agent finishes a turn.

### orca-agent-status

Send Pi session and tool status to Orca.

### orca-prefill

Prefill Pi's prompt editor from Orca.

### orca-titlebar-spinner

Show an animated Pi title while an agent is running.

### prompt-editor

Custom prompt editor with model selection, provider switching, and thinking-level settings.

### screenshot

Capture and attach screenshots for the agent to analyze.

### uv

Redirect Python tooling (`pip`, `python`, `poetry`) to `uv` equivalents for faster, lockfile-driven workflows.

## Prompt Templates

Global Pi prompt templates are versioned in `~/.agents/prompts/`. Pi reads them through the symlink at `~/.pi/agent/prompts`; invoke a template with `/name` in Pi.

| Template | Purpose |
| -------- | ------- |
| `/beads` | Read Beads epics, issues, and related plans. |
| `/clean` | Delete merged branches and Beads cleanup artifacts. |
| `/learn` | Learn from third-party projects, report ideas, and plan adoption. |
| `/merge` | Merge green PRs, update main, and sync clean worktrees to main. |
| `/plan` | Write a plan and implement it. |
| `/pr` | Validate the branch, open a PR, and fix conflicts. |
| `/review` | Review unmerged changes and fix bad code. |

## Codex Automations

Codex automation configs are versioned in `~/.agents/automations/`. Codex reads them through the symlink at `~/.codex/automations`. Local runtime state such as `.run-jitter-salt` is ignored.

| Automation | Status | Schedule | Purpose |
| ---------- | ------ | -------- | ------- |
| `daily` | Paused | Daily every 30 minutes from 12:00 AM through 7:30 AM | Run the current-slot Tockbot task from `tasks.md`. |
| `gym` | Active | Daily at 12:00 PM | Run a two-hour Tockbot review during the gym window. |
| `weekly` | Active | Mondays at 12:00 AM, 1:00 AM, 2:00 AM, and 3:00 AM | Run the current weekly Tockbot maintenance task. |

## Inventory Check

Run `python3 scripts/check-readme-inventory.py` to verify `README.md` lists every skill, cron job, prompt template, Codex automation, and extension. The versioned hook in `.githooks/pre-commit` runs the same check; enable it with `git config core.hooksPath .githooks`.

## Agent Skills

### agent-browser

Automate browser interactions: navigate pages, fill forms, click buttons, take screenshots, scrape data, test web apps. Supports proxy, headers, geo/device emulation, Electron apps, Slack automation, and cloud browsers.

Origin: https://github.com/vercel-labs/agent-browser/tree/main/skills/agent-browser

### ai-sdk

Build AI-powered features with the Vercel AI SDK — generateText, streamText, tool calling, structured output, useChat.

Origin: https://github.com/kthrob/ai_sdk/tree/main/skills/use-ai-sdk

### anydoc

Convert local document files (PDF, DOCX, PPTX, XLSX, OpenDocument, RTF, EPUB, CSV) into Markdown with the anydoc CLI.

Origin: https://github.com/firecrawl/anydoc/tree/main/skills/convert-documents-to-markdown

### architect

Find deepening opportunities in a codebase, informed by the project's `architecture.md`. Use for improving architecture, finding refactoring opportunities, consolidating tightly-coupled modules, or making a codebase more testable and AI-navigable.

### ascii-tutor

Explain complex concepts with live ASCII art animations in markdown files during tutoring sessions.

### astar

Diagnose and repair Astar on macOS: app signatures and architecture, privileged helper checks, UTUN settings, CLI proxy conflicts, and safe copying between Macs.

### automation

Create, inspect, and update Codex automation directories for scheduled Codex runs.

### beads

Durable project task tracking with `bd` or Beads. Issue dependencies, blocker management, multi-session handoff, and shared work memory. Use for finding ready work, claiming/closing tasks, creating follow-up work, or planning features.

### bx

All-in-one web search for AI agents. Pre-extracted, token-budgeted web content, deep research, news, images, videos, places, and custom ranking. Uses Brave Search API.

### clawpatch

Automated code review that maps a repo into semantic feature slices, reviews each slice with an AI provider, persists findings, and can run explicit fix loops. Use for code review, auditing, test gap analysis, or cleaning up AI-generated slop.

### cleanmac

Find and safely clean large macOS developer/tooling junk.

### codex

Check ChatGPT/Codex rate-limit reset credit expiration dates.

### codex-security

Scan repositories and code changes for vulnerabilities with the OpenAI Codex Security CLI; review coverage, validate findings, export results, and compare saved scans.

Origin: https://github.com/openai/codex-security

### dedao

Use `dedao-dl` for 得到 App workflows — login, cookies, account switching, purchased courses, audiobooks, ebooks, articles, notes, search results, URL-to-ID mapping, downloads, JSON output for agents, and troubleshooting.

Origin: https://github.com/yann0917/dedao-dl/tree/main/skills

### deepsec

Run, configure, and extend the deepsec AI vulnerability scanner.

### design

Audit, redesign, and build web and product interfaces with strong design taste, system-level reasoning, and interaction craft.

### diagram-design

Create branded diagrams as self-contained HTML/SVG, with reusable templates, import helpers, and export tools.

Origin: https://github.com/cathrynlavery/diagram-design/tree/main/skills/diagram-design

### diagnose

Disciplined diagnosis loop for hard bugs and performance regressions. Reproduce → minimise → hypothesise → instrument → fix → regression-test.

### docsee

Manage AGENTS.md doc indexes synced from upstream GitHub repos.

Origin: https://github.com/taowang1993/docsee/tree/main/skill/docsee

### domain

Brainstorm and check availability of domain names using tldx CLI.

### dsh

Build, configure, test, package, and publish DeepSeek Harness plugins using Cordis and the authoritative DSH documentation.

### e2e-setup

Set up system-level end-to-end test suites with real flows, reusable auth/session helpers, and trace/video evidence.

### ebook

Convert EPUB, MOBI, AZW, and AZW3 books into split Markdown folders.

### exa

Free neural web search, code search, and company research via Exa MCP (no API key needed).

### exa-pro

Web search, content extraction, and deep research via Exa API. Supports highlights, full text, LLM summaries, structured outputs, and multi-step deep research. More powerful than brave-search for complex queries.

### fallow

Codebase intelligence for JS/TS — find unused code, duplicates, circular deps, complexity hotspots, and feature flags.

Origin: https://github.com/fallow-rs/fallow/tree/main/npm/fallow/skills/fallow

### find-skills

Discover and install agent skills when the user asks "how do I do X" or "find a skill for…"

Origin: https://github.com/vercel-labs/skills/blob/main/skills/find-skills/SKILL.md

### gh-cli

Interact with GitHub using the `gh` CLI — issues, PRs, CI runs, and advanced queries.

### hf-cli

Hugging Face Hub CLI — download, upload, manage models, datasets, spaces, papers, and inference endpoints.

Origin: https://github.com/huggingface/skills/tree/main/skills/hf-cli

### huashu-art-motion

Create code-driven art animations and narration-timed explainers with reusable Canvas libraries, art-style scenes, and parameterized presets.

Origin: https://github.com/alchaincyf/huashu-art-motion

### interview

Ask one focused question at a time when intent, constraints, or the code seam is ambiguous.

### knip

Unused-code analysis for JavaScript/TypeScript projects — unused files, dependencies, exports, types.

### linear-cli

Manage Linear issues and projects from the command line, with dedicated commands and a raw GraphQL fallback.

Origin: https://github.com/schpet/linear-cli/tree/main/skills/linear-cli

### maestro

E2E UI testing for iOS, Android, Flutter, React Native, and Web with Maestro flows.

### markitdown

Convert web page URLs into Markdown using `uvx markitdown`. URLs only, not local document files.

### mcporter

List, configure, authenticate, call, and inspect MCP servers/tools over HTTP or stdio.

### munger

Analyze decisions through Charlie Munger's worldview and mental-model methodology.

### pg

Analyze startups, writing, products, and decisions through Paul Graham's worldview and methodology.

### pi-provider

Add an OpenAI-compatible LLM provider to Pi by editing `~/.pi/agent/models.json` and `~/.pi/agent/auth.json`. No extension, no doc reading.

### playwright-cli

Default browser automation tool. Page nav, click/type/fill, screenshots, snapshots, multi-tab, keyboard/mouse, drag-drop, file upload, dialogs. Sessions with state persistence. Network mocking. DevTools tracing and video. Test authoring and debugging.

Origin: https://github.com/microsoft/playwright-cli/tree/main/skills/playwright-cli

### pr

Verify a finished change with an independent app-driving check, run regression guardrails, then open a pull request with proof.

### react-doctor

React code quality checks — lint, dead code, accessibility, bundle size, architecture diagnostics.

Origin: https://github.com/millionco/react-doctor/tree/main/skills/react-doctor

### react-testing

Generate Vitest + React Testing Library tests for React components, hooks, and utilities.

### resolve

Resolve in-progress git merge or rebase conflicts.

### reverse-engineer-anything

REA instructions for reverse-engineering shipped software artifacts, bundled from rea-agents 4.1.0 without MCP registration.

### review

Review uncommitted, branch, PR, or recent implementation diffs for correctness, security, performance, tests, and simplification opportunities.

### skill-creator

Create new skills, modify existing ones, run evals, and optimize descriptions for better triggering.

Origin: https://github.com/anthropics/skills/tree/main/skills/skill-creator

### skill-validator

Validate and score Agent Skill packages for spec compliance, content quality, contamination, and LLM scoring.

### skillify

Create new skills, modify and improve existing ones, and measure skill performance with evals and benchmarks.

### ssh

SSH into either of Max's MacBooks, run remote commands safely, and transfer files with rsync/scp.

### surf

Chrome-only secondary browser CLI. Use for AI queries via browser cookies (ChatGPT, Gemini, Perplexity, Grok, AI Studio), multi-step workflows with loops/variables, iframe interaction, window isolation, and semantic locators.

### tailwind

Build scalable design systems with Tailwind CSS v4, design tokens, component libraries, and responsive patterns.

### tdd

Test-driven development with red-green-refactor loop using Playwright for behavioral E2E tests. The default development workflow — write failing tests before implementation.

### tmux

Remote control tmux sessions for interactive CLIs by sending keystrokes and scraping pane output.

### turborepo

Turborepo monorepo build system — task pipelines, caching, CI optimization, workspace filtering.

Origin: https://github.com/vercel/turborepo/tree/main/skills/turborepo

### twitter

Fetch Twitter/X tweets, searches, profiles, replies, trends, and X Articles as Markdown.

### uv

Use `uv` instead of pip/python/venv — run scripts, manage dependencies, inline script metadata.

### vercel-cli

Deploy, manage, and troubleshoot Vercel projects from the command line.

Origin: https://github.com/vercel/vercel/tree/main/skills/vercel-cli

### writing-great-skills

Reference for writing and editing predictable skills.

Origin: https://github.com/mattpocock/skills/tree/main/skills/productivity/writing-great-skills

### youtube

Fetch transcripts from YouTube videos for summarization and analysis.

## Cron Jobs (Launchd Agents)

Scheduled background jobs managed via macOS launchd (`~/Library/LaunchAgents/`).
Canonical scripts and plist files live in `~/.agents/cron/`; `~/Library/LaunchAgents/com.max.*.plist` symlinks point back to the versioned plist files in that directory.

Manage jobs with:

```bash
~/.agents/cron/manage.sh list
~/.agents/cron/manage.sh status <job>
~/.agents/cron/manage.sh doctor
~/.agents/cron/manage.sh logs <job>
~/.agents/cron/manage.sh reload <job>
```

### cleanup-processes

- **Label:** `com.max.cleanup-processes`
- **Schedule:** Daily at 4:00 AM
- **Script:** `~/.agents/cron/cleanup-processes/cleanup-processes.sh`
- **Plist:** `~/.agents/cron/cleanup-processes/com.max.cleanup-processes.plist`
- **Log:** `~/Library/Logs/cleanup-processes.log`
- **What it does:** Kills orphaned and zombie user processes that outlived their purpose.

### update-packages

- **Label:** `com.max.update-packages`
- **Schedule:** Mondays at 6:00 AM
- **Script:** `~/.agents/cron/update-packages/update-packages.sh`
- **Plist:** `~/.agents/cron/update-packages/com.max.update-packages.plist`
- **Log:** `~/Library/Logs/update-packages.log`
- **What it does:** Upgrades Homebrew formulae and pnpm global packages. Auto-discovers newly installed CLI tools and appends them to the CLI Tools table in `AGENTS.md`.

### update-pi

- **Label:** `com.max.update-pi`
- **Schedule:** Daily at 6:00 AM
- **Script:** `~/.agents/cron/update-pi/update-pi.sh`
- **Plist:** `~/.agents/cron/update-pi/com.max.update-pi.plist`
- **Log:** `~/Library/Logs/update-pi.log`
- **What It Does:** Runs `pi update` followed by `pi update --extensions`. General package updates remain weekly.

### update-repos

- **Label:** `com.max.update-repos`
- **Schedule:** Daily at 8:00 AM
- **Script:** `~/.agents/cron/update-repos/update-repos.sh`
- **Plist:** `~/.agents/cron/update-repos/com.max.update-repos.plist`
- **Log:** `~/.cron-logs/update-repos-YYYYMMDD.log`
- **What it does:** Runs `git pull --prune` on all repositories under `~/projects/resources/` and removes stale temporary git repos.

### tailscale

- **Label:** `com.max.tailscale`
- **Schedule:** Run at load, keep alive
- **Script:** `~/.agents/cron/tailscale/tailscale.sh`
- **Plist:** `~/.agents/cron/tailscale/com.max.tailscale.plist`
- **Log:** `~/Library/Logs/tailscale.log`
- **What it does:** Runs the Tailscale daemon in userspace-networking mode with a custom socket under `~/Library/Application Support/tailscale/`.

### codex-relay

- **Label:** `com.max.codex-relay`
- **Schedule:** Run at load, keep alive
- **Script:** `~/.agents/cron/codex-relay/codex-relay.sh`
- **Plist:** `~/.agents/cron/codex-relay/com.max.codex-relay.plist`
- **Working Directory:** `~/projects/resources/.ide/codex-relay`
- **Log:** `~/Library/Logs/codex-relay.log`
- **What it does:** Runs the Codex Relay mobile server via `npx --yes codex-relay@latest`; uses Tailscale for remote access.

### shutdown-stale-simulators

- **Label:** `com.max.shutdown-stale-simulators`
- **Schedule:** Run at load, then every 5 minutes
- **Script:** `~/.agents/cron/shutdown-stale-simulators/shutdown-stale-simulators.sh`
- **Plist:** `~/.agents/cron/shutdown-stale-simulators/com.max.shutdown-stale-simulators.plist`
- **Log:** `~/Library/Logs/shutdown-stale-simulators.log`
- **What it does:** Shuts down booted iOS simulators after they sit unattended for 30 minutes.

### nightshift

- **Label:** `com.max.nightshift`
- **Schedule:** Run at load, then every 20 minutes; exits outside the configured window
- **Script:** `~/.agents/cron/nightshift/nightshift.sh`
- **Plist:** `~/.agents/cron/nightshift/com.max.nightshift.plist`
- **Config:** `~/.agents/cron/nightshift/.env`
- **Task Directory:** `~/.agents/cron/nightshift/tasks/`
- **Logs:** `~/.cron-logs/nightshift.log` and per-task logs under `~/.cron-logs/nightshift/`
- **What it does:** Launches the configured agent in non-interactive headless mode to work through unfinished task files during the configured window.

## Other

### exa-pro

Standalone Exa API search tool with content extraction, highlights, LLM summaries, and multi-step deep research.

### shortcuts

macOS Shortcuts integration (`due-screenshot`).

### vscode

VS Code workspace configuration.
