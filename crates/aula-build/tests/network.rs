//! `host.fetch`, with servers of this machine: it is `fetch` of Node.

#[path = "support/runs.rs"]
mod runs;
mod support;

use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::mpsc::channel;
use std::sync::{Arc, Barrier};
use std::time::Duration;
use std::{env, fs, process, thread};

use aula_build::{Folders, Limits, Program, RunError};
use flate2::Compression;
use flate2::write::GzEncoder;
use rcgen::{BasicConstraints, CertificateParams, IsCa, Issuer, KeyPair};
use runs::{LIMITS, MEMORY, run_with, text_in};
use rustls::crypto::aws_lc_rs;
use rustls::pki_types::PrivatePkcs8KeyDer;
use rustls::{ServerConfig, ServerConnection, StreamOwned};

/// A request: its first line, its headers in lower case, and its body.
struct Got {
    line: String,
    headers: Vec<String>,
    body: String,
}

/// Reads the request of `client`. `None`: the client closed the connection.
fn read(client: &TcpStream) -> Option<Got> {
    let mut client = BufReader::new(client);
    let mut lines = (&mut client).lines().map_while(Result::ok);
    let line = lines.next()?;
    let headers: Vec<String> =
        lines.take_while(|line| !line.is_empty()).map(|line| line.to_lowercase()).collect();
    let length = headers.iter().find_map(|line| line.strip_prefix("content-length: "));
    let mut body = vec![0; length.map_or(0, |length| length.parse().expect("a number"))];
    client.read_exact(&mut body).ok()?;
    Some(Got { line, headers, body: String::from_utf8(body).expect("a text") })
}

/// Starts a server that writes `answer(request)` to each client, with the header that the connection
/// closes after it: its URL.
fn serve(answer: impl Fn(&Got) -> Vec<u8> + Send + Sync + 'static) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let url = format!("http://{}", listener.local_addr().expect("an address"));
    let answer = Arc::new(answer);
    thread::spawn(move || {
        for client in listener.incoming().map_while(Result::ok) {
            let answer = Arc::clone(&answer);
            thread::spawn(move || {
                if let Some(got) = read(&client) {
                    let answer = answer(&got);
                    let line = answer.iter().position(|byte| *byte == b'\n').map_or(0, |at| at + 1);
                    let (line, rest) = answer.split_at(line);
                    let close: &[u8] = if line.is_empty() { b"" } else { b"Connection: close\r\n" };
                    let _ = (&client).write_all(&[line, close, rest].concat());
                }
            });
        }
    });
    url
}

/// Runs `body`, which has `get(path, init)`, `url` and `failure(path)`: the text that it returns.
fn text(url: &str, body: &str) -> Result<String, RunError> {
    let body = format!(
        "const url = '{url}';
        const get = (path, init) => host.fetch(new URL(path, url).href, {{ method: 'GET', headers: {{}}, body: null, ...init }});
        const text = ({{ body }}) => new TextDecoder().decode(body);
        const failure = async (path) => {{
            try {{ await get(path); return 'no error'; }}
            catch (error) {{
                const {{ name, message, cause }} = error;
                return [name, message, cause instanceof Error, cause.code, cause.message].join(' | ');
            }}
        }};
        {body}"
    );
    text_in(&body, Folders::open(&[] as &[&str]).expect("no folders"))
}

