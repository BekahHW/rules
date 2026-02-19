# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Repo Is

This repository contains automation for integrating PostHog session recording data with Continue CLI to automatically identify UX issues and create GitHub issues. The primary artifact is the `continue-posthog-integration/` directory, which holds shell scripts, a GitHub Actions workflow, and supporting documentation.

## Core Workflow

```
PostHog API → analyze-sessions.sh → Continue CLI (cn) → analysis-results.txt
                                                                ↓
                                                  create-github-issues.sh
                                                                ↓
                                                      GitHub Issues
```

The orchestrator is `daily-analysis.sh`, which calls `analyze-sessions.sh` (fetches + analyzes sessions) and then `create-github-issues.sh` (creates issues from results). The GitHub Actions workflow at `.github/workflows/daily-analysis.yml` runs this at 6 AM UTC daily and supports `workflow_dispatch` for manual runs.

## Running Locally

```bash
cd continue-posthog-integration

# Copy and fill in credentials
cp .env.example .env   # if it exists, else create manually

# Install Continue CLI
npm install -g @continuedev/cli

# Run the full pipeline
chmod +x daily-analysis.sh analyze-sessions.sh create-github-issues.sh
./daily-analysis.sh
```

## Required Environment Variables

| Variable | Description |
|---|---|
| `POSTHOG_API_KEY` | PostHog Personal API Key |
| `POSTHOG_PROJECT_ID` | PostHog project ID |
| `POSTHOG_HOST` | Defaults to `https://us.posthog.com` |
| `CONTINUE_API_KEY` | Continue CLI API key |
| `CONTINUE_MODEL` | Optional: specific model to use with `--model` flag |

In GitHub Actions, these are stored as repository secrets. Locally, they can be placed in a `.env` file at the root of `continue-posthog-integration/` (the scripts `source .env` if present).

## Key Files

- `continue-posthog-integration/analyze-sessions.sh` — Fetches 20 recent PostHog sessions, filters for those with errors or duration >300s, pipes top 5 to `cn` for AI analysis, outputs `analysis-results.txt`
- `continue-posthog-integration/create-github-issues.sh` — Parses `analysis-results.txt` and creates GitHub issues via `gh`
- `continue-posthog-integration/daily-analysis.sh` — Orchestrates the two scripts above
- `continue-posthog-integration/.github/workflows/daily-analysis.yml` — CI/CD workflow
- `continue-posthog-integration/.continue/mcpServers/posthog-mcp.yaml` — MCP server config for Continue CLI
- `continue-posthog-integration/blogpost.md` — Documentation article describing the full setup

## Session Analysis Criteria

The `analyze-sessions.sh` script flags sessions as problematic when:
- `console_error_count > 0` (JavaScript errors occurred)
- `recording_duration > 300` seconds (session exceeded 5 minutes)

The AI prompt requests exactly 3 issues in a structured markdown format with fields: Problem Description, Technical Causes, Affected Pages, Recommended Fix, Priority (High/Medium/Low), and Impact.

## GitHub Issue Format

Issues are titled `UX Issue: [Description]` with labels assigned by priority:
- High: `bug`, `high-priority`, `user-experience`
- Medium: `enhancement`, `medium-priority`, `user-experience`
- Low: `low-priority`, `user-experience`

## Dependencies

- `jq` — JSON parsing in shell scripts
- `curl` — PostHog API requests
- `gh` (GitHub CLI) — Issue creation; pre-installed on GitHub-hosted runners
- `@continuedev/cli` (`cn`) — AI analysis; install with `npm install -g @continuedev/cli`
- Node.js 18+ required for Continue CLI
