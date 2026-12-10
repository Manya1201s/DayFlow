import { defineConfig } from "@playwright/test";

const PORT = 3100;
// The built app, with a throwaway database. Run `npm run build` first.
const dataDir = "test-results/e2e-data";

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  outputDir: "test-results/output",
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: process.env.E2E_CHANNEL || "msedge", // an installed browser; nothing to download
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: `node -e "require('fs').rmSync('${dataDir}',{recursive:true,force:true})" && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      APP_URL: `http://localhost:${PORT}`,
      DAYFLOW_DATA_DIR: dataDir,
      DAYFLOW_ALLOW_LOCAL_MODE: "1",
      LOCAL_REQUIRE_EMAIL_VERIFICATION: "1",
      OPENAI_API_KEY: "",
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
      DATABASE_URL: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
