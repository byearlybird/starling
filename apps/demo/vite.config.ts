import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite-plus";

export default defineConfig(({ mode }) => {
  checkStarlingUrl(loadEnv(mode, import.meta.dirname).VITE_STARLING_URL);
  return {
    plugins: [react(), tailwindcss()],
    server: { port: 3001, strictPort: true },
  };
});

/** Without this, a bad URL would only show in the browser. */
function checkStarlingUrl(url: string | undefined): void {
  const isHttpUrl =
    url !== undefined && /^https?:\/\//.test(url) && URL.canParse(url);
  if (!isHttpUrl) {
    throw new Error(
      "Set VITE_STARLING_URL to Starling's public address, such as https://starling.example.com",
    );
  }
}
