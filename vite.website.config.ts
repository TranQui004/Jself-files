import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  root: path.resolve(process.cwd(), "website"),
  base: "./",
  plugins: [react(), tailwindcss()],
  build: {
    outDir: path.resolve(process.cwd(), "dist/website"),
    emptyOutDir: true,
  },
});
