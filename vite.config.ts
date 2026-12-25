import fs from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";

const wranglerConfigPath = fs.existsSync("./wrangler.local.jsonc")
  ? "./wrangler.local.jsonc"
  : "./wrangler.jsonc";

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare({ configPath: wranglerConfigPath })],
  server: {
    watch: {
      // Prevent local D1/R2 writes from triggering HMR/page reloads mid-upload
      ignored: ["**/.wrangler/**"],
    },
  },
  worker: {
    format: "es",
  },
});