#[test]
fn an_answer_is_that_of_node() {
    let url = serve(|Got { line, headers, body }| {
        let path = line.split(' ').nth(1).unwrap_or_default();
        match path {
            "/moved" => {
                b"HTTP/1.1 302 Found\r\nLocation: /other\r\nContent-Length: 0\r\n\r\n".to_vec()
            }
            "/seen" => {
                b"HTTP/1.1 303 See Other\r\nLocation: /other\r\nContent-Length: 0\r\n\r\n".to_vec()
            }
            "/loop" => {
                b"HTTP/1.1 302 Found\r\nLocation: /loop\r\nContent-Length: 0\r\n\r\n".to_vec()
            }
            "/gzip" => {
                let mut packed = GzEncoder::new(Vec::new(), Compression::default());
                packed.write_all("é".repeat(1000).as_bytes()).expect("memory");
                let packed = packed.finish().expect("memory");
                let head = format!(
                    "HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\nContent-Length: {}\r\n\r\n",
                    packed.len()
                );
                [head.into_bytes(), packed].concat()
            }
            _ => {
                let kept = headers.iter().filter(|header| {
                    ["x-", "accept-encoding", "user-agent"]
                        .iter()
                        .any(|start| header.starts_with(start))
                });
                let kept: Vec<_> = kept.cloned().collect();
                format!(
                    "HTTP/1.1 404 No\r\nX-Two: a\r\nX-Two: b\r\n\r\n{line} {} {body}",
                    kept.join(", ")
                )
                .into_bytes()
            }
        }
    });
    let sent = text(
        &url,
        "const { status, headers, ...rest } = await get('/a?b', { method: 'POST', headers: { 'X-One': '1', 'User-Agent': 'me' }, body: new TextEncoder().encode('é') });
        return [status, JSON.stringify(headers), rest.body instanceof Uint8Array, text(rest)].join()",
    );
    assert_eq!(
        sent.as_deref(),
        Ok(
            "404,{\"connection\":\"close\",\"x-two\":\"a, b\"},true,POST /a?b HTTP/1.1 user-agent: me, accept-encoding: gzip, x-one: 1 é"
        )
    );
    let moved = text(&url, "return text(await get('/moved'))");
    assert_eq!(
        moved.as_deref(),
        Ok("GET /other HTTP/1.1 user-agent: aula, accept-encoding: gzip ")
    );
    let seen =
        text(&url, "return text(await get('/seen', { method: 'POST', body: new Uint8Array(3) }))");
    assert_eq!(seen, moved);
    let gzip = text(
        &url,
        "const got = await get('/gzip'); return [got.headers['content-encoding'], text(got) === 'é'.repeat(1000)].join()",
    );
    assert_eq!(gzip.as_deref(), Ok("gzip,true"));
    assert_eq!(
        text(&url, "return failure('/loop')").as_deref(),
        Ok("TypeError | fetch failed | true |  | redirect count exceeded")
    );
}

#[test]
fn requests_run_at_the_same_time() {
    // Each answer waits for the three requests.
    let all = Barrier::new(3);
    let url = serve(move |Got { line, .. }| {
        all.wait();
        format!("HTTP/1.1 200 OK\r\n\r\n{line}").into_bytes()
    });
    assert_eq!(
        text(&url, "return (await Promise.all(['/a', '/b', '/c'].map((path) => get(path)))).map(text).join()").as_deref(),
        Ok("GET /a HTTP/1.1,GET /b HTTP/1.1,GET /c HTTP/1.1")
    );
}

#[test]
fn a_failure_has_the_code_of_node() {
    let closed = TcpListener::bind("127.0.0.1:0").and_then(|free| free.local_addr());
    let closed = closed.expect("a free port");
    assert_eq!(
        text(&format!("http://{closed}"), "return failure('/')"),
        Ok(format!(
            "TypeError | fetch failed | true | ECONNREFUSED | connect ECONNREFUSED {closed}"
        ))
    );
    // A label of a name has at most 63 characters: the system asks no server for this one.
    let name = "a".repeat(64);
    assert_eq!(
        text(&format!("http://{name}"), "return failure('/')"),
        Ok(format!("TypeError | fetch failed | true | ENOTFOUND | getaddrinfo ENOTFOUND {name}"))
    );
    let url = serve(|Got { line, .. }| {
        if line.contains("/half") {
            b"HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\nhalf".to_vec()
        } else {
            Vec::new()
        }
    });
    let reset = "TypeError | fetch failed | true | ECONNRESET | read ECONNRESET";
    assert_eq!(
        text(&url, "return [await failure('/half'), await failure('/none')].join()"),
        Ok(format!("{reset},{reset}"))
    );
}

#[test]
fn the_caller_permits_each_url() {
    let url = serve(|Got { line, .. }| {
        assert!(!line.contains("refused"), "the request was sent");
        b"HTTP/1.1 302 Found\r\nLocation: /refused\r\n\r\n".to_vec()
    });
    let refused =
        format!("TypeError | fetch failed | true |  | this run may not fetch {url}/refused");
    assert_eq!(
        text(&url, "return [await failure('/refused'), await failure('/moved')].join()"),
        Ok(format!("{refused},{refused}"))
    );
}

