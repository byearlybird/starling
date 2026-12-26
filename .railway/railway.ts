import {
  defineRailway,
  github,
  preserve,
  project,
  service,
  volume,
} from "railway/iac";

// Applied with `railway config apply`, not by pushing. Anything in the linked
// project that isn't declared here gets deleted, so give Sync its own project.
export default defineRailway(() => {
  // Spelled out as Railway created it, or the next apply would try to clear both.
  const data = volume("sync-data", {
    sizeMB: 5000,
    region: "us-east4-eqdc4a",
  });

  const sync = service("sync", {
    source: github("byearlybird/sync", { branch: "main" }),
    start: "bun run start",
    healthcheck: "/",
    // The app runs in /app and keeps its database in ./data.
    volumeMounts: { "/app/data": data },
    env: {
      // Set in Railway, so the password stays out of git.
      ADMIN_PASSWORD: preserve(),
      TRUST_PROXY: "x-real-ip",
    },
  });

  const demo = service("demo", {
    source: github("byearlybird/sync", { branch: "main" }),
    start: "bun run start:demo",
    healthcheck: "/",
    env: {
      BUN_PUBLIC_SYNC_URL: `https://${sync.env.RAILWAY_PUBLIC_DOMAIN}`,
    },
  });

  return project("sync", { resources: [sync, data, demo] });
});
