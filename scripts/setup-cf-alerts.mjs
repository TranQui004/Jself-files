#!/usr/bin/env node
/**
 * Cross-platform helper to configure Cloudflare billing & R2 usage email alerts
 * and tighten the R2 incomplete multipart upload abort rule to 1 day.
 *
 * Avoids PowerShell JSON escaping issues by invoking the `cf` CLI directly
 * with argv arrays (no shell interpolation).
 *
 * Usage:
 *   node scripts/setup-cf-alerts.mjs
 *   node scripts/setup-cf-alerts.mjs --email you@example.com --bucket jself-files-bucket --spend-limit 1 --r2-gb-limit 8
 *   node scripts/setup-cf-alerts.mjs --dry-run
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function parseArgs(argv) {
  const args = {
    email: "",
    bucket: "jself-files-bucket",
    spendLimit: "1",
    r2GbLimit: "8",
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") args.dryRun = true;
    else if (a === "--email" && argv[i + 1]) args.email = argv[++i];
    else if (a === "--bucket" && argv[i + 1]) args.bucket = argv[++i];
    else if (a === "--spend-limit" && argv[i + 1]) args.spendLimit = argv[++i];
    else if (a === "--r2-gb-limit" && argv[i + 1]) args.r2GbLimit = argv[++i];
  }
  return args;
}

function resolveCfInvoker() {
  if (process.platform !== "win32") {
    return { cmd: "cf", prefixArgs: [] };
  }
  const npmDir = path.join(process.env.APPDATA || "", "npm", "node_modules", "cf");
  const candidates = [
    path.join(npmDir, "dist", "cli.js"),
    path.join(npmDir, "bin", "cf.js"),
    path.join(npmDir, "dist", "index.js"),
  ];
  const pkgPath = path.join(npmDir, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
      const binEntry =
        typeof pkg.bin === "string"
          ? pkg.bin
          : pkg.bin?.cf || pkg.bin?.cloudflare;
      if (binEntry) {
        candidates.unshift(path.resolve(npmDir, binEntry));
      }
    } catch {
      // ignore
    }
  }
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      return { cmd: process.execPath, prefixArgs: [c] };
    }
  }
  throw new Error(
    "Could not locate global `cf` JS entrypoint. Install it via: npm install -g cf",
  );
}

function runCf(invoker, args, { allowFail = false } = {}) {
  const res = spawnSync(invoker.cmd, [...invoker.prefixArgs, ...args], {
    encoding: "utf8",
    shell: false,
  });
  if (res.status !== 0 && !allowFail) {
    const detail = (res.stderr || res.stdout || "").trim();
    throw new Error(`cf ${args.join(" ")} failed (exit ${res.status}):\n${detail}`);
  }
  return res;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const invoker = resolveCfInvoker();

  const whoamiRes = runCf(invoker, ["auth", "whoami"]);
  const whoami = JSON.parse(whoamiRes.stdout);
  if (!whoami.authenticated) {
    throw new Error("Not logged into `cf`. Run `cf auth login` first.");
  }

  const email = opts.email || whoami.email;
  if (!email) {
    throw new Error("Could not detect email from `cf auth whoami`. Pass --email.");
  }

  const r2LimitGb = Number(opts.r2GbLimit);
  if (!Number.isFinite(r2LimitGb) || r2LimitGb <= 0) {
    throw new Error(`Invalid --r2-gb-limit value: ${opts.r2GbLimit}`);
  }
  const r2LimitBytes = String(Math.round(r2LimitGb * 1_000_000_000));

  console.log(
    JSON.stringify({
      account: whoami.accounts?.[0]?.id,
      email,
      bucket: opts.bucket,
      spendLimitUsd: opts.spendLimit,
      r2StorageGbLimit: opts.r2GbLimit,
      r2StorageLimitBytes: r2LimitBytes,
      dryRun: opts.dryRun,
    }),
  );

  // 1. Check existing policies (idempotent)
  const listRes = runCf(invoker, ["alerting", "policies", "list"]);
  const existing = JSON.parse(listRes.stdout || "[]");
  const existingByName = new Map(existing.map((p) => [p.name, p]));

  const spendPolicyName = `Jself-files $${opts.spendLimit} Spend Alert`;
  if (existingByName.has(spendPolicyName)) {
    console.log(`SKIP: "${spendPolicyName}" already exists.`);
  } else if (opts.dryRun) {
    console.log(`DRY-RUN: would create "${spendPolicyName}" -> ${email}`);
  } else {
    runCf(invoker, [
      "alerting",
      "policies",
      "create",
      "--name",
      spendPolicyName,
      "--alert-type",
      "billing_budget_alert",
      "--enabled",
      "--filters-total-spend-dollars",
      String(opts.spendLimit),
      "--mechanisms-email",
      JSON.stringify([{ id: email }]),
    ]);
    console.log(`CREATED: "${spendPolicyName}" -> ${email}`);
  }

  const r2PolicyName = `Jself-files R2 ${opts.r2GbLimit}GB Storage Alert`;
  const existingR2 = existingByName.get(r2PolicyName);
  const currentR2Limit = existingR2?.filters?.limit?.[0];

  if (existingR2 && currentR2Limit === r2LimitBytes) {
    console.log(
      `SKIP: "${r2PolicyName}" already configured at ${r2LimitBytes} bytes (${opts.r2GbLimit} GB).`,
    );
  } else if (existingR2) {
    if (opts.dryRun) {
      console.log(
        `DRY-RUN: would update "${r2PolicyName}" (${existingR2.id}) limit ${currentR2Limit} -> ${r2LimitBytes} bytes (${opts.r2GbLimit} GB)`,
      );
    } else {
      const updateRes = runCf(
        invoker,
        [
          "alerting",
          "policies",
          "update",
          existingR2.id,
          "--name",
          r2PolicyName,
          "--alert-type",
          "billing_usage_alert",
          "--enabled",
          "--filters-product",
          "r2_storage",
          "--filters-limit",
          r2LimitBytes,
          "--mechanisms-email",
          JSON.stringify([{ id: email }]),
        ],
        { allowFail: true },
      );
      if (updateRes.status === 0) {
        console.log(
          `UPDATED: "${r2PolicyName}" -> ${r2LimitBytes} bytes (${opts.r2GbLimit} GB)`,
        );
      } else {
        console.log(
          `WARN: Could not update "${r2PolicyName}" (${existingR2.id}). Update it in Cloudflare Dashboard -> Notifications -> Billing Usage Alert.\n${(updateRes.stderr || updateRes.stdout || "").trim()}`,
        );
      }
    }
  } else if (opts.dryRun) {
    console.log(
      `DRY-RUN: would create "${r2PolicyName}" (${r2LimitBytes} bytes / ${opts.r2GbLimit} GB) -> ${email}`,
    );
  } else {
    const r2Res = runCf(
      invoker,
      [
        "alerting",
        "policies",
        "create",
        "--name",
        r2PolicyName,
        "--alert-type",
        "billing_usage_alert",
        "--enabled",
        "--filters-product",
        "r2_storage",
        "--filters-limit",
        r2LimitBytes,
        "--mechanisms-email",
        JSON.stringify([{ id: email }]),
      ],
      { allowFail: true },
    );
    if (r2Res.status === 0) {
      console.log(
        `CREATED: "${r2PolicyName}" -> ${r2LimitBytes} bytes (${opts.r2GbLimit} GB) -> ${email}`,
      );
    } else {
      console.log(
        `WARN: Could not create "${r2PolicyName}". You can add it in Cloudflare Dashboard -> Notifications -> Billing Usage Alert.\n${(r2Res.stderr || r2Res.stdout || "").trim()}`,
      );
    }
  }

  // 2. Tighten R2 bucket incomplete multipart upload abort rule to 1 day (86400s)
  const rules = [
    {
      id: "Abort Multipart After 1d",
      enabled: true,
      conditions: {},
      abortMultipartUploadsTransition: {
        condition: { type: "Age", maxAge: 86400 },
      },
    },
  ];
  if (opts.dryRun) {
    console.log(
      `DRY-RUN: would set 1-day multipart abort lifecycle rule on "${opts.bucket}"`,
    );
  } else {
    runCf(invoker, [
      "r2",
      "buckets",
      "lifecycle",
      "replace",
      opts.bucket,
      "--force",
      "--rules",
      JSON.stringify(rules),
    ]);
    console.log(
      `UPDATED: "${opts.bucket}" multipart abort lifecycle rule -> 1 day (86400s)`,
    );
  }
}

main();
