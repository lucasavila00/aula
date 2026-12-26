//! `host.bundle`: the bundle of a repository, with Rolldown. It is split at each `import()`, so a page loads the
//! code of a chapter only when it plays (ADR 16).
//!
//! Rolldown gets each file from the plugin (`plugin`), which reads the files of the run and no other file
//! (`tree`). Its own file system is empty, and it looks for no `tsconfig.json`.

mod plugin;
mod tree;

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, Once};

use aula_diagnostic::{Diagnostic, Location};
use aula_site::CodeOutput;
use aula_site::bundle::{
    BundleGraph, BundleInput, BundlePart, ModuleImport, ModuleImports, OUTSIDE, RepositoryBundle,
    in_package,
};
use rolldown::plugin::Plugin;
use rolldown::{
    BundleFactory, BundleFactoryOptions, BundlerOptions, ChunkOptimizationOption,
    ExperimentalOptions, InputItem, OutputFormat, Platform, ResolveOptions, SourceMapType,
    TsConfig,
};
use rolldown_common::{Output, SourceMapPathTransform};
use rolldown_fs::MemoryFileSystem;
use rolldown_resolver::Resolver;

use crate::Files;
use crate::host::Failure;
use crate::imports::How;
use plugin::{Reads, TreePlugin, lock};
use tree::Tree;

/// The start of the name of a source in a source map, before its path.
const SOURCE: &str = "tree:";

/// The source map of a file with no code of a module.
const NO_MAP: &str = r#"{"version":3,"sources":[],"names":[],"mappings":""}"#;

/// The code of an error that has no code of its own.
const ERROR: &str = "bundle-error";

/// The most threads of the bundler: those that load the modules, and those of rayon.
const THREADS: u32 = 4;

/// Gives the thread pool of rayon, which Rolldown uses, `threads` threads: one time for the process. Its default is a
/// thread for each hardware thread. Each one uses processor time to look for work, and a repository has little work.
fn start_rayon(threads: usize) {
    static START: Once = Once::new();
    START.call_once(|| {
        let made = rayon::ThreadPoolBuilder::new().num_threads(threads).build_global();
        made.expect("only aula makes the thread pool of rayon");
    });
}

/// The path in the tree of a module of Rolldown: `/<path>`. A module of Rolldown itself has none.
fn path_of(id: &str) -> Option<&str> {
    id.strip_prefix('/')
}

/// Bundles the repository `input`, with the files `files`, on at most `cores` threads. `Err` in the result has
/// the errors of the code of the person.
///
/// When a module does not build, it bundles one more time with that module a module that throws its error: a
/// lazy part with an error is then an error of that part only. An error in a module that loads with the
/// entry, or with no module, stays an error of the bundle. So does an import that leaves the folder of
/// `aula.json`: it is an error of the repository, one time for each import.
pub fn bundle(
    files: Arc<dyn Files>,
    input: &BundleInput,
    cores: u32,
) -> Result<Result<RepositoryBundle, Vec<Diagnostic>>, Failure> {
    let threads = cores.clamp(1, THREADS) as usize;
    start_rayon(threads);
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(threads)
        .build()
        .map_err(|error| Failure::from(format!("the bundler does not start: {error}")))?;
    let tree = Arc::new(Tree::new(files, input));
    let once = |broken| runtime.block_on(build(&tree, input, broken));
    let errors = match once(BTreeMap::new()) {
        Ok(built) => return written(built, input).map(Ok),
        Err(errors) => errors,
    };
    if errors.iter().any(|one| one.code.as_deref() == Some(OUTSIDE)) {
        return Ok(Err(errors));
    }
    let mut broken = BTreeMap::new();
    for one in &errors {
        let Some(at) = &one.location else { return Ok(Err(errors)) };
        broken.entry(at.file.clone()).or_insert_with(|| one.clone());
    }
    let built = match once(broken) {
        Ok(built) => built,
        Err(errors) => return Ok(Err(errors)),
    };
    let mut done = written(built, input)?;
    let with_entry = &done.graph.parts[0].loads;
    let stops = |one: &Diagnostic| {
        one.location.as_ref().is_some_and(|at| with_entry.binary_search(&at.file).is_ok())
    };
    if errors.iter().any(stops) {
        return Ok(Err(errors.iter().filter(|one| stops(one)).cloned().collect()));
    }
    done.broken = errors;
    Ok(Ok(done))
}

/// The output of Rolldown, and what the plugin read.
struct Built {
    output: Vec<Output>,
    reads: Reads,
}

