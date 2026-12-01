// WebGPU in this browser: the page asks before it lists Kokoro on WebGPU, and the worker asks
// before it downloads the model.

/** True when `navigator` (the page's or a worker's) gives a WebGPU adapter. */
export async function hasWebGPU(navigator: object): Promise<boolean> {
  const gpu: unknown = Reflect.get(navigator, "gpu");
  const request: unknown = typeof gpu === "object" && gpu !== null ? Reflect.get(gpu, "requestAdapter") : undefined;
  if (typeof request !== "function") return false;
  const adapter: unknown = await Reflect.apply(request, gpu, []);
  return typeof adapter === "object" && adapter !== null;
}
