import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const REPO_URL = "https://github.com/TranQui004/Jself-files";
const OUT_DOCS_DIR = path.resolve("website/public/docs");
const OUT_CHANGELOG = path.resolve("website/public/changelog.md");
const ROOT_CHANGELOG = path.resolve("CHANGELOG.md");

function docPageToMarkdown(page) {
  const lines = [
    `# ${page.title}`,
    "",
    page.description,
    "",
    `Source: ${REPO_URL}/blob/main/${page.sourcePath}`,
    "",
  ];

  for (const section of page.sections) {
    lines.push(`## ${section.title}`, "");
    for (const block of section.blocks) {
      if (block.type === "paragraph") {
        lines.push(block.text, "");
      } else if (block.type === "code") {
        const lower = (block.label ?? "").toLowerCase();
        const lang = lower.includes("caddy")
          ? "caddyfile"
          : lower.includes(".env")
            ? "env"
            : lower.includes("prompt")
              ? "text"
              : "bash";
        if (block.label) lines.push(`*${block.label}*`, "");
        lines.push(`\`\`\`${lang}`, block.code, "```", "");
      } else if (block.type === "callout") {
        lines.push(`> **${block.title}:** ${block.text}`, "");
      } else if (block.type === "list") {
        for (const item of block.items) {
          lines.push(`- ${item}`);
        }
        lines.push("");
      } else if (block.type === "table") {
        lines.push(`| ${block.headers.join(" | ")} |`);
        lines.push(`| ${block.headers.map(() => "---").join(" | ")} |`);
        for (const row of block.rows) {
          lines.push(`| ${row.join(" | ")} |`);
        }
        lines.push("");
      } else if (block.type === "diagram") {
        lines.push(`*Diagram: ${block.caption}*`, "");
      }
    }
  }

  return lines.join("\n").trim() + "\n";
}

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jself-docs-md-"));
try {
  const outfile = path.join(tempRoot, "docs.mjs");
  await build({
    entryPoints: [path.resolve("website/src/data/docs.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile,
  });

  const mod = await import(pathToFileURL(outfile).href);
  const pages = mod.DOC_PAGES;

  fs.mkdirSync(OUT_DOCS_DIR, { recursive: true });
  for (const page of pages) {
    const target = path.join(OUT_DOCS_DIR, `${page.slug}.md`);
    fs.writeFileSync(target, docPageToMarkdown(page), "utf8");
  }

  if (fs.existsSync(ROOT_CHANGELOG)) {
    fs.copyFileSync(ROOT_CHANGELOG, OUT_CHANGELOG);
  }

  console.log(
    `OK: generated ${pages.length} docs markdown files and changelog.md in website/public/.`,
  );
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