/// Runs Rolldown one time, with each module of `broken` a module that throws its error.
async fn build(
    tree: &Arc<Tree>,
    input: &BundleInput,
    broken: BTreeMap<String, Diagnostic>,
) -> Result<Built, Vec<Diagnostic>> {
    let plugin = TreePlugin::new(Arc::clone(tree), broken);
    let reads = plugin.reads();
    let options = BundlerOptions {
        input: Some(vec![InputItem { name: None, import: format!("/{}", input.entry) }]),
        cwd: Some(PathBuf::from("/")),
        dir: Some("/".to_owned()),
        platform: Some(Platform::Browser),
        format: Some(OutputFormat::Esm),
        // `aula_site` finds the hash of 8 characters in the name.
        entry_filenames: Some("[name]-[hash].js".to_owned().into()),
        chunk_filenames: Some("[name]-[hash].js".to_owned().into()),
        sourcemap: Some(SourceMapType::File),
        sourcemap_exclude_sources: Some(true),
        sourcemap_path_transform: Some(SourceMapPathTransform::new(Arc::new(|sources, _| {
            let named = sources.into_iter().map(|one| format!("{SOURCE}{one}")).collect();
            Box::pin(async { Ok(named) })
        }))),
        // The default is to look for a file.
        tsconfig: Some(TsConfig::Auto(false)),
        experimental: Some(ExperimentalOptions {
            // The default puts the code that two lazy parts share into the file of one of them, and the
            // other one then loads that part.
            chunk_optimization: Some(ChunkOptimizationOption::Bool(false)),
            ..Default::default()
        }),
        ..Default::default()
    };
    let nothing = MemoryFileSystem::default();
    let resolver = Resolver::new(
        nothing.clone(),
        PathBuf::from("/"),
        Platform::Browser,
        &TsConfig::Auto(false),
        ResolveOptions::default(),
    );
    let factory = BundleFactory::new(BundleFactoryOptions {
        bundler_options: options,
        plugins: vec![Plugin::new_shared(plugin)],
        session: None,
        disable_tracing_setup: true,
    });
    let result = match factory {
        Ok(mut factory) => {
            factory.create_bundle_with_fs(nothing, Arc::new(resolver)).generate().await
        }
        Err(errors) => Err(errors),
    };
    let reads = lock(&reads).clone();
    let mut errors = reads.errors();
    match result {
        Ok(output) if errors.is_empty() => return Ok(Built { output: output.assets, reads }),
        Ok(_) => {}
        Err(found) => errors.extend(found.iter().map(|one| {
            let shown = one.to_diagnostic();
            let id = one.id();
            let place = shown.get_primary_location().zip(id.as_deref().and_then(path_of));
            let place = place
                .map(|((_, line, col, _), file)| Location::new(file, line as u32, col as u32 + 1));
            Diagnostic::error(one.to_string()).code(ERROR).at_opt(place)
        })),
    }
    errors.sort_by(|a, b| a.location.cmp(&b.location));
    Err(errors)
}

/// The bundle that Rolldown built.
fn written(
    Built { output, reads }: Built,
    input: &BundleInput,
) -> Result<RepositoryBundle, Failure> {
    let mut maps = HashMap::new();
    let mut chunks = Vec::new();
    for one in &output {
        match one {
            Output::Chunk(chunk) => chunks.push(chunk),
            Output::Asset(asset) => {
                maps.insert(&*asset.filename, String::from_utf8_lossy(asset.source.as_bytes()));
            }
        }
    }
    let names: HashSet<&str> = chunks.iter().map(|chunk| &*chunk.filename).collect();
    let mut entry = None;
    let mut files = Vec::new();
    for chunk in &chunks {
        let module = chunk.facade_module_id.as_ref().and_then(|id| path_of(id));
        if chunk.is_entry && module == Some(&input.entry) {
            entry = Some(chunk.filename.to_string());
        }
        files.push(CodeOutput {
            path: chunk.filename.to_string(),
            module: module.filter(|_| !chunk.is_entry).map(str::to_owned),
            imports: chunk
                .imports
                .iter()
                .filter(|name| names.contains(&***name))
                .map(ToString::to_string)
                .collect(),
            inputs: chunk
                .module_ids
                .iter()
                .filter_map(|id| path_of(id))
                .map(str::to_owned)
                .collect(),
            code: chunk.code.clone(),
            map: maps
                .remove(&*format!("{}.map", chunk.filename))
                .map_or_else(|| NO_MAP.to_owned(), std::borrow::Cow::into_owned),
        });
    }
    let entry = entry.ok_or_else(|| Failure::from("the bundler gave no entry file".to_owned()))?;
    Ok(RepositoryBundle {
        graph: graph(&files, &entry, &reads),
        lazy: reads.targets(How::Lazy),
        found: reads.found(),
        inputs: reads.inputs(),
        entry,
        files,
        broken: Vec::new(),
    })
}

/// What the bundle loads.
fn graph(files: &[CodeOutput], entry: &str, reads: &Reads) -> BundleGraph {
    let by_path: HashMap<&str, &CodeOutput> =
        files.iter().map(|file| (file.path.as_str(), file)).collect();
    let loads = |file: &str| {
        let mut seen = HashSet::from([file]);
        let mut waiting = vec![file];
        let mut found = BTreeSet::new();
        while let Some(file) = waiting.pop().and_then(|path| by_path.get(path)) {
            found.extend(file.inputs.iter().cloned());
            waiting
                .extend(file.imports.iter().map(String::as_str).filter(|path| seen.insert(path)));
        }
        found.into_iter().collect()
    };
    let lazy = files.iter().filter(|file| file.module.is_some());
    BundleGraph {
        parts: std::iter::once(BundlePart { module: None, loads: loads(entry) })
            .chain(
                lazy.map(|file| BundlePart {
                    module: file.module.clone(),
                    loads: loads(&file.path),
                }),
            )
            .collect(),
        imports: reads
            .modules()
            .map(|(module, statements)| ModuleImports {
                module: module.to_owned(),
                package_module: in_package(module),
                imports: statements
                    .filter(|(how, _, _)| *how == How::Import)
                    .map(|(_, module, place)| ModuleImport { module: module.to_owned(), place })
                    .collect(),
            })
            .collect(),
    }
}
