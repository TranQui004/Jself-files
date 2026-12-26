# Automatic AI Agent Setup

Let your coding agent handle the entire setup automatically—no manual provisioning required. Prefer full control? Use the manual guides instead.

Source: https://github.com/TranQui004/Jself-files/blob/main/.agents/skills/setup-jself-files/SKILL.md

## Automatic Setup (Zero Manual Steps)

> **Recommended: Let the Agent Do Everything:** You do not need to create databases, buckets, migrations, or billing alerts by hand. Clone or fork the repo, paste the single prompt below, and let your AI agent run the entire setup automatically from start to finish.

Jself-files ships with AGENTS.md, CLAUDE.md, and the .agents/skills/setup-jself-files/SKILL.md skill. Any agent that reads workspace instructions can follow the full end-to-end deployment workflow without skipping critical security steps.

- Antigravity
- Claude Code
- Cursor
- Codex
- GitHub Copilot

## Copy-Paste Setup Prompt

*Prompt*

```text
Follow .agents/skills/setup-jself-files/SKILL.md to set up, secure, configure billing alerts, and deploy Jself-files for me.
```

> **Never paste secrets into chat:** A properly behaving agent will never ask for your OWNER_PASSCODE or Cloudflare API tokens in chat. Run npx wrangler secret put OWNER_PASSCODE directly in your own terminal when prompted.

## What the Skill Automates

- Checks both cf auth whoami and npx wrangler whoami to verify both CLIs target the exact same Cloudflare account.
- Creates the D1 database and R2 bucket in your chosen region hint (apac, wnam, enam, weur, eeur, oc).
- Applies sequential D1 migrations (0001 through 0005).
- Builds and deploys the Worker + Static Assets bundle.
- Runs node scripts/setup-cf-alerts.mjs to configure $1 spend alert, 8 GB R2 storage alert, and 1-day multipart abort lifecycle rule.
- Runs node scripts/verify-deploy.mjs against your live URL to verify health, CSP, auth fail-closed, and dotfile blocking.

> **Machine-Readable Context: llms.txt:** For AI agents reading docs over HTTP, share ./llms.txt (index) or ./llms-full.txt (complete plain-Markdown reference).

> **Prefer Manual Setup?:** If you prefer to configure every resource yourself instead of using an AI agent, follow the step-by-step Manual Cloudflare ($0/mo) guide or the Manual Docker Self-Host guide in the Deployment section.
