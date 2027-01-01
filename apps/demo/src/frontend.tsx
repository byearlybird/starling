import { LucideProvider } from "lucide-react";
import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import "./index.css";
import { router } from "./router";

const elem = document.getElementById("root")!;
const app = (
  <StrictMode>
    <LucideProvider strokeWidth={1.5}>
      <router.Routes />
    </LucideProvider>
  </StrictMode>
);

// Keeps one React root across hot reloads: https://bun.com/docs/bundler/hot-reloading#import-meta-hot-data
type HotData = { root?: Root };
((import.meta.hot.data as HotData).root ??= createRoot(elem)).render(app);
