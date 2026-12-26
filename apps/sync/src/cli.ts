import { SETTING_NAMES } from "./settings";

const HELP = `Runs a Sync server for one app, from the app's own folder.

Usage: starling serve

It runs until you press Ctrl+C, and keeps users and their data in data/.
Settings are environment variables: ${SETTING_NAMES.join(", ")}.
Only ADMIN_PASSWORD, for the dashboard, is required.`;

try {
  const command = process.argv.slice(2).join(" ");
  switch (command) {
    case "serve":
      // The server starts as soon as it's imported.
      await import("./index");
      break;
    case "":
    case "help":
    case "--help":
    case "-h":
      console.log(HELP);
      break;
    default:
      throw new Error(`Unknown command "${command}"\n\n${HELP}`);
  }
} catch (error) {
  // Only the message, as an executable's stack trace prints its minified code.
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
