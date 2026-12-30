// Runs the tests in page.ts on real files in Chromium. Named without `.test`, so that a plain
// `bun test` needs no browser: `bun run test:browser`.
import { serve } from "bun";
import { afterAll, test } from "bun:test";
import { chromium } from "playwright";
import { bundleWorkers } from "../src/bundle-workers";
import index from "./index.html";

const { outputs } = await bundleWorkers({
  entrypoints: [`${import.meta.dir}/database.worker.ts`],
  isDevelopment: false,
});
const server = serve({
  port: 0,
  routes: {
    "/": index,
    "/workers/:name": ({ params }) => {
      const file = outputs.find(({ path }) => path === `./${params.name}`);
      return file ? new Response(file) : new Response(null, { status: 404 });
    },
  },
});
const browser = await chromium.launch();
afterAll(async () => {
  await browser.close();
  await server.stop(true);
});

const page = await browser.newPage();
page.on("pageerror", (error) => console.error(error));
await page.goto(server.url.href);
await page.waitForFunction("window.tests");

for (const name of await page.evaluate<string[]>("Object.keys(tests)")) {
  test(name, () => page.evaluate(`tests[${JSON.stringify(name)}]()`), 10_000);
}