#[test]
fn the_end_of_the_run_ends_the_requests() {
    let (closed, ends) = channel();
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let url = format!("http://{}", listener.local_addr().expect("an address"));
    thread::spawn(move || {
        for client in listener.incoming().map_while(Result::ok) {
            // The second read ends when the client closes the connection.
            let answered = read(&client).is_some() && read(&client).is_some();
            let _ = closed.send(answered);
        }
    });
    let time = Duration::from_millis(300);
    let main = format!(
        "export async function run(args, host) {{
            await host.fetch('{url}', {{ method: 'GET', headers: {{}}, body: null }});
        }}"
    );
    let files = Folders::open(&[] as &[&str]).expect("no folders");
    let ran = run_with(&main, &[], Limits::Run { memory: MEMORY, time }, files);
    assert_eq!(ran.map(|(code, _)| code), Err(RunError::Time(time)));
    assert_eq!(ends.recv_timeout(Duration::from_secs(5)), Ok(false));
}

/// Starts a TLS server that answers `ok`: its port, and the PEM file of the authority that signed its
/// certificate.
fn serve_tls() -> (u16, String) {
    let key = KeyPair::generate().expect("a key");
    let mut authority = CertificateParams::default();
    authority.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    let certificate = authority.self_signed(&key).expect("a certificate");
    let authority = Issuer::new(authority, key);
    let key = KeyPair::generate().expect("a key");
    let own = CertificateParams::new(["127.0.0.1".to_owned()]).expect("a name");
    let own = own.signed_by(&key, &authority).expect("a certificate");
    let key = PrivatePkcs8KeyDer::from(key.serialize_der());
    let config = ServerConfig::builder_with_provider(Arc::new(aws_lc_rs::default_provider()))
        .with_safe_default_protocol_versions()
        .expect("the versions")
        .with_no_client_auth()
        .with_single_cert(vec![own.der().clone()], key.into());
    let config = Arc::new(config.expect("a certificate"));
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let port = listener.local_addr().expect("an address").port();
    thread::spawn(move || {
        for client in listener.incoming().map_while(Result::ok) {
            let session = ServerConnection::new(Arc::clone(&config)).expect("a session");
            let mut client = StreamOwned::new(session, client);
            // A client that does not trust the certificate sends no request.
            if client.read(&mut [0; 4096]).is_ok() {
                let _ = client.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok");
            }
        }
    });
    (port, certificate.pem())
}

#[test]
fn the_variable_of_node_gives_more_certificates() {
    let (port, authority) = serve_tls();
    let folder = env::temp_dir().join(format!("aula-build-certificates-{}", process::id()));
    fs::create_dir_all(&folder).expect("the temporary folder is open");
    let own = folder.join("own.pem");
    fs::write(&own, format!("The company\n{authority}")).expect("the folder is open");
    let broken = folder.join("broken.pem");
    let half = "-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n";
    fs::write(&broken, format!("{authority}{half}")).expect("the folder is open");
    let main = format!(
        "export async function run(args, host) {{
            try {{
                const {{ body }} = await host.fetch('https://127.0.0.1:{port}/', {{ method: 'GET', headers: {{}}, body: null }});
                host.stdout(new TextDecoder().decode(body));
            }} catch ({{ cause }}) {{ host.stdout(cause.message); }}
            return 0;
        }}"
    );
    let ran =
        |variable: Option<&Path>| {
            let files = Folders::open(&[&folder]).expect("the folder opens");
            let (mut host, output) = support::host(files);
            host.variables.extend(variable.map(|path| {
                ("NODE_EXTRA_CA_CERTS".to_owned(), path.to_string_lossy().into_owned())
            }));
            let modules = BTreeMap::from([("main.js".to_owned(), main.clone())]);
            let program = Program { modules: &modules, entry: "main.js", limits: LIMITS };
            assert_eq!(program.run(&[], host), Ok(0));
            (output.stdout.take(), output.stderr.take())
        };
    let unknown = "invalid peer certificate: UnknownIssuer".to_owned();
    assert_eq!(ran(None), (unknown.clone(), String::new()));
    assert_eq!(ran(Some(&own)), ("ok".to_owned(), String::new()));
    // The files of the caller: the code of a server names no other file. Node warns with this text.
    for (path, why) in [
        (&folder.join("none.pem"), "ENOENT: no such file or directory, open"),
        (&broken, "invalid peer certificate"),
        (&PathBuf::from("/etc/hosts"), "EACCES: permission denied, open"),
    ] {
        let (text, warning) = ran(Some(path));
        assert_eq!(text, unknown);
        let start =
            format!("Warning: Ignoring extra certs from `{}`, load failed: {why}", path.display());
        assert!(warning.starts_with(&start), "{warning}");
    }
    fs::remove_dir_all(folder).expect("the folder goes");
}
