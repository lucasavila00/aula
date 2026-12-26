//! What goes on outside the isolate while its code runs: the requests of the code and of the runtime.

use std::collections::HashMap;
use std::future::Future;
use std::sync::{Arc, Mutex, PoisonError};

use rustls::RootCertStore;
use tokio::runtime::{self, Runtime};

use crate::host::{Args, Failure, Return, Scope, may_change, set, settled, text};
use crate::jobs::{self, Promise};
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
    going: Going,
}

/// Whether a run goes on.
#[derive(Clone)]
pub struct Going(Arc<Mutex<bool>>);

impl Default for Going {
    fn default() -> Self {
        Self(Arc::new(Mutex::new(true)))
    }
}

impl Going {
    /// Does `work`, and the run ends only after it. `None`: the run ended before.
    pub fn hold<T>(&self, work: impl FnOnce() -> T) -> Option<T> {
        let going = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        going.then(work)
    }

    /// The run ends: `hold` does nothing from now on.
    pub fn end(&self) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = false;
    }
}

impl RunThread {
    /// Calls `work` on the thread of the run. After the run, it does nothing.
    fn call(&self, work: impl FnOnce(&mut v8::PinScope<'_, '_>) + Send + 'static) {
        self.going.hold(|| platform::post_call(self.isolate, work));
    }

    /// Settles the kept promise `id` with `then`, which gets what the work `made`.
    fn settle<T: Send + 'static>(
        &self,
        id: u32,
        made: T,
        then: impl FnOnce(&mut v8::PinScope<'_, '_>, Promise, T) + Send + 'static,
    ) {
        self.call(move |scope| {
            let outside = &mut State::of(scope).outside;
            outside.listeners.remove(&id);
            if let Some(promise) = outside.promises.remove(&id) {
                then(scope, promise, made);
            }
        });
    }
}

/// All of one isolate. The drop ends it.
pub struct Outside {
    thread: RunThread,
    runtime: Option<Runtime>,
    client: Option<Client>,
    last: u32,
    /// The promises that wait for something outside, by their id.
    promises: HashMap<u32, Promise>,
    /// The functions of `on_thread`, by the id of the promise.
    listeners: HashMap<u32, v8::Global<v8::Function>>,
}

impl Outside {
    pub fn new(isolate: usize) -> Self {
        Self {
            thread: RunThread { isolate, going: Going::default() },
            runtime: None,
            client: None,
            last: 0,
            promises: HashMap::new(),
            listeners: HashMap::new(),
        }
    }

    /// Whether something can still give an event.
    pub fn any(&self) -> bool {
        !self.promises.is_empty()
    }

    /// The thread of the requests.
    fn runtime(&mut self) -> Result<&Runtime, Failure> {
        let made = match self.runtime.take() {
            Some(made) => made,
            None => new_runtime()?,
        };
        Ok(self.runtime.insert(made))
    }

    /// The client of the requests.
    pub fn client(&mut self, host: &mut dyn Host, files: &dyn Files) -> Result<Client, Failure> {
        let client = match self.client.take() {
            Some(client) => client,
            None => new_client(host, files)?,
        };
        Ok(self.client.insert(client).clone())
    }

    /// Starts `work` outside. `then` gets what it gave, on the thread of the requests.
    pub fn spawn<T: Send + 'static, F: Future<Output = T> + Send + 'static>(
        &mut self,
        work: impl FnOnce(Going) -> F,
        then: impl FnOnce(T) + Send + 'static,
    ) -> Result<(), Failure> {
        let work = work(self.thread.going.clone());
        self.runtime()?.spawn(async move { then(work.await) });
        Ok(())
    }

    /// Keeps a promise until something outside settles it: its id.
    fn keep(&mut self, promise: Promise) -> u32 {
        self.last += 1;
        self.promises.insert(self.last, promise);
        self.last
    }
}

/// One thread for requests.
pub fn new_runtime() -> Result<Runtime, Failure> {
    let made = runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build();
    made.map_err(|error| error.to_string().into())
}

impl Drop for Outside {
    fn drop(&mut self) {
        self.thread.going.end();
        if let Some(runtime) = self.runtime.take() {
            // It ends the requests, and does not wait for the resolver of the system.
            runtime.shutdown_background();
        }
    }
}

/// Starts `work` outside, and gives a promise of it to `given`. `then` settles the promise with what the work gave.
pub fn wait<T: Send + 'static, F: Future<Output = T> + Send + 'static>(
    scope: Scope<'_, '_, '_>,
    given: Return<'_>,
    work: impl FnOnce(Going) -> F,
    then: impl FnOnce(&mut v8::PinScope<'_, '_>, Promise, T) + Send + 'static,
) {
    let runtime = State::of(scope).outside.runtime().map(|runtime| runtime.handle().clone());
    let Some(runtime) = settled(scope, runtime) else { return };
    let Some((id, thread)) = keep(scope, given) else { return };
    let work = work(thread.going.clone());
    runtime.spawn(async move { thread.settle(id, work.await, then) });
}

