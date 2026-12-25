export const REPO_URL = "https://github.com/TranQui004/Jself-files";
export const SECURITY_URL = `${REPO_URL}/blob/main/SECURITY.md`;
export const AGENT_SKILL_PROMPT =
  "Follow .agents/skills/setup-jself-files/SKILL.md to set up, secure, configure billing alerts, and deploy Jself-files for me.";

export interface NavItem {
  id: string;
  label: string;
  href: string;
}

export const LANDING_NAV: NavItem[] = [
  { id: "overview", label: "Overview", href: "#overview" },
  { id: "how-it-works", label: "How it works", href: "#how-it-works" },
  { id: "capabilities", label: "Capabilities", href: "#capabilities" },
  { id: "compare", label: "Compare", href: "#compare" },
  { id: "deploy", label: "Quickstart", href: "#deploy" },
  { id: "faq", label: "FAQ", href: "#faq" },
];

export const DOCS_SHORTCUTS = [
  { slug: "cloudflare-setup", label: "Cloudflare $0/mo Guide" },
  { slug: "docker-setup", label: "Docker Self-Host" },
  { slug: "security-e2ee", label: "Security & E2EE" },
  { slug: "api-cli", label: "CLI & ShareX API" },
];

export const RIGHT_RAIL_SPECS = [
  { label: "Cloudflare Free", value: "$0 / mo" },
  { label: "R2 Quota Guard", value: "9.0 GB" },
  { label: "Max File Size", value: "100 MiB" },
  { label: "Deduplication", value: "0 B uploaded" },
  { label: "E2EE Cipher", value: "AES-256-GCM" },
];

export interface EcosystemLogo {
  name: string;
  logo: string;
  invertMode: "none" | "dark-invert" | "light-invert";
}

export const ECOSYSTEM_LOGOS: EcosystemLogo[] = [
  { name: "Antigravity", logo: "./logos/google-antigravity.svg", invertMode: "none" },
  { name: "Claude Code", logo: "./logos/claude.svg", invertMode: "none" },
  { name: "Cursor", logo: "./logos/cursor.svg", invertMode: "light-invert" },
  { name: "Codex", logo: "./logos/codex.svg", invertMode: "dark-invert" },
  { name: "GitHub Copilot", logo: "./logos/github-copilot.svg", invertMode: "light-invert" },
];

export const SECURITY_CHECKLIST = [
  { label: "Rate limiting", detail: "10 / 15m · hashed IP" },
  { label: "CSRF protection", detail: "Origin verified" },
  { label: "XSS sandbox", detail: "Forced attachment" },
  { label: "Dotfile probes", detail: "Explicit 404" },
  { label: "Scoped API keys", detail: "403 on /admin/*" },
];

export const ENCRYPTION_MATRIX = [
  {
    mode: "Standard",
    tag: "none",
    dedup: "0 B upload",
    visibility: "Plaintext on your R2/disk",
  },
  {
    mode: "Zero-Knowledge",
    tag: "e2ee_random",
    dedup: "No (unique key)",
    visibility: "Ciphertext · #k= fragment",
  },
  {
    mode: "Vault Convergent",
    tag: "e2ee_convergent",
    dedup: "Yes (in vault)",
    visibility: "Ciphertext · PBKDF2 + HKDF",
  },
];

export const COMPARISON_ROWS = [
  {
    feature: "Max file size",
    jself: "100 MiB (configurable)",
    tmpfiles: "100 MB",
    onlyfiles: "~100 MB",
    gokapi: "Custom",
  },
  {
    feature: "Retention",
    jself: "15m–30d, 48h, Forever",
    tmpfiles: "1h–48h",
    onlyfiles: 'Relative "forever"',
    gokapi: "Custom / Forever",
  },
  {
    feature: "Deduplication",
    jself: "Client SHA-256 (0 B)",
    tmpfiles: "No",
    onlyfiles: "Yes",
    gokapi: "Server-side",
  },
  {
    feature: "Zero-Knowledge E2EE",
    jself: "Yes (#k= & Vault)",
    tmpfiles: "No",
    onlyfiles: "No",
    gokapi: "Optional",
  },
  {
    feature: "Built-in web viewer",
    jself: "Image · Office · PDF · MD · Code",
    tmpfiles: "Basic download",
    onlyfiles: "Basic media",
    gokapi: "Download only",
  },
  {
    feature: "Reload link history",
    jself: "Local + Stealth mode",
    tmpfiles: "Lost",
    onlyfiles: "Lost",
    gokapi: "Admin login",
  },
  {
    feature: "Hard $0 quota guard",
    jself: "Yes (9.0 GB cap)",
    tmpfiles: "SaaS",
    onlyfiles: "SaaS",
    gokapi: "Self-managed",
  },
  {
    feature: "Hosting",
    jself: "Cloudflare $0 / Docker",
    tmpfiles: "Closed SaaS",
    onlyfiles: "Closed SaaS",
    gokapi: "VPS / Docker",
  },
];

