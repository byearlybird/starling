// What cf would generate in .cloudflare/types, committed so that a fresh clone type-checks.
// vite.config.ts turns the generation off.

type Config = import("cf/config").UnwrapConfig<
  typeof import("../cloudflare.config").default
>;
type WorkerConfig = import("cf/config").UnwrapConfig<Config["worker"]>;
type ConfigEnv = import("cf/config").InferEnv<WorkerConfig>;

declare namespace Cloudflare {
  interface GlobalProps {
    mainModule: import("cf/config").InferMainModule<WorkerConfig>;
    durableNamespaces: import("cf/config").InferDurableNamespaces<WorkerConfig>;
  }
  interface Env extends ConfigEnv {}
}
interface Env extends Cloudflare.Env {}
