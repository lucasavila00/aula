//! Prints the types of a site as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/site.ts` of
//! packages/aula-engine.

use aula_site::aula_json::AulaJsonFields;
use aula_site::bundle::{BundleInput, RepositoryBundle, TypesBundle, TypesInput};
use aula_site::link_id::LinkedVideo;
use aula_site::render::{Clip, Pictures, Ran};
use aula_site::repository::{RepositoryInput, RepositoryPlan};
use aula_site::{
    BundleManifest, PageData, SiteFiles, SiteFilesOptions, SiteList, SiteRemoval, SiteSource,
    SiteSourceVideo,
};
use aula_typescript::File;

fn main() {
    let mut file = File::default();
    file.add::<BundleManifest>();
    file.add::<PageData>();
    file.add::<AulaJsonFields>();
    file.add::<LinkedVideo>();
    file.add::<RepositoryInput>();
    file.add::<RepositoryPlan>();
    file.add::<SiteSourceVideo>();
    file.add::<SiteSource>();
    file.add::<SiteFilesOptions>();
    file.add::<SiteFiles>();
    file.add::<SiteList>();
    file.add::<SiteRemoval>();
    file.add::<Pictures>();
    file.add::<Clip>();
    file.add::<Ran>();
    file.add::<BundleInput>();
    file.add::<RepositoryBundle>();
    file.add::<TypesInput>();
    file.add::<TypesBundle>();
    // These have their TypeScript types from the WIT file of the engine.
    let imports = "\nimport type { Diagnostic } from \"./interfaces/aula-engine-types.js\";\n\
                   import type { BundleGraph } from \"./interfaces/exports/aula-engine-engine.js\";\n";
    print!("{}", file.text("aula-site", imports));
}
