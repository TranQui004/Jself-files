import type { ChangelogRelease } from "../data/changelog";
import { REPO_URL } from "../data/content";
import type { DocPage } from "../data/docs";

export function docPageToMarkdown(page: DocPage): string {
  const lines: string[] = [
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

export function changelogToMarkdown(releases: ChangelogRelease[]): string {
  const lines: string[] = [
    "# Jself-files Changelog",
    "",
    "Notable non-UI updates, security fixes, and migrations for Jself-files.",
    `Full release notes: ${REPO_URL}/blob/main/CHANGELOG.md`,
    "",
  ];

  for (const rel of releases) {
    lines.push(
      `## v${rel.version} — ${rel.displayDate}`,
      "",
      rel.summary,
      "",
    );
    if (rel.migration) {
      lines.push(`Migration: ${rel.migration}`, "");
    }
    lines.push(
      `All changes in ${rel.version}: ${REPO_URL}/blob/main/CHANGELOG.md#${rel.githubAnchor}`,
      "",
    );
  }

  return lines.join("\n").trim() + "\n";
}
