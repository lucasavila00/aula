//! What goes on outside the isolate while its code runs: the requests that it sends, the servers and the
//! watches that it opened, and its wait for the end of the program. Each one gives its events to the
//! thread of the isolate.

use std::any::Any;
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};

use rustls::RootCertStore;
use tokio::runtime::{self, Runtime};
use tokio::sync::{mpsc, oneshot};
use tokio::task::AbortHandle;

use crate::host::{Args, Failure, Return, Scope, code_of, give, message_of, set, settled, text};
use crate::network::{self, Client, Response, addresses, certificates};
use crate::platform;
use crate::proxy::Proxies;
use crate::run::{State, call_function, string};
use crate::web::{IN_HEAP, bytes, number, throw_type};
use crate::{Answer, Body, Files, Host, Request, Server};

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

/// A server or a watch: its function, and what runs until the drop.
struct Open {
    call: v8::Global<v8::Function>,
    _running: Box<dyn Any>,
}

/// The body of an answer that stays open.
struct Stream {
    parts: mpsc::UnboundedSender<String>,
    gone: v8::Global<v8::PromiseResolver>,
    /// The task that waits until the client goes away.
    waits: AbortHandle,
}

/// All of one isolate. The drop ends it.
pub struct Outside {
    thread: RunThread,
    runtime: Option<Runtime>,
    client: Option<Client>,
    last: u32,
    /// The promises that wait for something outside, by their id.
    promises: HashMap<u32, v8::Global<v8::PromiseResolver>>,
    open: HashMap<u32, Open>,
    /// The requests to a server that have no answer yet.
    requests: HashMap<u32, oneshot::Sender<Answer>>,
    streams: HashMap<u32, Stream>,
}

impl Outside {
    pub fn new(isolate: usize) -> Self {
        Self {
            thread: RunThread { isolate, runs: Arc::new(Mutex::new(true)) },
            runtime: None,
            client: None,
            last: 0,
            promises: HashMap::new(),
            open: HashMap::new(),
            requests: HashMap::new(),
            streams: HashMap::new(),
        }
    }

    /// Whether something can still give an event.
    pub fn any(&self) -> bool {
        !self.promises.is_empty() || !self.open.is_empty()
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

/// `listen(host, port, answer)`: a promise of `{ port, close }`.
pub fn listen(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let (Some(host), Some(port), Ok(answer)) = (
        text(scope, &args, 0),
        args.get(1).uint32_value(scope).and_then(|port| u16::try_from(port).ok()),
        v8::Local::<v8::Function>::try_from(args.get(2)),
    ) else {
        return throw_type(scope, "listen: give the host, the port and a function");
    };
    let answer = v8::Global::new(scope, answer);
    let Some(promise) = promise(scope, &mut given) else { return };
    let id = State::of(scope).outside.id();
    let result = open_server(State::of(scope), id, &host, port);
    let result = result.map(|Server { port, running }| {
        State::of(scope).outside.open.insert(id, Open { call: answer, _running: running });
        let server = v8::Object::new(scope);
        set(scope, server, "port", number(scope, port.into()).into());
        method_of(scope, server, "close", id, close_server);
        server.into()
    });
    let result = result.map_err(|failure| failure.error(scope));
    settle(scope, promise, result);
}

fn open_server(state: &mut State, id: u32, host: &str, port: u16) -> Result<Server, Failure> {
    let address: IpAddr = match host.parse() {
        Ok(address) => address,
        Err(_) => *addresses(host)?.first().ok_or_else(|| format!("{host} has no address"))?,
    };
    let thread = state.outside.thread.clone();
    let requests = move |request| thread.call(move |scope| requested(scope, id, request));
    let at = SocketAddr::new(address, port);
    state.host.listen(at, Box::new(requests)).map_err(|error| match code_of(&error) {
        Some(code) => Failure {
            code: Some(format!("{code:?}")),
            message: format!("listen {code:?}: {} {address}:{port}", message_of(code)),
        },
        None => error.to_string().into(),
    })
}

/// Gives `on` the function `name`, whose `data` is `id`.
fn method_of(
    scope: &mut v8::PinScope<'_, '_>,
    on: v8::Local<'_, v8::Object>,
    name: &str,
    id: u32,
    call: impl v8::MapFnTo<v8::FunctionCallback>,
) {
    if let Some(function) = function_of(scope, id, call) {
        set(scope, on, name, function.into());
    }
}

fn function_of<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    id: u32,
    call: impl v8::MapFnTo<v8::FunctionCallback>,
) -> Option<v8::Local<'s, v8::Function>> {
    let id = v8::Integer::new_from_unsigned(scope, id).into();
    v8::Function::builder(call).data(id).build(scope)
}

/// The id that `method_of` gave to the function.
fn id_of(scope: &mut v8::PinScope<'_, '_>, args: &Args<'_>) -> u32 {
    args.data().uint32_value(scope).unwrap_or_default()
}

/// Closes a server or a watch.
fn close(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    let id = id_of(scope, &args);
    drop(State::of(scope).outside.open.remove(&id));
}

fn close_server(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let id = id_of(scope, &args);
    drop(State::of(scope).outside.open.remove(&id));
    let Some(promise) = v8::PromiseResolver::new(scope) else { return };
    let nothing = v8::undefined(scope).into();
    promise.resolve(scope, nothing);
    given.set(promise.get_promise(scope).into());
}

/// Calls the function of the server or the watch `id`.
fn call_open<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    id: u32,
    args: &[v8::Local<'s, v8::Value>],
) -> Option<v8::Local<'s, v8::Value>> {
    let call = State::of(scope).outside.open.get(&id)?.call.clone();
    let call = v8::Local::new(scope, call);
    call_function(scope, call, args)
}

