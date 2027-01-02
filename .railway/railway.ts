import {
  defineRailway,
  github,
  preserve,
  project,
  service,
  volume,
} from "railway/iac";

// Applied with `railway config apply`, not by pushing. Anything in the linked
// environment that isn't declared here gets deleted, but for domains, which this can't add
// (README.md). So give it its own project.
export default defineRailway(() => {
  const source = github("byearlybird/starling", {
    branch: "main",
    checkSuites: true,
  });

  // Spelled out as Railway created it, or the next apply would try to clear both.
  const demoData = volume("demo-data", {
    sizeMB: 5000,
    region: "us-east4-eqdc4a",
  });

  const demo = service("demo", {
    source,
    start: "bun run start:demo",
    healthcheck: "/",
    // It runs in /app, and keeps the data of its own Starling in ./data/demo.
    volumeMounts: { "/app/data/demo": demoData },
    env: {
      // Set in Railway, so the password stays out of git.
      ADMIN_PASSWORD: preserve(),
    },
  });

  return project("starling", { resources: [demo, demoData] });
});