/// Makes a promise, gives it to `given` and keeps it: its id, and the way back to it.
fn keep(scope: Scope<'_, '_, '_>, given: Return<'_>) -> Option<(u32, RunThread)> {
    let promise = jobs::promise(scope, given)?;
    let outside = &mut State::of(scope).outside;
    Some((outside.keep(promise), outside.thread.clone()))
}

/// The way of the lines of a work to the function of JavaScript that gets them.
pub struct Listener {
    /// The id of the promise of the work.
    id: u32,
    thread: RunThread,
}

impl Listener {
    /// Calls the function with `line`.
    pub fn say(&self, line: String) {
        let id = self.id;
        self.thread.call(move |scope| {
            let function = State::of(scope).outside.listeners.get(&id).cloned();
            let Some(function) = function else { return };
            let function = v8::Local::new(scope, function);
            let (nothing, line) = (v8::undefined(scope).into(), string(scope, &line).into());
            // An error of it is one that no code caught.
            function.call(scope, nothing, &[line]);
        });
    }
}

/// Does `work` on a thread of its own, and gives a promise of it to `given`. `then` settles the promise with what the work
/// gave. The work ends by itself when the run ends. `listens` is a function that gets the lines of the work, or no function.
pub fn on_thread<T: Send + 'static>(
    scope: Scope<'_, '_, '_>,
    given: Return<'_>,
    listens: v8::Local<'_, v8::Value>,
    work: impl FnOnce(Option<Listener>) -> T + Send + 'static,
    then: impl FnOnce(&mut v8::PinScope<'_, '_>, Promise, T) + Send + 'static,
) {
    let Some((id, thread)) = keep(scope, given) else { return };
    let listener = v8::Local::<v8::Function>::try_from(listens).ok().map(|function| {
        let function = v8::Global::new(scope, function);
        State::of(scope).outside.listeners.insert(id, function);
        Listener { id, thread: thread.clone() }
    });
    std::thread::spawn(move || {
        let made = work(listener);
        thread.settle(id, made, then);
    });
}

/// Starts `work` with the client of the run. The run does not wait for it. Without a client, it does nothing.
pub fn start<F: Future<Output = ()> + Send + 'static>(
    scope: Scope<'_, '_, '_>,
    work: impl FnOnce(Client, Going) -> F,
) {
    let State { host, files, outside, .. } = State::of(scope);
    let Ok(client) = outside.client(&mut **host, &**files) else { return };
    let going = outside.thread.going.clone();
    if let Ok(runtime) = outside.runtime() {
        runtime.spawn(work(client, going));
    }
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
pub fn fetch(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some(url) = text(scope, &args, 0) else { return };
    let Ok(init) = v8::Local::<v8::Object>::try_from(args.get(1)) else {
        return throw_type(scope, "fetch: give the method, the headers and the body");
    };
    let method = property(scope, init, "method").to_rust_string_lossy(scope);
    let headers = headers(scope, init);
    let body = v8::Local::<v8::Uint8Array>::try_from(property(scope, init, "body"));
    let body = body.ok().map(|body| body.get_contents(&mut [0; IN_HEAP]).to_vec());
    let request = network::Request { url, method, headers, body };
    if may_change(scope).is_none() {
        return;
    }

    let State { host, files, outside, .. } = State::of(scope);
    let client = outside.client(&mut **host, &**files);
    let Some(client) = settled(scope, client) else { return };
    wait(scope, given, |_| async move { client.fetch(request).await }, fetched);
}

/// The client of a run, with the proxies of its variables and the certificates of `NODE_EXTRA_CA_CERTS`. As
/// Node, it warns about a file that it cannot use, and goes on.
pub fn new_client(host: &mut dyn Host, files: &dyn Files) -> Result<Client, Failure> {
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

fn fetched(scope: &mut v8::PinScope<'_, '_>, promise: Promise, result: Result<Response, Failure>) {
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
    let promise = v8::Local::new(scope, promise);
    let error = |cause: Failure| {
        let error = v8::Exception::type_error(scope, string(scope, "fetch failed"));
        if let Ok(error) = error.try_cast() {
            let cause = cause.error(scope);
            set(scope, error, "cause", cause);
        }
        error
    };
    match result {
        Ok(value) => promise.resolve(scope, value),
        Err(cause) => {
            let error = error(cause);
            promise.reject(scope, error)
        }
    };
}
