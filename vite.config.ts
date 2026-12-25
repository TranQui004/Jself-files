import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare()],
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
