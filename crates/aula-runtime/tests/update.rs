//! The opening of a project: the notice of a later version of aula. The server of this test answers in place of npm.

use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::{env, fs, process, thread};

use crate::tls::tls;
use crate::{project, support};
use aula_runtime::Folders;
use aula_runtime::command::{Command, CommandName};
use rustls::{ServerConnection, StreamOwned};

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

/// The first command asks npm. Each next one has the notice that the program is out of date, and does not ask.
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
    for (name, text) in [
        ("aula.json", &*project::aula_json::<&str>(&[("v", &[])])),
        project::THEME,
        ("index.ts", ""),
    ] {
        fs::write(folder.join(name), text).expect("a file");
    }
    // The code waits for the answer of npm: a command does not.
    let main = "export const provided = {};
        const { setTimeout } = globalThis;
        export async function serve(declared, host) {
            for (let left = 1000; left > 0 && !host.project.exists('node_modules/.cache/aula/update.json'); left--)
                await new Promise((resolve) => setTimeout(resolve, 5));
            const left = [{ severity: 'error', message: 'the command', stack: [], related: [] }];
            return async () => ({ value: { _tag: 'Left', left }, last: false });
        }";
    let modules = BTreeMap::from([("main.js".to_owned(), main.to_owned().into())]);
    let out = env::temp_dir().join(format!("aula-runtime-update-out-{}", process::id()));
    fs::create_dir(&out).expect("a folder");
    let out = out.canonicalize().expect("the folder is there");
    let ended = |name: CommandName| {
        let folders = Folders::open([&folder, &out]).expect("the folders open");
        let (mut host, output) = support::host(folders);
        host.cwd = folder.to_string_lossy().into_owned();
        host.variables.insert("HTTPS_PROXY".to_owned(), proxy.clone());
        host.extra_certificates = Some(own.clone());
        let mut command = Command::new(name);
        let first = match name {
            CommandName::Draw => Some("a.png".into()),
            CommandName::BuildCloud | CommandName::Speak => {
                Some(out.to_string_lossy().into_owned())
            }
            _ => None,
        };
        command.positional.extend(first);
        let program = support::program(&modules);
        let code = program.run(&command, host);
        (code, output.stderr.take(), program.notice.get().cloned())
    };
    let outdated = "aula 1.0.0 is out of date: 9.0.0 is the latest. Run npx -y @beff/aula-cli@latest install and read the changelogs.";
    for notice in [None, Some(outdated)] {
        let (code, messages, said) = ended(CommandName::Check);
        assert_eq!((code, said.as_deref()), (Ok(1), notice));
        assert!(messages.ends_with("error: the command\n"), "{messages}");
    }
    fs::remove_file(folder.join("aula.json")).expect("the file goes");
    for (name, code) in [
        (CommandName::Check, 1),
        (CommandName::Speak, 1),
        (CommandName::Draw, 1),
        // Its result has the error.
        (CommandName::BuildCloud, 0),
    ] {
        let (ran, messages, said) = ended(name);
        assert_eq!((ran, said.as_deref()), (Ok(code), Some(outdated)), "{name:?}");
        assert!(messages.contains("no-aula-json"), "{messages}");
    }
    assert_eq!(requests.load(Ordering::SeqCst), 1);
    fs::remove_dir_all(folder).expect("the folder goes");
    fs::remove_dir_all(out).expect("the folder goes");
}
