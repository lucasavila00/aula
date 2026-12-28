//! The modules of V8, by their URL. The modules of the program are in memory. Those of the project come from its loader
//! (`load`). The packages that aula provides to the project are values of the program.

use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::num::NonZero;
use std::path::Path;

use aula_diagnostic::Diagnostic;
use aula_site::project::ENTRY;
use url::Url;
use v8::script_compiler::{CachedData, CompileOptions, NoCacheReason, Source, compile_module2};

use crate::Module;
use crate::host::{Failure, set};
use crate::imports::Attributes;
use crate::load::{Named, TREE, module_error};
use crate::run::{State, string};
use crate::types::questions::asked;

/// The start of the URL of a package that aula provides, before its name.
const PROVIDED: &str = "aula-provided:";

/// The modules of a run.
pub struct Modules {
    given: HashMap<String, Module>,
    loaded: HashMap<String, v8::Global<v8::Module>>,
    /// The URL of the module with the commands.
    entry: String,
    /// The URL of each loaded module, by the id of its script.
    urls: HashMap<i32, String>,
    /// The URLs of the modules that an `import()` gave, by the hash of their exports. Two can have one hash.
    lazy: HashMap<NonZero<i32>, HashSet<String>>,
}

impl Modules {
    pub fn new(given: &BTreeMap<String, Module>, entry: &str) -> Self {
        Self {
            given: given.iter().map(|(name, module)| (url_of(name), module.clone())).collect(),
            loaded: HashMap::new(),
            entry: url_of(entry),
            urls: HashMap::new(),
            lazy: HashMap::new(),
        }
    }

    /// The absolute path of `path`, which starts at the folder of the module with the commands.
    pub fn next_to_entry(&self, path: &str) -> String {
        let url = Url::parse(&self.entry).and_then(|entry| entry.join(path));
        url.map_or_else(|_| path.to_owned(), |url| url.path().to_owned())
    }
}

/// The URL of the module `name` of the caller.
pub fn url_of(name: &str) -> String {
    let path = Path::new("/").join(name);
    Url::from_file_path(path).map_or_else(|()| name.to_owned(), String::from)
}

/// The URL that `specifier` names in the module `referrer`. A name that is no URL stays: no module
/// has it.
fn resolve(specifier: &str, referrer: &str) -> String {
    let relative = ["./", "../", "/"].iter().any(|start| specifier.starts_with(start));
    let url = if relative {
        Url::parse(referrer).and_then(|base| base.join(specifier))
    } else {
        Url::parse(specifier)
    };
    url.map_or_else(|_| specifier.to_owned(), String::from)
}

/// The URL that `specifier` names in the module `referrer`, which can be one of the project. `call` is the attributes of
/// an `import()`. `None`: V8 has the exception.
fn named(
    scope: &mut v8::PinScope<'_, '_>,
    specifier: &str,
    referrer: &str,
    call: Option<Attributes>,
) -> Option<String> {
    let project = State::of(scope).project.get().cloned();
    let Some((project, importer)) = project.zip(referrer.strip_prefix(TREE)) else {
        return Some(resolve(specifier, referrer));
    };
    let found = match call {
        Some(with) => project.loader.resolve_call(importer, specifier, with),
        None => project.loader.resolve(importer, specifier),
    };
    match found {
        Ok(Named::File(path)) => Some(format!("{TREE}{path}")),
        Ok(Named::Provided) => Some(format!("{PROVIDED}{specifier}")),
        Err(problem) => {
            throw(scope, problem);
            None
        }
    }
}

/// Throws an error with the diagnostic `problem`, which the code reads (`diagnosticOf` of `aula-engine`).
fn throw(scope: &mut v8::PinScope<'_, '_>, problem: Diagnostic) {
    let problem = match State::of(scope).project.get() {
        Some(project) => project.named(problem),
        None => problem,
    };
    let message = string(scope, &problem.message);
    let error = v8::Exception::error(scope, message);
    let json = serde_json::to_string(&problem).expect("a diagnostic is JSON");
    let json = string(scope, &json);
    if let Some(value) = v8::json::parse(scope, json) {
        set(scope, error.cast(), "diagnostic", value);
    }
    scope.throw_exception(error);
}

