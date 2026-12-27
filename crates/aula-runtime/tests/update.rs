//! The opening of a project: the notice of a later version of aula. The server of this test answers in place of npm.

mod support;
#[path = "support/tls.rs"]
mod tls;

use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::{env, fs, process, thread};

use aula_command::{Command, CommandName};
use aula_runtime::Folders;
use rustls::{ServerConnection, StreamOwned};
use tls::tls;

/// Starts a proxy that is also the server of npm: its URL, the number of its requests, and the PEM file of its authority.
fn serve_npm() -> (String, Arc<AtomicU32>, String) {
    let (config, authority) = tls("registry.npmjs.org");
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let url = format!("http://{}", listener.local_addr().expect("an address"));
    let count = Arc::new(AtomicU32::new(0));
    let requests = Arc::clone(&count);
    thread::spawn(move || {
        for mut client in listener.incoming().map_while(Result::ok) {
            let lines = BufReader::new(&client).lines().map_while(Result::ok);
            let lines: Vec<String> = lines.take_while(|line| !line.is_empty()).collect();
            assert!(lines[0].starts_with("CONNECT registry.npmjs.org:443 "), "{lines:?}");
            client.write_all(b"HTTP/1.1 200 OK\r\n\r\n").expect("the client is open");
            let session = ServerConnection::new(Arc::clone(&config)).expect("a session");
            let mut client = StreamOwned::new(session, client);
            let mut request = [0; 4096];
            let length = client.read(&mut request).expect("a request");
            let request = String::from_utf8_lossy(&request[..length]);
            assert!(request.starts_with("GET /@beff/aula-cli/latest HTTP/1.1"), "{request}");
            requests.fetch_add(1, Ordering::SeqCst);
            let answer = r#"{"name":"@beff/aula-cli","version":"9.0.0"}"#;
            let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n", answer.len());
            client.write_all(format!("{head}{answer}").as_bytes()).expect("the client is open");
        }
    });
    (url, count, authority)
}

/// The first command asks npm. The next one says that the program is out of date, after its other output, and does not ask.
#[test]
fn npm_is_asked_one_time_and_the_next_command_says_it() {
    let folder = env::temp_dir().join(format!("aula-runtime-update-{}", process::id()));
    fs::create_dir_all(folder.join("node_modules/@beff/aula")).expect("a folder");
    let folder = folder.canonicalize().expect("the folder is there");
    fs::write(folder.join("node_modules/@beff/aula/package.json"), r#"{ "version": "1.0.0" }"#)
        .expect("a file");
    let (proxy, requests, authority) = serve_npm();
    let own = folder.join("own.pem");
    fs::write(&own, authority).expect("a file");
    let main = format!(
        "export const provided = {{}};
        export async function run(command, host) {{
            const {{ left }} = host.project.open('{0}', command.name);
            while (host.fs.stat('{0}/node_modules/.cache/aula/update.json') == null && performance.now() < 5000)
                await new Promise((resolve) => setTimeout(resolve, 5));
            host.stdout(left[0].code);
            host.stderr('the command\\n');
            return 1;
        }}",
        folder.display()
    );
    let modules = BTreeMap::from([("main.js".to_owned(), main.into())]);
    let run = |command: CommandName| {
        let (mut host, output) = support::host(Folders::open([&folder]).expect("the folder opens"));
        host.variables.extend([
            ("NODE_USE_ENV_PROXY".to_owned(), "1".to_owned()),
            ("HTTPS_PROXY".to_owned(), proxy.clone()),
            ("NODE_EXTRA_CA_CERTS".to_owned(), own.to_string_lossy().into_owned()),
        ]);
        let code =
            support::program(&modules).run(&Command { name: command, ..support::command() }, host);
        assert_eq!(code, Ok(1));
        (output.stdout.take(), output.stderr.take())
    };
    let ran = |command: CommandName| {
        let (code, messages) = run(command);
        assert_eq!(code, "no-aula-json");
        messages
    };
    let own = "the command\n";
    let outdated = "aula 1.0.0 is out of date: 9.0.0 is the latest. Run npx -y @beff/aula-cli@latest install and read the changelogs.\n";
    assert_eq!(ran(CommandName::Build), own);
    assert_eq!(ran(CommandName::Build), format!("{own}{outdated}"));
    // The output of `mix` is for a server.
    let (_, messages) = run(CommandName::Mix);
    assert!(messages.contains("no-aula-json") && !messages.contains(outdated), "{messages}");
    assert_eq!(requests.load(Ordering::SeqCst), 1);
    fs::remove_dir_all(folder).expect("the folder goes");
}
