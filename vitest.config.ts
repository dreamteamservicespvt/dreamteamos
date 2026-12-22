import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig({
  plugins: [react()],
  // Mirrors the build-time define in vite.config.ts. Without it the update checker sees no build
  // id, decides it is running in dev, and skips the very check under test.
  define: {
    __BUILD_ID__: JSON.stringify("test-build"),
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // Room for several such waits in one test (src/test/setup.ts): five seconds is all a busy computer gives one of them.
    testTimeout: 20_000,
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