/// Gives the error that `call` throws its place in the file, when V8 has the place in the code of a module of the
/// project.
fn placed<'s, T>(
    scope: &mut v8::PinScope<'s, '_>,
    call: impl FnOnce(&mut v8::PinScope<'s, '_>) -> Option<T>,
) -> Option<T> {
    v8::tc_scope!(let tc, scope);
    let made = call(tc);
    if made.is_some() {
        return made;
    }
    if let Some(problem) = problem_of(tc.exception(), tc.message(), tc) {
        tc.reset();
        throw(tc, problem);
    }
    tc.rethrow();
    None
}

/// The problem of the exception `error` with the message `message`, at its place in the file of the project.
fn problem_of(
    error: Option<v8::Local<'_, v8::Value>>,
    message: Option<v8::Local<'_, v8::Message>>,
    scope: &mut v8::PinScope<'_, '_>,
) -> Option<Diagnostic> {
    let message = message?;
    let url = message.get_script_resource_name(scope)?.to_rust_string_lossy(scope);
    let path = url.strip_prefix(TREE)?;
    let line = u32::try_from(message.get_line_number(scope)?).ok()?;
    let col = u32::try_from(message.get_start_column()).ok()? + 1;
    let place = State::of(scope).project.get()?.loader.original(path, (line, col));
    let key = string(scope, "message").into();
    let text = error?.to_object(scope)?.get(scope, key)?.to_rust_string_lossy(scope);
    Some(module_error(text, path, place))
}

fn throw_missing(scope: &v8::PinScope<'_, '_>, url: &str, referrer: Option<&str>) {
    let by = referrer.map_or_else(String::new, |referrer| format!(", which {referrer} imports"));
    let message = string(scope, &format!("there is no module {url}{by}"));
    scope.throw_exception(v8::Exception::error(scope, message));
}

fn origin<'s>(scope: &v8::PinScope<'s, '_>, url: &str) -> v8::ScriptOrigin<'s> {
    let name = string(scope, url).into();
    v8::ScriptOrigin::new(scope, name, 0, 0, false, -1, None, false, false, true, None)
}

/// Compiles the module `url`. `None`: V8 has the exception.
pub fn compile_text<'s>(
    scope: &v8::PinScope<'s, '_>,
    url: &str,
    text: v8::Local<'s, v8::String>,
    options: CompileOptions,
) -> Option<v8::Local<'s, v8::Module>> {
    let mut source = Source::new(text, Some(&origin(scope, url)));
    compile_module2(scope, &mut source, options, NoCacheReason::NoReason)
}

/// The module `url` from its code (`crate::compile`). `None`: V8 has the exception. Code that V8 refuses is an error of
/// the build of the program: with no error, V8 compiles the text, and the program is only slower.
fn load_code<'s>(
    scope: &v8::PinScope<'s, '_>,
    url: &str,
    text: v8::Local<'s, v8::String>,
    code: &[u8],
) -> Option<v8::Local<'s, v8::Module>> {
    let code = CachedData::new(code);
    let mut source = Source::new_with_cached_data(text, Some(&origin(scope, url)), code);
    let options = CompileOptions::ConsumeCodeCache;
    let module = compile_module2(scope, &mut source, options, NoCacheReason::NoReason)?;
    if source.get_cached_data().is_none_or(CachedData::rejected) {
        let message = string(scope, &format!("V8 refuses the compiled code of {url}"));
        scope.throw_exception(v8::Exception::error(scope, message));
        return None;
    }
    Some(module)
}

/// The text of a module of the program. V8 reads a text of ASCII in place when it lives as long as the process
/// (`Cow::Borrowed` of `'static`). It copies each other text.
fn source_text<'s>(
    scope: &v8::PinScope<'s, '_>,
    text: Cow<'static, str>,
) -> v8::Local<'s, v8::String> {
    match text {
        Cow::Borrowed(text) if text.is_ascii() => {
            v8::String::new_external_onebyte_static(scope, text.as_bytes())
                .unwrap_or_else(|| v8::String::empty(scope))
        }
        text => string(scope, &text),
    }
}

