// The workspace entry: `aula` loads this module. The real videos (projects/), then the examples
// and test fixtures (examples/).
import projects from "./projects/index.ts";
import examples from "./examples/index.ts";

export default [...projects, ...examples];
