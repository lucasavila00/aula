//! What goes on outside the isolate while its code runs: the requests that it sends. Each one gives its
//! answer to the thread of the isolate.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};

use rustls::RootCertStore;
use tokio::runtime::{self, Runtime};

use crate::host::{Args, Failure, Return, Scope, only_first, set, settled, text};
use crate::network::{self, Client, Response, certificates};
use crate::platform;
use crate::proxy::Proxies;
use crate::run::{State, string};
use crate::web::{IN_HEAP, bytes, number, throw_type};
use crate::{Files, Host};

/// The way back to the thread of a run, for other threads.
#[derive(Clone)]
struct RunThread {
    isolate: usize,
    /// Whether the run goes on. After it, a call does nothing.
    runs: Arc<Mutex<bool>>,
}

impl RunThread {
    /// Calls `work` on the thread of the run.
    fn call(&self, work: impl FnOnce(&mut v8::PinScope<'_, '_>) + Send + 'static) {
        let runs = self.runs.lock().unwrap_or_else(PoisonError::into_inner);
        if *runs {
            platform::post_call(self.isolate, work);
        }
    }
}

/// All of one isolate. The drop ends it.
pub struct Outside {
    thread: RunThread,
    runtime: Option<Runtime>,
    client: Option<Client>,
    last: u32,
    /// The promises that wait for something outside, by their id.
    promises: HashMap<u32, v8::Global<v8::PromiseResolver>>,
}

impl Outside {
    pub fn new(isolate: usize) -> Self {
        Self {
            thread: RunThread { isolate, runs: Arc::new(Mutex::new(true)) },
            runtime: None,
            client: None,
            last: 0,
            promises: HashMap::new(),
        }
    }

    /// Whether something can still give an event.
    pub fn any(&self) -> bool {
        !self.promises.is_empty()
    }

    fn id(&mut self) -> u32 {
        self.last += 1;
        self.last
    }

    /// The thread of the requests.
    fn runtime(&mut self) -> Result<&Runtime, Failure> {
        let made = match self.runtime.take() {
            Some(made) => made,
            None => runtime::Builder::new_multi_thread()
                .worker_threads(1)
                .enable_all()
                .build()
                .map_err(|error| error.to_string())?,
        };
        Ok(self.runtime.insert(made))
    }
}

impl Drop for Outside {
    fn drop(&mut self) {
        *self.thread.runs.lock().unwrap_or_else(PoisonError::into_inner) = false;
        if let Some(runtime) = self.runtime.take() {
            // It ends the requests, and does not wait for the resolver of the system.
            runtime.shutdown_background();
        }
    }
}

/// Makes a promise and gives it to `given`: its id.
fn promise(scope: &mut v8::PinScope<'_, '_>, given: &mut Return<'_>) -> Option<u32> {
    let promise = v8::PromiseResolver::new(scope)?;
    given.set(promise.get_promise(scope).into());
    let promise = v8::Global::new(scope, promise);
    let outside = &mut State::of(scope).outside;
    let id = outside.id();
    outside.promises.insert(id, promise);
    Some(id)
}

/// Settles the promise `id`.
fn settle<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    id: u32,
    result: Result<v8::Local<'s, v8::Value>, v8::Local<'s, v8::Value>>,
) {
    let Some(promise) = State::of(scope).outside.promises.remove(&id) else { return };
    let promise = v8::Local::new(scope, promise);
    match result {
        Ok(value) => promise.resolve(scope, value),
        Err(error) => promise.reject(scope, error),
    };
}

fn property<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    of: v8::Local<'_, v8::Object>,
    name: &str,
) -> v8::Local<'s, v8::Value> {
    let name = string(scope, name).into();
    of.get(scope, name).unwrap_or_else(|| v8::undefined(scope).into())
}

/// The property `headers` of `of`: `{ [name]: value }`.
fn headers(
    scope: &mut v8::PinScope<'_, '_>,
    of: v8::Local<'_, v8::Object>,
) -> Vec<(String, String)> {
    let Ok(all) = v8::Local::<v8::Object>::try_from(property(scope, of, "headers")) else {
        return Vec::new();
    };
    let names = all.get_own_property_names(scope, v8::GetPropertyNamesArgs::default());
    let Some(names) = names else { return Vec::new() };
    (0..names.length())
        .filter_map(|i| {
            let name = names.get_index(scope, i)?;
            let value = all.get(scope, name)?;
            Some((name.to_rust_string_lossy(scope), value.to_rust_string_lossy(scope)))
        })
        .collect()
}

/// `fetch(url, { method, headers, body })`: a promise of the answer.
pub fn fetch(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(url) = text(scope, &args, 0) else { return };
    let Ok(init) = v8::Local::<v8::Object>::try_from(args.get(1)) else {
        return throw_type(scope, "fetch: give the method, the headers and the body");
    };
    let method = property(scope, init, "method").to_rust_string_lossy(scope);
    let headers = headers(scope, init);
    let body = v8::Local::<v8::Uint8Array>::try_from(property(scope, init, "body"));
    let body = body.ok().map(|body| body.get_contents(&mut [0; IN_HEAP]).to_vec());
    let request = network::Request { url, method, headers, body };
    if only_first(scope).is_none() {
        return;
    }

    let State { host, files, outside, .. } = State::of(scope);
    let client = match outside.client.take() {
        Some(client) => Ok(client),
        None => new_client(&mut **host, &**files),
    };
    let started = client.and_then(|client| {
        outside.client = Some(client.clone());
        Ok((client, outside.runtime()?.handle().clone(), outside.thread.clone()))
    });
    let Some((client, runtime, thread)) = settled(scope, started) else { return };
    let Some(id) = promise(scope, &mut given) else { return };
    runtime.spawn(async move {
        let result = client.fetch(request).await;
        thread.call(move |scope| fetched(scope, id, result));
    });
}

/// The client of a run, with the proxies of its variables and the certificates of `NODE_EXTRA_CA_CERTS`. As
/// Node, it warns about a file that it cannot use, and goes on.
fn new_client(host: &mut dyn Host, files: &dyn Files) -> Result<Client, Failure> {
    let mut extra = RootCertStore::empty();
    let variables = host.env().variables;
    let path = variables.get("NODE_EXTRA_CA_CERTS").filter(|path| !path.is_empty());
    if let Some(path) = path {
        match certificates(files, path) {
            Ok(found) => extra = found,
            Err(why) => {
                let warning =
                    format!("Warning: Ignoring extra certs from `{path}`, load failed: {why}\n");
                host.stderr(&warning).map_err(|error| Failure::of_file(&error, "write"))?;
            }
        }
    }
    Client::new(host.may_fetch(), extra, Proxies::new(&variables)?)
}

fn fetched(scope: &mut v8::PinScope<'_, '_>, id: u32, result: Result<Response, Failure>) {
    let result = result.and_then(|Response { status, headers, body }| {
        let body = bytes(scope, &body).ok_or("there is no memory for the answer".to_owned())?;
        let all = v8::Object::new(scope);
        for (name, value) in headers {
            set(scope, all, &name, string(scope, &value).into());
        }
        let response = v8::Object::new(scope);
        set(scope, response, "status", number(scope, status.into()).into());
        set(scope, response, "headers", all.into());
        set(scope, response, "body", body.into());
        Ok(response.into())
    });
    let result = result.map_err(|cause| {
        let error = v8::Exception::type_error(scope, string(scope, "fetch failed"));
        if let Ok(error) = error.try_cast() {
            let cause = cause.error(scope);
            set(scope, error, "cause", cause);
        }
        error
    });
    settle(scope, id, result);
}
