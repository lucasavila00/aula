//! Prints the types of a project and of its check as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/check.ts` of packages/aula-engine.

use aula_check::project::ProjectFacts;
use aula_check::project_rules::project::RunProject;
use aula_check::sheets::PreviewDrawn;
use aula_check::steps::{
    ChapterRead, ChapterStep, DrawingAnswer, ListedVideo, LoadedVideo, ProjectStep, RuleFindings,
    SceneDrawn,
};
use aula_check::types::ChapterDrawn;
use aula_contract::typescript::File;

fn main() {
    let mut file = File::default();
    file.add::<RunProject>();
    file.add::<ProjectFacts>();
    file.add::<ProjectStep<'static>>();
    file.add::<ChapterStep>();
    file.add::<ChapterRead>();
    file.add::<ListedVideo>();
    file.add::<LoadedVideo>();
    file.add::<DrawingAnswer>();
    file.add::<RuleFindings>();
    file.add::<ChapterDrawn>();
    file.add::<PreviewDrawn>();
    file.add::<SceneDrawn>();
    let imports = "\nimport type { VideoText } from \"./narration.ts\";
import type { ChapterText, Diagnostic, Location, NarrationLanguage } from \"./interfaces/aula-engine-types.js\";
import type { DrawnTimeline, Narration, Pace } from \"./interfaces/aula-engine-engine.js\";

/** The timeline of a drawn chapter as JSON, which has no typed array. */
type TimelineJson = Omit<DrawnTimeline, \"moves\"> & { moves: ReadonlyArray<number> };\n";
    print!("{}", file.text("aula-check", imports));
}
