//! `host.site`: the functions of `aula-site` that only the program uses. JavaScript gives the arguments of a
//! function and gets its value as JSON. `Site` of packages/aula-project/src/site.ts lists the functions, with
//! the types that `aula-site` gives to TypeScript.

use std::path::Path;
use std::sync::Arc;

use aula_site::{aula_json, bundle, catalog, out, repository};
use serde::Serialize;
use serde::de::DeserializeOwned;

use crate::Files;
use crate::host::{Args, Either, Failure, Return, Scope, from_json, look, read};
use crate::run::{State, string};
use crate::web::{IN_HEAP, method, throw_type};

/// Makes `host.site`.
pub fn object<'s>(scope: &mut v8::PinScope<'s, '_>) -> v8::Local<'s, v8::Object> {
    let site = v8::Object::new(scope);
    method(scope, site, "aulaJson", aula_json);
    method(scope, site, "planRepository", plan_repository);
    method(scope, site, "runVoice", run_voice);
    method(scope, site, "notOnCloud", not_on_cloud);
    method(scope, site, "unspoken", unspoken);
    method(scope, site, "outsideImports", outside_imports);
    method(scope, site, "linkBundle", link_bundle);
    method(scope, site, "siteFiles", site_files);
    method(scope, site, "siteOut", site_out);
    method(scope, site, "earlierFiles", earlier_files);
    method(scope, site, "siteLine", site_line);
    site
}

/// The first `count` arguments of the function `name`, as a tuple. `None`: V8 has the exception.
fn arguments<T: DeserializeOwned>(
    scope: Scope<'_, '_, '_>,
    args: &Args<'_>,
    count: i32,
    name: &str,
) -> Option<T> {
    let all: Vec<v8::Local<'_, v8::Value>> = (0..count).map(|i| args.get(i)).collect();
    let all = v8::Array::new_with_elements(scope, &all);
    from_json(scope, all.into(), name)
}

/// Gives `value` to JavaScript.
fn answer(scope: Scope<'_, '_, '_>, mut given: Return<'_>, value: &impl Serialize) {
    match serde_json::to_string(value) {
        Ok(json) => {
            let json = string(scope, &json);
            // Without a value, V8 has the exception.
            if let Some(value) = v8::json::parse(scope, json) {
                given.set(value);
            }
        }
        Err(error) => throw_type(scope, &error.to_string()),
    }
}

/// `aulaJson(shown, text)`: the fields of the file, or its first problem.
fn aula_json(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some((shown, text)) =
        arguments::<(String, Option<String>)>(scope, &args, 2, "site.aulaJson")
    else {
        return;
    };
    answer(scope, given, &Either::from(aula_json::read(&shown, text.as_deref())));
}

/// `planRepository(input)`: the plan.
fn plan_repository(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let input = arguments::<(repository::RepositoryInput,)>(scope, &args, 1, "site.planRepository");
    let Some((input,)) = input else { return };
    answer(scope, given, &repository::plan(&input));
}

/// `runVoice(given, recommended, language, hosted)`: the id of the voice and its notice, or why it cannot
/// speak.
fn run_voice(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    type Input = (Option<String>, String, catalog::NarrationLanguage, bool);
    let input = arguments::<Input>(scope, &args, 4, "site.runVoice");
    let Some((chosen, recommended, language, hosted)) = input else { return };
    let voice = catalog::run_voice(chosen.as_deref(), &recommended, language, hosted);
    answer(scope, given, &Either::from(voice));
}

/// `notOnCloud(video, prebuiltVoices, language)`: the error of the first prebuilt voice that aula-cloud does
/// not make, or null.
fn not_on_cloud(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    type Input = (String, Vec<String>, catalog::NarrationLanguage);
    let input = arguments::<Input>(scope, &args, 3, "site.notOnCloud");
    let Some((video, voices, language)) = input else { return };
    answer(scope, given, &catalog::not_on_cloud(&video, &voices, language));
}

/// `unspoken(prebuiltVoices, language)`: the error of the first prebuilt voice that the engine does not speak,
/// or null.
fn unspoken(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    type Input = (Vec<String>, catalog::NarrationLanguage);
    let input = arguments::<Input>(scope, &args, 2, "site.unspoken");
    let Some((voices, language)) = input else { return };
    answer(scope, given, &catalog::unspoken(&voices, language));
}

