import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// GitHub Pages serves the app under /cas-mockup/; custom domains (Cloudflare
// Pages) serve it from the root with VITE_BASE_PATH=/.
const basePath = `/${(process.env.VITE_BASE_PATH ?? "/cas-mockup/").replace(/^\/+|\/+$/g, "")}/`.replace(/\/{2,}/g, "/");
const escapedBasePath = basePath.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

export default defineConfig({
  base: basePath,
  plugins: [react(), VitePWA({
    registerType: "prompt",
    injectRegister: false,
    manifest: false,
    scope: basePath,
    includeAssets: ["mock/*.jpg", "offline/*.geojson", "offline/*.txt"],
    workbox: {
      globPatterns: ["**/*.{js,css,html,woff2}"],
      maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
      navigateFallback: `${basePath}index.html`,
      navigateFallbackAllowlist: [new RegExp(`^${escapedBasePath}`)],
      cleanupOutdatedCaches: true,
      clientsClaim: true,
      // Public assets include the bundled OSM regional basemap. Authenticated
      // responses stay in IndexedDB; external tile services are not prefetched.
      runtimeCaching: [],
    },
  })],
  server: {
    proxy: {
      "/api": {
        target: "http://api:8000",
        changeOrigin: true,
      },
    },
  },
});
