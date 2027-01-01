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
  // For both services, so that the demo isn't left calling an older Starling than it was built for.
  const source = github("byearlybird/starling", {
    branch: "main",
    checkSuites: true,
  });

  // Spelled out as Railway created it, or the next apply would try to clear both.
  const data = volume("starling-data", {
    sizeMB: 5000,
    region: "us-east4-eqdc4a",
  });

  const starling = service("starling", {
    source,
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "apps/starling/Dockerfile",
    },
    // The Dockerfile's CMD. Left out, Railway would keep the last start command it had.
    start: "bun --config=/app/bunfig.toml /app/apps/starling/src/index.ts",
    healthcheck: "/up",
    // The image runs in /storage and keeps its data in ./data.
    volumeMounts: { "/storage/data": data },
    env: {
      // Set in Railway, so the password stays out of git.
      ADMIN_PASSWORD: preserve(),
      TRUST_PROXY: "x-real-ip",
    },
  });

  const demo = service("demo", {
    source,
    start: "bun run start:demo",
    healthcheck: "/",
    env: {
      // In a string, Railway's variable becomes a reference that it resolves when it deploys.
      // eslint-disable-next-line @typescript-eslint/restrict-template-expressions, @typescript-eslint/no-base-to-string
      BUN_PUBLIC_STARLING_URL: `https://${starling.env.RAILWAY_PUBLIC_DOMAIN}`,
    },
  });

  return project("starling", { resources: [starling, data, demo] });
});