/// `outsideImports(folder, module, specifiers)`: for each import of the module, the error of a path that leaves
/// the folder of `aula.json`, or null.
fn outside_imports(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    type Input = (String, String, Vec<String>);
    let input = arguments::<Input>(scope, &args, 3, "site.outsideImports");
    let Some((folder, module, specifiers)) = input else { return };
    let problems: Vec<_> =
        specifiers.iter().map(|one| bundle::outside_import(&folder, &module, one)).collect();
    answer(scope, given, &problems);
}

/// `linkBundle(code, player)`: the linked code.
fn link_bundle(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let input = arguments::<(String, Vec<(String, String)>)>(scope, &args, 2, "site.linkBundle");
    let Some((code, player)) = input else { return };
    given.set(string(scope, &aula_site::link_bundle(&code, &player)).into());
}

/// The array `[path, bytes][]`.
fn media(
    scope: Scope<'_, '_, '_>,
    files: v8::Local<'_, v8::Value>,
) -> Option<Vec<(String, Vec<u8>)>> {
    let files = v8::Local::<v8::Array>::try_from(files).ok()?;
    (0..files.length())
        .map(|i| {
            let file = v8::Local::<v8::Array>::try_from(files.get_index(scope, i)?).ok()?;
            let path = file.get_index(scope, 0)?.to_rust_string_lossy(scope);
            let bytes = v8::Local::<v8::Uint8Array>::try_from(file.get_index(scope, 1)?).ok()?;
            Some((path, bytes.get_contents(&mut [0; IN_HEAP]).to_vec()))
        })
        .collect()
}

/// `siteFiles(videos, source, page, pageFiles, options, media)`: the files of the site, or why it has none.
fn site_files(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    type Input = (
        Vec<aula_site::SiteSourceVideo>,
        aula_site::SiteSource,
        String,
        Vec<String>,
        aula_site::SiteFilesOptions,
    );
    let input = arguments::<Input>(scope, &args, 5, "site.siteFiles");
    let Some((videos, source, page, page_files, mut options)) = input else { return };
    let Some(media) = media(scope, args.get(5)) else {
        return throw_type(scope, "site.siteFiles: give the path and the Uint8Array of each file");
    };
    options.code.media = media;
    let files = aula_site::site_files(&videos, &source, &page, &page_files, &options);
    answer(scope, given, &Either::from(files));
}

/// `siteOut(repository, out)`: nothing, or why the site cannot be in `out`.
fn site_out(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let input = arguments::<(String, String)>(scope, &args, 2, "site.siteOut");
    let Some((repository, folder)) = input else { return };
    answer(scope, given, &Either::from(out::site_out(&repository, &folder)));
}

/// The files of the run, for `earlier_files`. A path where nothing is gives `None`.
struct Earlier(Arc<dyn Files>);

impl Earlier {
    fn is_there(&self, path: &str) -> Result<bool, String> {
        look(&*self.0, Path::new(path), true)
            .map(|found| found.is_some())
            .map_err(|error| Failure::of_file(&error, &format!("stat '{path}'")).message)
    }
}

impl out::Folder for Earlier {
    fn list(&self, folder: &str) -> Result<Option<Vec<String>>, String> {
        if !self.is_there(folder)? {
            return Ok(None);
        }
        match self.0.list(Path::new(folder)) {
            Ok(entries) => Ok(Some(entries.into_iter().map(|(name, _)| name).collect())),
            Err(error) => Err(Failure::of_file(&error, &format!("scandir '{folder}'")).message),
        }
    }

    fn read(&self, path: &str) -> Result<Option<Vec<u8>>, String> {
        if !self.is_there(path)? {
            return Ok(None);
        }
        read(&*self.0, path).map(Some).map_err(|failure| failure.message)
    }
}

/// `earlierFiles(out)`: what an earlier site has in `out`, or why it cannot be read.
fn earlier_files(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let input = arguments::<(String,)>(scope, &args, 1, "site.earlierFiles");
    let Some((folder,)) = input else { return };
    let files = Earlier(Arc::clone(&State::of(scope).files));
    answer(scope, given, &Either::from(out::earlier_files_in(&files, &folder)));
}

/// `siteLine(repository, out, videos, files, bytes)`: the line.
fn site_line(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let input = arguments::<(String, String, usize, usize, u64)>(scope, &args, 5, "site.siteLine");
    let Some((root, folder, videos, files, bytes)) = input else { return };
    given.set(string(scope, &out::site_line(&root, &folder, videos, files, bytes)).into());
}
