//! The module loader: the modules are in memory, and an import finds only these.

use std::collections::HashMap;

use url::Url;

use crate::run::{State, string};

/// The modules of a run.
pub struct Modules {
    sources: HashMap<String, String>,
    compiled: HashMap<String, v8::Global<v8::Module>>,
    /// The name of each compiled module, by the id of its script.
    names: HashMap<i32, String>,
}

impl Modules {
    pub fn new(sources: impl Iterator<Item = (String, String)>) -> Self {
        Self { sources: sources.collect(), compiled: HashMap::new(), names: HashMap::new() }
    }
}

/// The URL of the module `name`: its `import.meta.url`, and its file in a stack.
fn url_of(name: &str) -> String {
    format!("file:///{name}")
}

/// The name of the module that `referrer` imports as `specifier`.
fn resolve(specifier: &str, referrer: &str) -> String {
    let relative = ["./", "../", "/", "file:///"].iter().any(|start| specifier.starts_with(start));
    let url = Url::parse(&url_of(referrer))
        .and_then(|base| base.join(specifier))
        .ok()
        .filter(|_| relative);
    url.map_or_else(|| specifier.to_owned(), |url| url.path()[1..].to_owned())
}

/// The module `name`, compiled one time. `None`: V8 has the exception.
fn compile<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    name: &str,
    referrer: Option<&str>,
) -> Option<v8::Local<'s, v8::Module>> {
    let modules = &mut State::of(scope).modules;
    if let Some(module) = modules.compiled.get(name).cloned() {
        return Some(v8::Local::new(scope, module));
    }
    let Some(source) = modules.sources.remove(name) else {
        let by =
            referrer.map_or_else(String::new, |referrer| format!(", which {referrer} imports"));
        let message = string(scope, &format!("the build has no module {name:?}{by}"));
        let error = v8::Exception::error(scope, message);
        scope.throw_exception(error);
        return None;
    };
    let source = string(scope, &source);
    let url = string(scope, &url_of(name)).into();
    let origin = v8::ScriptOrigin::new(scope, url, 0, 0, false, -1, None, false, false, true, None);
    let mut source = v8::script_compiler::Source::new(source, Some(&origin));
    let module = v8::script_compiler::compile_module(scope, &mut source)?;
    let kept = v8::Global::new(scope, module);
    let modules = &mut State::of(scope).modules;
    modules.compiled.insert(name.to_owned(), kept);
    if let Some(id) = module.script_id() {
        modules.names.insert(id, name.to_owned());
    }
    Some(module)
}

/// Loads and runs the module `name` with its imports: the module, and the promise of its end.
pub fn load<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    name: &str,
    referrer: Option<&str>,
) -> Option<(v8::Local<'s, v8::Module>, v8::Local<'s, v8::Promise>)> {
    let module = compile(scope, name, referrer)?;
    module.instantiate_module(scope, find_import)?;
    let end = module.evaluate(scope)?;
    Some((module, end.try_into().ok()?))
}

fn find_import<'s>(
    context: v8::Local<'s, v8::Context>,
    specifier: v8::Local<'s, v8::String>,
    _attributes: v8::Local<'s, v8::FixedArray>,
    referrer: v8::Local<'s, v8::Module>,
) -> Option<v8::Local<'s, v8::Module>> {
    // SAFETY: V8 calls this in the entered context `context`.
    v8::callback_scope!(unsafe scope, context);
    let id = referrer.script_id()?;
    let referrer = State::of(scope).modules.names.get(&id)?.clone();
    let name = resolve(&specifier.to_rust_string_lossy(scope), &referrer);
    compile(scope, &name, Some(&referrer))
}

/// `import(specifier)`: a promise of the module.
pub fn import_dynamically<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    _options: v8::Local<'s, v8::Data>,
    resource: v8::Local<'s, v8::Value>,
    specifier: v8::Local<'s, v8::String>,
    _attributes: v8::Local<'s, v8::FixedArray>,
) -> Option<v8::Local<'s, v8::Promise>> {
    let url = resource.to_rust_string_lossy(scope);
    let referrer = url.strip_prefix("file:///").unwrap_or(&url);
    let name = resolve(&specifier.to_rust_string_lossy(scope), referrer);
    v8::tc_scope!(let tc, scope);
    if let Some((module, end)) = load(tc, &name, Some(referrer)) {
        let namespace = module.get_module_namespace();
        let give = v8::Function::builder(
            |_: &mut v8::PinScope<'_, '_>,
             args: v8::FunctionCallbackArguments<'_>,
             mut given: v8::ReturnValue<'_>| given.set(args.data()),
        )
        .data(namespace)
        .build(tc)?;
        return end.then(tc, give);
    }
    let error = tc.exception()?;
    if tc.has_terminated() {
        return None;
    }
    tc.reset();
    let failed = v8::PromiseResolver::new(tc)?;
    failed.reject(tc, error);
    Some(failed.get_promise(tc))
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
    let name = module.script_id().and_then(|id| State::of(scope).modules.names.get(&id).cloned());
    if let Some(name) = name {
        let key = string(scope, "url").into();
        let url = string(scope, &url_of(&name)).into();
        meta.create_data_property(scope, key, url);
    }
}
