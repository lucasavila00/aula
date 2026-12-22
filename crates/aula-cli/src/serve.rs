//! The HTTP server of `aula dev`: the socket and the protocol. The JavaScript gives the answers.

use std::convert::Infallible;
use std::io;
use std::net::{SocketAddr, TcpListener};
use std::pin::{Pin, pin};
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::Duration;

use aula_build::{Answer, Body, Request, Requests, Server};
use hyper::body::{Bytes, Frame, Incoming};
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper::{Response, http};
use hyper_util::rt::TokioIo;
use tokio::net::TcpStream;
use tokio::runtime::{self, Runtime};
use tokio::sync::{oneshot, watch};
use tokio::time::{sleep, timeout};

/// The time that the connections have at the end to send what the code gave.
const LAST: Duration = Duration::from_millis(100);

/// Listens at `at`.
pub fn listen(at: SocketAddr, requests: Requests) -> io::Result<Server> {
    let listener = TcpListener::bind(at)?;
    listener.set_nonblocking(true)?;
    let port = listener.local_addr()?.port();
    let runtime = runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build()?;
    let listener = {
        let _entered = runtime.enter();
        tokio::net::TcpListener::from_std(listener)?
    };
    let (stop, stopped) = watch::channel(());
    runtime.spawn(accept(listener, Arc::new(requests), stopped));
    Ok(Server { port, running: Box::new(Running { runtime, stop }) })
}

/// A server that runs until the drop.
struct Running {
    runtime: Runtime,
    stop: watch::Sender<()>,
}

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.stop.send(());
        // Each connection has a receiver of `stop`. The end of `runtime` ends the connections that stay.
        let _ = self.runtime.block_on(async { timeout(LAST, self.stop.closed()).await });
    }
}

async fn accept(
    listener: tokio::net::TcpListener,
    requests: Arc<Requests>,
    mut stopped: watch::Receiver<()>,
) {
    loop {
        tokio::select! {
            _ = stopped.changed() => return,
            client = listener.accept() => match client {
                Ok((client, _)) => {
                    tokio::spawn(connection(client, Arc::clone(&requests), stopped.clone()));
                }
                // The program has no file left for the connection: a later one can have one.
                Err(_) => sleep(LAST).await,
            }
        }
    }
}

/// Answers the requests of one client. An error of a connection is the end of it.
async fn connection(client: TcpStream, requests: Arc<Requests>, mut stopped: watch::Receiver<()>) {
    let _ = client.set_nodelay(true);
    let service = service_fn(|request| answer(request, &requests));
    let mut served = pin!(http1::Builder::new().serve_connection(TokioIo::new(client), service));
    tokio::select! {
        _ = served.as_mut() => {}
        _ = stopped.changed() => {
            served.as_mut().graceful_shutdown();
            let _ = served.await;
        }
    }
}

/// The answer of the code to `request`. With no answer, the connection ends.
async fn answer(
    request: hyper::Request<Incoming>,
    requests: &Requests,
) -> Result<Response<Sent>, Box<dyn std::error::Error + Send + Sync>> {
    let (answer, answered) = oneshot::channel();
    let (method, target) = (request.method().to_string(), request.uri().to_string());
    requests(Request { method, target, answer });
    let Answer { status, headers, body } = answered.await?;
    let response = http::Response::builder().status(status);
    let response =
        headers.into_iter().fold(response, |response, (name, value)| response.header(name, value));
    Ok(response.body(Sent(body))?)
}

/// The body of an answer, as `hyper` sends it.
struct Sent(Body);

impl hyper::body::Body for Sent {
    type Data = Bytes;
    type Error = Infallible;

    fn poll_frame(
        mut self: Pin<&mut Self>,
        context: &mut Context<'_>,
    ) -> Poll<Option<Result<Frame<Bytes>, Infallible>>> {
        let part = match &mut self.0 {
            Body::All(bytes) if bytes.is_empty() => return Poll::Ready(None),
            Body::All(bytes) => Some(std::mem::take(bytes).into()),
            Body::Open(parts) => std::task::ready!(parts.poll_recv(context)).map(Bytes::from),
        };
        Poll::Ready(part.map(|part| Ok(Frame::data(part))))
    }

    fn is_end_stream(&self) -> bool {
        matches!(&self.0, Body::All(bytes) if bytes.is_empty())
    }

    fn size_hint(&self) -> hyper::body::SizeHint {
        match &self.0 {
            Body::All(bytes) => hyper::body::SizeHint::with_exact(bytes.len() as u64),
            Body::Open(_) => hyper::body::SizeHint::default(),
        }
    }
}