/// The text of the module `url`: that of a package that aula provides, or that of the project. `by` is the module that
/// imports it, and the name in its import. `None`: V8 has the exception.
fn text_of_module<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    url: &str,
    by: Option<(&str, &str)>,
) -> Option<v8::Local<'s, v8::String>> {
    if let Some(name) = url.strip_prefix(PROVIDED) {
        let text = provided_text(scope, name)?;
        return Some(string(scope, &text));
    }
    let project = State::of(scope).project.get().cloned();
    let Some((project, path)) = project.zip(url.strip_prefix(TREE)) else {
        throw_missing(scope, url, by.map(|(referrer, _)| referrer));
        return None;
    };
    let loader = &project.loader;
    let node = loader.load(path);
    // V8 gets no module that has a wrong import.
    let module = node.module.as_ref().map_err(Clone::clone);
    let problem = match module.and_then(|module| loader.check_imports(path).map(|()| module)) {
        Ok(module) => return Some(string(scope, &module.code)),
        Err(problem) => problem,
    };
    let importer = by.and_then(|(referrer, name)| Some((referrer.strip_prefix(TREE)?, name)));
    let problem = match importer {
        Some((importer, name)) => loader.at_import(problem, importer, name),
        None => problem,
    };
    throw(scope, problem);
    None
}

/// The export `provided` of the module with the commands: the exports of each package that aula provides, by its name.
fn provided_packages<'s>(
    scope: &mut v8::PinScope<'s, '_>,
) -> Option<(String, v8::Local<'s, v8::Object>)> {
    let Modules { entry, loaded, .. } = &State::of(scope).modules;
    let (entry, module) = (entry.clone(), loaded.get(entry)?.clone());
    let exports = v8::Local::new(scope, module).get_module_namespace().cast::<v8::Object>();
    let key = string(scope, "provided").into();
    Some((entry, exports.get(scope, key)?.try_cast().ok()?))
}

/// The names of the properties of `object`.
fn names_of(scope: &mut v8::PinScope<'_, '_>, object: v8::Local<'_, v8::Object>) -> Vec<String> {
    let Some(names) = object.get_own_property_names(scope, v8::GetPropertyNamesArgs::default())
    else {
        return Vec::new();
    };
    let names = (0..names.length()).filter_map(|i| names.get_index(scope, i));
    names.map(|name| name.to_rust_string_lossy(scope)).collect()
}

/// The names of the packages that aula provides to the project.
pub fn provided(scope: &mut v8::PinScope<'_, '_>) -> Result<Vec<String>, Failure> {
    let packages = provided_packages(scope).map(|(_, packages)| names_of(scope, packages));
    packages.ok_or_else(|| "the program exports no provided packages".to_owned().into())
}

/// The text of the module of the provided package `name`: its exports are values of the module with the commands, so the
/// project and the commands have one engine.
fn provided_text(scope: &mut v8::PinScope<'_, '_>, name: &str) -> Option<String> {
    let (entry, packages) = provided_packages(scope)?;
    let key = string(scope, name).into();
    let exports = packages.get(scope, key)?.try_cast().ok()?;
    let exports: String = names_of(scope, exports)
        .iter()
        .map(|one| format!("export const {one} = from.{one};\n"))
        .collect();
    Some(format!(
        "import {{ provided }} from {entry:?};\nconst from = provided[{name:?}];\n{exports}"
    ))
}

/// The module `url`, compiled one time. `by` is that of `text_of_module`. `None`: V8 has the exception.
fn compile(
    scope: &mut v8::PinScope<'_, '_>,
    url: &str,
    by: Option<(&str, &str)>,
) -> Option<v8::Global<v8::Module>> {
    let modules = &mut State::of(scope).modules;
    if let Some(loaded) = modules.loaded.get(url) {
        return Some(loaded.clone());
    }
    let (text, code) = match modules.given.remove(url) {
        Some(Module { text, code }) => (source_text(scope, text), code),
        None => (text_of_module(scope, url, by)?, None),
    };
    let module = match code {
        Some(code) => load_code(scope, url, text, &code)?,
        None => {
            placed(scope, |scope| compile_text(scope, url, text, CompileOptions::NoCompileOptions))?
        }
    };
    let loaded = v8::Global::new(scope, module);
    let modules = &mut State::of(scope).modules;
    modules.loaded.insert(url.to_owned(), loaded.clone());
    if let Some(id) = module.script_id() {
        modules.urls.insert(id, url.to_owned());
    }
    Some(loaded)
}

/// Loads and runs the module `url` with its imports: the module, and the promise of its end.
pub fn load<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    url: &str,
) -> Option<(v8::Local<'s, v8::Module>, v8::Local<'s, v8::Promise>)> {
    link(scope, url, None)?;
    evaluate(scope, url)
}

