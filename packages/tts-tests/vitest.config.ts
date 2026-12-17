// Vitest in this folder runs the tests of this folder, with the config of the workspace root.
import { testsIn } from "../../vitest.config.ts";

export default testsIn(import.meta.dirname);