/// A request to the server `server`: asks its function for the answer.
fn requested(scope: &mut v8::PinScope<'_, '_>, server: u32, request: Request) {
    let Request { method, target, answer } = request;
    let given = v8::Object::new(scope);
    set(scope, given, "method", string(scope, &method).into());
    set(scope, given, "target", string(scope, &target).into());
    let outside = &mut State::of(scope).outside;
    let id = outside.id();
    outside.requests.insert(id, answer);
    let promise = call_open(scope, server, &[given.into()])
        .and_then(|promise| v8::Local::<v8::Promise>::try_from(promise).ok());
    if let (Some(promise), Some(then)) = (promise, function_of(scope, id, answered)) {
        promise.then(scope, then);
    }
}

/// The answer to a request: `{ status, headers, body }`.
fn answered(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    let id = id_of(scope, &args);
    let (Some(to), Ok(answer)) = (
        State::of(scope).outside.requests.remove(&id),
        v8::Local::<v8::Object>::try_from(args.get(0)),
    ) else {
        return;
    };
    let status = property(scope, answer, "status").uint32_value(scope);
    let status = status.and_then(|status| u16::try_from(status).ok()).unwrap_or(500);
    let headers = headers(scope, answer);
    let body = property(scope, answer, "body");
    // A client that went away takes no answer.
    if let Ok(open) = v8::Local::<v8::Function>::try_from(body) {
        let (parts, body) = mpsc::unbounded_channel();
        let _ = to.send(Answer { status, headers, body: Body::Open(body) });
        open_stream(scope, id, parts, open);
    } else if let Ok(body) = v8::Local::<v8::Uint8Array>::try_from(body) {
        let body = Body::All(body.get_contents(&mut [0; IN_HEAP]).to_vec());
        let _ = to.send(Answer { status, headers, body });
    } else {
        throw_type(scope, "listen: the body of an answer is a Uint8Array or a function");
    }
}

/// Gives `{ write, end, gone }` to the function `open`.
fn open_stream(
    scope: &mut v8::PinScope<'_, '_>,
    id: u32,
    parts: mpsc::UnboundedSender<String>,
    open: v8::Local<'_, v8::Function>,
) {
    let outside = &mut State::of(scope).outside;
    let thread = outside.thread.clone();
    let client = parts.clone();
    let waits = outside.runtime().map(|runtime| {
        let waits = runtime.spawn(async move {
            client.closed().await;
            thread.call(move |scope| end_stream(scope, id));
        });
        waits.abort_handle()
    });
    let (Some(waits), Some(gone)) = (settled(scope, waits), v8::PromiseResolver::new(scope)) else {
        return;
    };
    let stream = v8::Object::new(scope);
    method_of(scope, stream, "write", id, write_part);
    method_of(
        scope,
        stream,
        "end",
        id,
        |scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>| {
            let id = id_of(scope, &args);
            end_stream(scope, id);
        },
    );
    set(scope, stream, "gone", gone.get_promise(scope).into());
    let gone = v8::Global::new(scope, gone);
    State::of(scope).outside.streams.insert(id, Stream { parts, gone, waits });
    call_function(scope, open, &[stream.into()]);
}

fn write_part(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    let id = id_of(scope, &args);
    if let Some(part) = text(scope, &args, 0)
        && let Some(stream) = State::of(scope).outside.streams.get(&id)
    {
        // A client that went away gets no part.
        let _ = stream.parts.send(part);
    }
}

/// Ends the stream `id`: its client gets the end of the answer.
fn end_stream(scope: &mut v8::PinScope<'_, '_>, id: u32) {
    let Some(Stream { gone, waits, .. }) = State::of(scope).outside.streams.remove(&id) else {
        return;
    };
    waits.abort();
    let gone = v8::Local::new(scope, gone);
    let nothing = v8::undefined(scope).into();
    gone.resolve(scope, nothing);
}

/// `watch(folder, changed)`: `{ close }`.
pub fn watch(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let (Some(folder), Ok(changed)) =
        (text(scope, &args, 0), v8::Local::<v8::Function>::try_from(args.get(1)))
    else {
        return throw_type(scope, "watch: give the folder and a function");
    };
    let call = v8::Global::new(scope, changed);
    let State { host, outside, .. } = State::of(scope);
    let id = outside.id();
    let thread = outside.thread.clone();
    let changed = move |path: &Path| {
        let path = PathBuf::from(path);
        thread.call(move |scope| {
            let path = string(scope, &path.to_string_lossy()).into();
            call_open(scope, id, &[path]);
        });
    };
    let running = host.watch(Path::new(&folder), Box::new(changed));
    let Some(running) = give(scope, running, &format!("watch '{folder}'")) else { return };
    let watch = v8::Object::new(scope);
    if let Some(running) = running {
        State::of(scope).outside.open.insert(id, Open { call, _running: running });
    }
    method_of(scope, watch, "close", id, close);
    given.set(watch.into());
}

/// `stopped()`: a promise that resolves when the person stops the program.
pub fn stopped(scope: Scope<'_, '_, '_>, _: Args<'_>, mut given: Return<'_>) {
    let Some(id) = promise(scope, &mut given) else { return };
    let State { host, outside, .. } = State::of(scope);
    let thread = outside.thread.clone();
    let waits = host.stopped(Box::new(move || {
        thread.call(move |scope| {
            let nothing = v8::undefined(scope).into();
            settle(scope, id, Ok(nothing));
        });
    }));
    give(scope, waits, "sigaction");
}