/// Runs the module `url`, which `link` loaded.
fn evaluate<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    url: &str,
) -> Option<(v8::Local<'s, v8::Module>, v8::Local<'s, v8::Promise>)> {
    let module = State::of(scope).modules.loaded.get(url)?.clone();
    let module = v8::Local::new(scope, module);
    let end = module.evaluate(scope)?;
    Some((module, end.try_into().ok()?))
}

/// Loads the module `url` with its imports. `by` is that of `text_of_module`. It runs no code of them.
fn link(scope: &mut v8::PinScope<'_, '_>, url: &str, by: Option<(&str, &str)>) -> Option<()> {
    let first = compile(scope, url, by)?;
    let module = v8::Local::new(scope, &first);
    // All the imports load before V8 links them: V8 permits no other load while it links.
    let mut seen = HashSet::from([url.to_owned()]);
    let mut waiting = vec![(url.to_owned(), first)];
    while let Some((referrer, module)) = waiting.pop() {
        let module = v8::Local::new(scope, module);
        if module.get_status() != v8::ModuleStatus::Uninstantiated {
            continue;
        }
        let requests = module.get_module_requests();
        for i in 0..requests.length() {
            let request = requests.get(scope, i)?.cast::<v8::ModuleRequest>();
            let specifier = request.get_specifier().to_rust_string_lossy(scope);
            let url = named(scope, &specifier, &referrer, None)?;
            if seen.insert(url.clone()) {
                let loaded = compile(scope, &url, Some((&referrer, &specifier)))?;
                waiting.push((url, loaded));
            }
        }
    }
    placed(scope, |scope| module.instantiate_module(scope, find_import))?;
    Some(())
}

fn find_import<'s>(
    context: v8::Local<'s, v8::Context>,
    specifier: v8::Local<'s, v8::String>,
    _attributes: v8::Local<'s, v8::FixedArray>,
    referrer: v8::Local<'s, v8::Module>,
) -> Option<v8::Local<'s, v8::Module>> {
    // SAFETY: V8 calls this in the entered context `context`.
    v8::callback_scope!(unsafe scope, context);
    let referrer = url_of_module(scope, referrer)?;
    let specifier = specifier.to_rust_string_lossy(scope);
    let url = named(scope, &specifier, &referrer, None)?;
    let Some(loaded) = State::of(scope).modules.loaded.get(&url).cloned() else {
        throw_missing(scope, &url, Some(&referrer));
        return None;
    };
    Some(v8::Local::new(scope, loaded))
}

fn url_of_module(isolate: &mut v8::Isolate, module: v8::Local<'_, v8::Module>) -> Option<String> {
    State::of(isolate).modules.urls.get(&module.script_id()?).cloned()
}

/// A promise of the exports of the module that `specifier` names in the module `referrer`, with the keys and the values
/// `with`: with no referrer, it is a URL.
/// The load is a microtask: a module can import
/// itself while it runs, and V8 permits no load of a module that runs. The module runs in a later
/// microtask, so modules that code imports together all load before one of them runs, and are one question to the check
/// of the types.
fn load_later<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    specifier: v8::Local<'s, v8::String>,
    referrer: Option<v8::Local<'s, v8::Value>>,
    with: Option<v8::Local<'s, v8::FixedArray>>,
) -> Option<v8::Local<'s, v8::Promise>> {
    let mut what: Vec<_> = [specifier.into()].into_iter().chain(referrer).collect();
    if let Some(with) = with {
        for i in 0..with.length() {
            what.push(with.get(scope, i)?.try_cast().ok()?);
        }
    }
    let what = v8::Array::new_with_elements(scope, &what);
    let start = v8::PromiseResolver::new(scope)?;
    let nothing = v8::undefined(scope).into();
    start.resolve(scope, nothing)?;
    then(scope, start.get_promise(scope), load_now, what.into())
}

