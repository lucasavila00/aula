//! Prints the types of the check as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/check.ts` of packages/aula-engine.

use aula_check::modules::{PlacedVideo, RepositoryFacts};
use aula_check::steps::{
    BuildCheck, ListedProject, LoadedVideo, ProjectChecked, ProjectStep, RuleFindings,
};
use aula_check::targets::{PreviewJob, PreviewTargetPlan, VideoRun};
use aula_check::types::{ChapterDrawn, CheckEnd, PreviewCheck, PreviewTiming};
use aula_typescript::File;

fn main() {
    let mut file = File::default();
    file.add::<VideoRun>();
    file.add::<PreviewTargetPlan>();
    file.add::<PreviewJob>();
    file.add::<PlacedVideo>();
    file.add::<RepositoryFacts>();
    file.add::<ProjectStep<'static>>();
    file.add::<ListedProject>();
    file.add::<LoadedVideo>();
    file.add::<RuleFindings>();
    file.add::<ChapterDrawn>();
    file.add::<BuildCheck>();
    file.add::<ProjectChecked>();
    file.add::<CheckEnd>();
    file.add::<PreviewCheck>();
    file.add::<PreviewTiming>();
    let imports = "\nimport type { Finding } from \"./contract.ts\";
import type { CheckedChapters, VideoText } from \"./narration.ts\";
import type { Diagnostic, Location } from \"./interfaces/aula-engine-types.js\";
import type { Narration } from \"./interfaces/aula-engine-engine.js\";\n";
    print!("{}", file.text("aula-check", imports));
}
