// A WebAssembly module that the build of aula-cloud-worker bundles for a Cloudflare Worker: Wrangler
// compiles each `.wasm` file to a `WebAssembly.Module` (its CompiledWasm rule) from dist/generated/
// next to dist/worker.js.

declare module "*.wasm" {
  const module: unknown;
  export default module;
}
