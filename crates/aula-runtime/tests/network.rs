//! The requests of a run, with servers of this machine: `aula check` asks for a model file. Each answer here is an error of
//! the server, which the command shows.

use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::time::Duration;
use std::{fs, thread};

use crate::support::Output;
use crate::tls::tls;
use crate::{project, steps, stop, support};
use aula_contract::NarrationLanguage;
use aula_runtime::command::{Command, CommandName};
use aula_runtime::{Folders, Program, RunError, RunStop};
use aula_voices::text_models::text_model;
use aula_voices::voice_files;
use rustls::{ServerConnection, StreamOwned};
use tempfile::TempDir;

/// A request: its first line, and its headers in lower case.
struct Got {
    line: String,
    headers: Vec<String>,
}

/// Reads the request of `client`. `None`: the client closed the connection.
fn read(client: &TcpStream) -> Option<Got> {
    let mut lines = BufReader::new(client).lines().map_while(Result::ok);
    let line = lines.next()?;
    let headers = lines.take_while(|line| !line.is_empty()).map(|line| line.to_lowercase());
    Some(Got { line, headers: headers.collect() })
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

/// The path of the model file that the command asks for.
fn path() -> String {
    aula_cdn::hosted_file(&text_model(NarrationLanguage::En)[0], Some("")).url()
}

fn folder() -> (TempDir, PathBuf) {
    let folder = tempfile::tempdir().expect("a temporary folder");
    let path = folder.path().canonicalize().expect("the folder is there");
    (folder, path)
}

/// Runs `aula check` until `stop`, with the hosted files of the server `url`, the variables `variables` and the files of
/// `folder`. The project has one video with only a title.
fn check(
    url: &str,
    folder: &Path,
    variables: &[(&str, &str)],
    stop: RunStop,
) -> (Result<i32, RunError>, Output) {
    let json = project::aula_json::<&str>(&[("v", &[])]);
    for (name, text) in
        [("aula.json", &*json), project::THEME, ("index.ts", "export default {};\n")]
    {
        fs::write(folder.join(name), text).expect("the folder is open");
    }
    // The command asks for one file: the other one is there.
    let weights = aula_cdn::hosted_file(&voice_files(NarrationLanguage::En)[0], None).cache_path();
    let weights = folder.join(weights);
    fs::create_dir_all(weights.parent().expect("a folder")).expect("the folder is open");
    fs::write(weights, "").expect("the folder is open");
    let (mut host, output) = support::host(Folders::open([folder]).expect("the folder opens"));
    let variables = variables.iter().map(|(name, value)| ((*name).to_owned(), (*value).to_owned()));
    host.variables.extend(variables);
    host.variables.insert("AULA_CACHE".to_owned(), folder.to_string_lossy().into_owned());
    host.cwd = folder.to_string_lossy().into_owned();
    host.cloud = Some(url.to_owned());
    host.tsc = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/support/no-errors-tsc.sh").into();
    let modules = steps::modules("export const serve = () => steps(['v'], null, {}, 0);");
    let command = Command::new(CommandName::Check);
    (Program { stop, ..support::program(&modules) }.run(&command, host), output)
}

/// Why the request to `url` failed, and the warning before it.
fn got(url: &str, folder: &Path, variables: &[(&str, &str)]) -> (String, String) {
    let (ran, output) = check(url, folder, variables, RunStop::default());
    assert_eq!(ran, Ok(1));
    let report = output.stdout.take();
    let start = format!("{url}{}: ", path());
    let Some((_, error)) = report.split_once(&start) else { panic!("{url}: {report:?}") };
    // The lines of the progress are before it.
    let messages = output.stderr.take();
    let warning = messages.find("Warning: ").map_or("", |at| &messages[at..]);
    (error.lines().next().unwrap_or_default().to_owned(), warning.to_owned())
}

/// As `got`, with no variable and no message before the error.
fn error(url: &str) -> String {
    let (_open, folder) = folder();
    let (error, before) = got(url, &folder, &[]);
    assert_eq!(before, "");
    error
}

#[test]
fn a_request_follows_the_redirects_and_gives_the_answer() {
    let (sender, seen): (Sender<String>, _) = channel();
    let url = serve(move |Got { line, headers }| {
        let kept = ["accept-encoding", "user-agent"];
        let kept = headers.iter().filter(|one| kept.iter().any(|start| one.starts_with(start)));
        let kept: Vec<_> = kept.cloned().collect();
        let _ = sender.send(format!("{line} {}", kept.join(", ")));
        let to = |to: &str| format!("HTTP/1.1 302 Found\r\nLocation: {to}\r\n\r\n").into_bytes();
        match line.split(['/', ' ']).nth(2) {
            Some("moved") => to("/other"),
            Some("loop") => to("/loop"),
            _ => b"HTTP/1.1 404 No\r\n\r\n".to_vec(),
        }
    });
    let request =
        |path: &str| format!("GET {path} HTTP/1.1 user-agent: aula, accept-encoding: identity");
    let not_there = |install: &str| {
        format!("HTTP 404: the install at {install} does not have the files of aula 1.0.0")
    };
    assert_eq!(error(&url), not_there(&url));
    assert_eq!(seen.try_iter().collect::<Vec<_>>(), [request(&path())]);
    let moved = format!("{url}/moved");
    assert_eq!(error(&moved), not_there(&moved));
    let both = [request(&format!("/moved{}", path())), request("/other")];
    assert_eq!(seen.try_iter().collect::<Vec<_>>(), both);
    let without_end = error(&format!("{url}/loop"));
    assert!(without_end.ends_with(": redirect count exceeded"), "{without_end}");
}

#[test]
fn the_caller_permits_each_url() {
    let url = serve(|Got { line, .. }| {
        assert!(!line.contains("refused"), "the request was sent");
        b"HTTP/1.1 302 Found\r\nLocation: /refused\r\n\r\n".to_vec()
    });
    let refused = |path: &str| format!("this run may not fetch {url}/refused{path}");
    assert_eq!(error(&format!("{url}/refused")), refused(&path()));
    let redirected = error(&url);
    assert!(redirected.ends_with(&format!(": {}", refused(""))), "{redirected}");
}

#[test]
fn an_error_says_which_url_and_why() {
    // Nothing listens at this port. A port that a test closes can stay open for a moment: a program that another test
    // starts has each open socket of this process until its `exec`.
    let url = "http://127.0.0.1:1";
    let refused = error(url);
    assert!(refused.contains(url) && refused.contains("Connection refused"), "{refused}");
    // The server closes the connection with no answer.
    let ended = error(&serve(|_| Vec::new()));
    assert!(ended.ends_with(": connection closed before message completed"), "{ended}");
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
    let (_open, folder) = folder();
    let stop = stop::stop_after(Duration::from_millis(300));
    let (ran, _) = check(&url, &folder, &[], stop);
    assert_eq!(ran, Err(RunError::Stopped));
    assert_eq!(ends.recv_timeout(Duration::from_secs(5)), Ok(false));
}

/// Starts a TLS server that answers `ok`: its port, and the PEM file of the authority that signed its
/// certificate.
fn serve_tls() -> (u16, String) {
    let (config, authority) = tls("127.0.0.1");
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let port = listener.local_addr().expect("an address").port();
    thread::spawn(move || {
        for client in listener.incoming().map_while(Result::ok) {
            let session = ServerConnection::new(Arc::clone(&config)).expect("a session");
            let mut client = StreamOwned::new(session, client);
            // A client that does not trust the certificate sends no request.
            if client.read(&mut [0; 4096]).is_ok() {
                let _ = client.write_all(b"HTTP/1.1 500 No\r\nContent-Length: 2\r\n\r\nok");
            }
        }
    });
    (port, authority)
}

#[test]
fn the_variable_of_node_gives_more_certificates() {
    let (port, authority) = serve_tls();
    let (_open, folder) = folder();
    let own = folder.join("own.pem");
    fs::write(&own, format!("The company\n{authority}")).expect("the folder is open");
    let broken = folder.join("broken.pem");
    let half = "-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n";
    fs::write(&broken, format!("{authority}{half}")).expect("the folder is open");
    let url = format!("https://127.0.0.1:{port}");
    let ran = |path: Option<&Path>| {
        let path = path.map(|path| path.to_string_lossy());
        let variable = path.as_ref().map(|path| ("NODE_EXTRA_CA_CERTS", &**path));
        got(&url, &folder, variable.as_slice())
    };
    let unknown = format!(
        "error sending request for url (https://127.0.0.1:{port}{}): client error (Connect): invalid peer certificate: UnknownIssuer",
        path()
    );
    assert_eq!(ran(None), (unknown.clone(), String::new()));
    assert_eq!(ran(Some(&own)), ("HTTP 500".to_owned(), String::new()));
    // The files of the caller: the code of a server names no other file.
    for (path, why) in [
        (&folder.join("none.pem"), "cannot read "),
        (&broken, "invalid peer certificate"),
        (&PathBuf::from("/etc/hosts"), "cannot read "),
    ] {
        let (text, warning) = ran(Some(path));
        assert_eq!(text, unknown);
        let start =
            format!("Warning: Ignoring extra certs from `{}`, load failed: {why}", path.display());
        assert!(warning.starts_with(&start), "{warning}");
    }
}

/// Starts a proxy: its address, and the first line and the authorization of each request. It answers
/// 502 to a request with an `http:` URL, and `CONNECT` to a port of this machine gives a tunnel. The
/// host `closed.test` gets 403, `secret.test` 407, and `moved.test` a redirect.
fn serve_proxy() -> (String, Receiver<String>) {
    let (sender, seen) = channel();
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let address = listener.local_addr().expect("an address").to_string();
    thread::spawn(move || {
        for client in listener.incoming().map_while(Result::ok) {
            let sender = sender.clone();
            thread::spawn(move || {
                let Some(Got { line, headers, .. }) = read(&client) else { return };
                let user = headers.iter().find(|header| header.starts_with("proxy-authorization"));
                let user = user.map(|user| format!(" {user}")).unwrap_or_default();
                let _ = sender.send(format!("{line}{user}"));
                let mut client = client;
                let status = if line.contains("closed.test") {
                    "403 No"
                } else if line.contains("secret.test") {
                    "407 Who"
                } else if line.contains("moved.test") {
                    "302 Found\r\nLocation: http://aula.test/refused"
                } else if let Some(to) = line.strip_prefix("CONNECT ") {
                    let to = to.split(' ').next().unwrap_or_default();
                    let mut server = TcpStream::connect(to).expect("the server is open");
                    client.write_all(b"HTTP/1.1 200 OK\r\n\r\n").expect("the client is open");
                    let (mut from, mut back) = (
                        client.try_clone().expect("a socket"),
                        server.try_clone().expect("a socket"),
                    );
                    thread::spawn(move || io::copy(&mut back, &mut client));
                    let _ = io::copy(&mut from, &mut server);
                    return;
                } else {
                    "502 No"
                };
                let _ = write!(
                    client,
                    "HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"
                );
            });
        }
    });
    (address, seen)
}

#[test]
fn the_variables_give_a_proxy() {
    let (port, authority) = serve_tls();
    let (_open, folder) = folder();
    let own = folder.join("own.pem");
    fs::write(&own, authority).expect("the folder is open");
    let own = ("NODE_EXTRA_CA_CERTS", &*own.to_string_lossy());
    let direct = serve(|_| b"HTTP/1.1 501 No\r\n\r\n".to_vec());
    let (address, seen) = serve_proxy();
    let proxy = &*format!("http://me:a%20b@{address}");
    // `none`: no request came to the proxy.
    let ran = |url: &str, variables: &[(&str, &str)]| {
        let (text, warning) = got(url, &folder, variables);
        assert_eq!(warning, "");
        (text, seen.try_recv().unwrap_or_else(|_| "none".to_owned()))
    };
    let is = |text: &str, line: &str| (text.to_owned(), line.to_owned());
    let user = "proxy-authorization: basic bwu6ysbi";

    // The proxy, and not this machine, finds the host.
    let sent = is("HTTP 502", &format!("GET http://aula.test{} HTTP/1.1 {user}", path()));
    let url = "http://aula.test";
    assert_eq!(ran(url, &[("HTTP_PROXY", proxy)]), sent);
    assert_eq!(ran(url, &[("http_proxy", proxy), ("HTTP_PROXY", "http://127.0.0.1:8")]), sent);

    let secure = &*format!("https://127.0.0.1:{port}");
    let tunnel = is("HTTP 500", &format!("CONNECT 127.0.0.1:{port} HTTP/1.1 {user}"));
    assert_eq!(ran(secure, &[own, ("HTTPS_PROXY", proxy)]), tunnel);
    assert_eq!(ran(secure, &[own, ("HTTP_PROXY", proxy)]), tunnel);

    let not = is("HTTP 501", "none");
    assert_eq!(ran(&direct, &[("HTTPS_PROXY", proxy)]), not);
    assert_eq!(ran(&direct, &[("http_proxy", ""), ("HTTP_PROXY", proxy)]), not);
    assert_eq!(ran(&direct, &[("HTTP_PROXY", proxy), ("NO_PROXY", "a.test, 127.0.0.1")]), not);

    let why = |url: &str, proxy: &str| ran(url, &[("HTTP_PROXY", proxy)]).0;
    let refused = why("http://moved.test", proxy);
    assert!(refused.ends_with(": this run may not fetch http://aula.test/refused"), "{refused}");
    assert_eq!(why("http://secret.test", proxy), "HTTP 407");
    let closed = why("https://closed.test", proxy);
    assert!(closed.contains("tunnel"), "{closed}");
    // The error has no value: it can have a password.
    for wrong in ["socks5://me:secret@a", "http://me:secret@a:b"] {
        assert_eq!(why(url, wrong), "HTTP_PROXY is not the http: or https: URL of a proxy");
    }
}

#[test]
fn runs_at_the_same_time_keep_their_work() {
    let url = serve(|_| b"HTTP/1.1 501 No\r\n\r\n".to_vec());
    thread::scope(|scope| {
        for _ in 0..4 {
            scope.spawn(|| {
                for _ in 0..10 {
                    assert_eq!(error(&url), "HTTP 501");
                }
            });
        }
    });
}
