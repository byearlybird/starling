import path from "node:path";
import { readSettings } from "../settings";
import { createHttpServer } from "./http-server";
import { openStarling } from "./starling";

// Read first, so that a bad setting stops Starling before it makes any files.
const settings = readSettings(process.env);
const port = process.env.PORT || 3000;

const starling = openStarling(settings, process.env.DATA_DIRECTORY || "data");
createHttpServer(
  starling.answer,
  path.join(import.meta.dirname, "../dashboard"),
).listen(port, () => {
  console.log(`Starling is running at http://localhost:${port}`);
});