export const DEPLOY_TABS = [
  {
    id: "agent",
    label: "1-Prompt AI Agent",
    note: "Works in Antigravity, Claude Code, Cursor, Codex, and GitHub Copilot.",
    code: `# 1. Clone the repository and open it in your AI editor
git clone ${REPO_URL}.git
cd Jself-files

# 2. Paste this single prompt:
${AGENT_SKILL_PROMPT}`,
  },
  {
    id: "cloudflare",
    label: "Cloudflare ($0/mo)",
    note: "Workers + Static Assets + D1 + R2 with a hard 9.0 GB Quota Guard.",
    code: `pnpm install
cp wrangler.example.jsonc wrangler.local.jsonc

cf auth login && npx wrangler login
cf d1 create --name jself-files-db --primary-location-hint apac
cf r2 buckets create --name jself-files-bucket --location-hint apac
cf d1 migrations apply <DATABASE_UUID> --dir ./migrations

pnpm run build
npx wrangler deploy -c wrangler.local.jsonc
npx wrangler secret put OWNER_PASSCODE -c wrangler.local.jsonc
node scripts/setup-cf-alerts.mjs --bucket jself-files-bucket`,
  },
  {
    id: "docker",
    label: "Docker Self-Host",
    note: "Single Node.js 22 container using node:sqlite and Local Disk or S3.",
    code: `cp .env.docker.example .env
# Edit .env and set a strong OWNER_PASSCODE (e.g. openssl rand -hex 24)
# Optional: set STORAGE_BACKEND=s3 for Backblaze B2, MinIO, or Garage

docker compose up -d --build
node scripts/verify-deploy.mjs http://localhost:8787`,
  },
];

export const FAQ_ITEMS = [
  {
    q: "Why is MAX_STORAGE_BYTES capped at 9.0 GB instead of 10 GB?",
    a: "Cloudflare R2's Free Tier includes 10 GB/month of standard storage. Keeping the hard Quota Guard at 9,000,000,000 bytes (counting both ready and pending blobs) leaves a 1.0 GB safety margin so concurrent uploads or multipart fragments never trigger unexpected overage bills.",
  },
  {
    q: "Can the server read my Zero-Knowledge E2EE files or filenames?",
    a: "No. In e2ee_random mode, files are encrypted client-side in a Web Worker using 4 MiB AES-256-GCM chunks with index-XORed nonces and AAD binding. Both filenames and MIME types are encrypted before upload, and the 256-bit key lives only in the URL #k= fragment, which browsers never send to the server.",
  },
  {
    q: "How does instant 0-byte deduplication work?",
    a: "Before sending any file bytes, the browser computes a streaming SHA-256 hash in a Web Worker and checks the server. If an identical ready blob already exists (either in Standard mode or under the same Vault Convergent passphrase), Jself-files creates a new share link immediately with 0 bytes uploaded.",
  },
  {
    q: "How are expired, orphaned, and manually deleted files synced?",
    a: "An hourly Cron trigger (0 * * * * on Cloudflare, hourly setInterval in Docker) removes expired sessions, links, and rate-limit buckets, reclaims unreferenced blobs after a 10-minute grace period, and reconciles objects deleted directly in R2. Missing objects also self-heal lazily on access (410 Gone), or you can click Sync R2 in the Dashboard.",
  },
  {
    q: "What happens to my upload history when I reload the page?",
    a: "Unlike temporary hosts that lose your links on refresh, Jself-files stores your recent links and delete tokens locally in your browser. Enable Stealth mode anytime if you're using a shared device and don't want links saved locally.",
  },
  {
    q: "Can I switch between Cloudflare Workers and Docker later?",
    a: "Yes. Both targets share the exact same TypeScript codebase, Hono API routes, React SPA, and SQL migrations (0001–0005). Docker uses Node.js 22's built-in node:sqlite adapter with either local disk or any S3-compatible bucket.",
  },
];

export const CURL_EXAMPLE = `curl -H "Authorization: Bearer jself_your_api_key" \\
  -F "file=@screenshot.png" \\
  -F "expire=86400" \\
  https://your-instance.example/api/v1/upload`;
