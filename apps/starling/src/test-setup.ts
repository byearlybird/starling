import { vi } from "vite-plus/test";

// StarlingDB reads its WebAssembly with node:fs where there is one, but there's no disk here. The
// Worker has loaded it already.
vi.spyOn(process, "getBuiltinModule").mockReturnValue(undefined);