/// The microtask of `load_later`.
fn load_now(
    scope: &mut v8::PinScope<'_, '_>,
    args: v8::FunctionCallbackArguments<'_>,
    mut given: v8::ReturnValue<'_>,
) {
    let what = args.data().cast::<v8::Array>();
    let what: Vec<String> = (0..what.length())
        .filter_map(|i| what.get_index(scope, i))
        .map(|one| one.to_rust_string_lossy(scope))
        .collect();
    let (url, by) = match &*what {
        [specifier, referrer, with @ ..] => {
            let with = with.as_chunks().0.iter().map(|[key, value]| (key.clone(), value.clone()));
            let url = named(scope, specifier, referrer, Some(with.collect()));
            (url, Some((&**referrer, &**specifier)))
        }
        [url] => (Some(url.clone()), None),
        _ => return,
    };
    let Some(url) = url else { return };
    if link(scope, &url, by).is_none() {
        return;
    }
    if let Some((types, path)) = State::of(scope).types.as_mut().zip(url.strip_prefix(TREE)) {
        types.loads(path);
    }
    let url = string(scope, &url);
    let ran = asked(scope).and_then(|asked| then(scope, asked, run_now, url.into()));
    if let Some(ran) = ran {
        given.set(ran.into());
    }
}

/// The path in the tree of the module with the exports `exports`, when an `import()` gave them.
pub fn module_of(
    scope: &mut v8::PinScope<'_, '_>,
    exports: v8::Local<'_, v8::Value>,
) -> Option<String> {
    let hash = exports.to_object(scope)?.get_identity_hash();
    let Modules { lazy, loaded, .. } = &State::of(scope).modules;
    let found =
        lazy.get(&hash)?.iter().filter_map(|url| Some((url.clone(), loaded.get(url)?.clone())));
    let mut found = found.collect::<Vec<_>>().into_iter();
    let (url, _) = found.find(|(_, module)| {
        v8::Local::new(scope, module).get_module_namespace().strict_equals(exports)
    })?;
    Some(url.strip_prefix(TREE)?.to_owned())
}

/// A promise of the exports of the entry of the open project.
pub fn load_entry<'s>(scope: &mut v8::PinScope<'s, '_>) -> Option<v8::Local<'s, v8::Promise>> {
    let url = string(scope, &format!("{TREE}{ENTRY}"));
    load_later(scope, url, None, None)
}

/// The promise of `call`, the microtask after `before`, which gets `data`.
fn then<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    before: v8::Local<'s, v8::Promise>,
    call: impl v8::MapFnTo<v8::FunctionCallback>,
    data: v8::Local<'s, v8::Value>,
) -> Option<v8::Local<'s, v8::Promise>> {
    let call = v8::Function::builder(call).data(data).build(scope)?;
    before.then(scope, call)
}

/// The microtask that runs the module that `load_now` loaded.
fn run_now(
    scope: &mut v8::PinScope<'_, '_>,
    args: v8::FunctionCallbackArguments<'_>,
    mut given: v8::ReturnValue<'_>,
) {
    let url = args.data().to_rust_string_lossy(scope);
    let Some((module, end)) = evaluate(scope, &url) else { return };
    let hash = module.get_module_namespace().cast::<v8::Object>().get_identity_hash();
    State::of(scope).modules.lazy.entry(hash).or_default().insert(url);
    let give = v8::Function::builder(
        |_: &mut v8::PinScope<'_, '_>,
         args: v8::FunctionCallbackArguments<'_>,
         mut given: v8::ReturnValue<'_>| given.set(args.data()),
    )
    .data(module.get_module_namespace())
    .build(scope);
    if let Some(exports) = give.and_then(|give| end.then(scope, give)) {
        given.set(exports.into());
    }
}

/// `import(specifier)`.
pub fn import_dynamically<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    _options: v8::Local<'s, v8::Data>,
    resource: v8::Local<'s, v8::Value>,
    specifier: v8::Local<'s, v8::String>,
    attributes: v8::Local<'s, v8::FixedArray>,
) -> Option<v8::Local<'s, v8::Promise>> {
    load_later(scope, specifier, Some(resource), Some(attributes))
}

/// Gives a module its `import.meta.url`.
pub extern "C" fn fill_import_meta(
    context: v8::Local<'_, v8::Context>,
    module: v8::Local<'_, v8::Module>,
    meta: v8::Local<'_, v8::Object>,
) {
    // SAFETY: V8 calls this in the entered context `context`.
    v8::callback_scope!(unsafe scope, context);
    v8::scope!(let scope, scope);
    if let Some(url) = url_of_module(scope, module) {
        let key = string(scope, "url").into();
        let url = string(scope, &url).into();
        meta.create_data_property(scope, key, url);
    }
}
