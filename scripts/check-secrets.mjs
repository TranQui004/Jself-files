#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const PLACEHOLDER_UUID = "00000000-0000-0000-0000-000000000000";
const isStagedOnly = process.argv.includes("--staged");

function listFiles() {
  const args = isStagedOnly
    ? ["diff", "--cached", "--name-only", "--diff-filter=ACMR"]
    : ["ls-files", "--cached", "--others", "--exclude-standard"];

  const out = execFileSync("git", args, { encoding: "utf8" });
  return out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

const FORBIDDEN_FILENAMES = [
  /^\.env$/i,
  /^\.env\.(?!docker\.example$).+/i,
  /^\.dev\.vars$/i,
  /^wrangler\.local\.jsonc$/i,
  /\.(pem|key|p12|pfx|sqlite|sqlite3|db)$/i,
];

const IGNORED_CONTENT_FILES = new Set([
  "pnpm-lock.yaml",
  "worker-configuration.d.ts",
  "scripts/check-secrets.mjs",
]);

const BINARY_EXTS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".ico",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".pdf",
  ".zip",
]);

// Optional local extra secret tokens (comma-separated, never committed).
const extraTokens = (process.env.JSELF_EXTRA_SECRET_TOKENS || "")
  .split(",")
  .map((t) => t.trim())
  .filter(Boolean);

const SECRET_PATTERNS = [
  {
    name: "Private key block",
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
  },
  {
    name: "GitHub token",
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  },
  {
    name: "AWS access key",
    regex: /\bAKIA[0-9A-Z]{16}\b/,
  },
  {
    name: "Jself API key",
    regex: /\bjself_[0-9a-f]{32,}\b/i,
  },
  ...extraTokens.map((token) => ({
    name: "Custom secret token",
    regex: new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"),
  })),
];

const files = listFiles();
const findings = [];

for (const relPath of files) {
  const normalized = relPath.replace(/\\/g, "/");
  const baseName = path.posix.basename(normalized);

  for (const rule of FORBIDDEN_FILENAMES) {
    if (rule.test(baseName)) {
      findings.push({
        file: normalized,
        line: 0,
        reason: `Forbidden file must not be committed (${baseName})`,
      });
    }
  }

  if (IGNORED_CONTENT_FILES.has(normalized)) continue;
  if (BINARY_EXTS.has(path.posix.extname(normalized).toLowerCase())) continue;
  if (!fs.existsSync(relPath)) continue;

  const stat = fs.statSync(relPath);
  if (!stat.isFile() || stat.size > 2 * 1024 * 1024) continue;

  const content = fs.readFileSync(relPath, "utf8");
  const lines = content.split(/\r?\n/);

  if (normalized === "wrangler.jsonc") {
    const match = /"database_id"\s*:\s*"([^"]+)"/.exec(content);
    if (match && match[1] !== PLACEHOLDER_UUID) {
      findings.push({
        file: normalized,
        line: content.slice(0, match.index).split(/\r?\n/).length,
        reason: `wrangler.jsonc database_id must be placeholder ${PLACEHOLDER_UUID} (keep your real ID in wrangler.local.jsonc)`,
      });
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.regex.test(line)) {
        findings.push({
          file: normalized,
          line: i + 1,
          reason: `Matched ${pattern.name}`,
        });
      }
    }
  }
}

if (findings.length > 0) {
  console.error("ERROR: secret & hygiene check failed:");
  for (const f of findings) {
    const loc = f.line > 0 ? `${f.file}:${f.line}` : f.file;
    console.error(`  - ${loc}: ${f.reason}`);
  }
  process.exit(1);
}

console.log(`OK: secret & hygiene check passed (${files.length} files scanned).`);
