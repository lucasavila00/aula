// Only `vite preview` reads this file: the browser tests of web-tests serve their sites with it. `appType: "mpa"`
// answers an unknown path with 404, as a static host does. The build is scripts/build.ts.
import { defineConfig } from "vite";

export default defineConfig({ appType: "mpa" });
