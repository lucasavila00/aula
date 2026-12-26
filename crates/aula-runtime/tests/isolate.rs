//! What code in the isolate can do, and what it cannot.

#[path = "support/runs.rs"]
mod runs;
#[path = "support/stop.rs"]
mod stop;
mod support;

use std::collections::BTreeMap;
use std::fs;
use std::os::unix::fs::symlink;
use std::path::Path;
use std::process::Command;
use std::time::{Duration, Instant};

use aula_mobject::color::WHITE;
use aula_mobject::shapes::square;
use aula_runtime::{Disk, Folders, Module, RunError, compile};
use aula_scene::Recording;
use runs::{run_until, run_with, text_in};

fn folders(roots: &[&Path]) -> Folders {
    Folders::open(roots).expect("the folders open")
}

/// Runs `body` as the body of `run`: the text that it returns.
fn text(body: &str) -> Result<String, RunError> {
    text_in(body, folders(&[]))
}

/// The message of the error of `result`, with no stack.
fn message(result: Result<impl std::fmt::Debug, RunError>) -> String {
    let error = result.expect_err("the run fails").to_string();
    error.lines().next().unwrap_or_default().to_owned()
}

/// The host runs other code.
fn the_host_continues() {
    assert_eq!(text("return 1 + 1").as_deref(), Ok("2"));
}

#[test]
fn code_has_no_way_out() {
    // Every global that is not of JavaScript itself.
    let own = "
        const js = /^(Array|ArrayBuffer|Boolean|DataView|Date|Error|Function|Infinity|JSON|Map|Math|NaN|Number|Object|Promise|Proxy|Reflect|RegExp|Set|String|Symbol|WeakMap|WeakRef|WeakSet|undefined|globalThis|eval|parse(Int|Float)|isNaN|isFinite|escape|unescape|(en|de)codeURI(Component)?|BigInt|FinalizationRegistry|Intl|Iterator|Temporal|(Async|Suppressed)?DisposableStack|.*Array|.*Error)$/;
        return Object.getOwnPropertyNames(globalThis).filter((name) => !js.test(name)).sort().join()";
    assert_eq!(
        text(own).as_deref(),
        Ok(
            "TextDecoder,TextEncoder,URL,clearTimeout,console,crypto,performance,queueMicrotask,setTimeout"
        )
    );
}

#[test]
fn a_text_does_not_become_code() {
    for make in [
        "eval('1')",
        "new Function('return 1')",
        "(async () => {}).constructor('return 1')",
        "(function* () {}).constructor('yield 1')",
    ] {
        let error = message(text(&format!("return {make}")));
        assert!(error.starts_with("EvalError: "), "{make}: {error}");
    }
}

#[test]
fn a_printed_text_has_no_control_characters_and_a_limit() {
    let ran =
        |body: &str| run_with(&format!("export const run = () => {{ {body} }}"), &[], folders(&[]));
    let (_, output) = ran(
        "console.log('a\\u001b[31m\\tb\\r\\n', '\\u009bc'); console.error('\\u0007d'); return 0;",
    )
    .expect("the run ends");
    assert_eq!(
        (&*output.stdout.take(), &*output.stderr.take()),
        ("a\\u{1b}[31m\tb\\r\n \\u{9b}c\n", "\\u{7}d\n")
    );
    let thrown = text("throw new Error('no\\u001b[2J')").expect_err("the run fails").to_string();
    assert!(thrown.starts_with("Error: no\\u{1b}[2J\n"), "{thrown}");

    let error = ran("for (;;) console.log('a'.repeat(1e6));").expect_err("the run ends");
    assert_eq!(error, RunError::Printed(16 << 20));
    assert!(error.to_string().contains("more than 16 MB"), "{error}");
}

#[test]
fn an_import_finds_only_the_modules_of_the_program() {
    for (what, name, url) in [
        ("a file", "/etc/passwd", "file:///etc/passwd"),
        ("a file", "file:///etc/passwd", "file:///etc/passwd"),
        ("the files", "node:fs", "node:fs"),
        ("the files", "fs", "fs"),
        ("a connection", "node:net", "node:net"),
        ("a connection", "https://example.com/a.js", "https://example.com/a.js"),
        ("a process", "node:child_process", "node:child_process"),
    ] {
        let expected = format!("Error: there is no module {url}, which file:///main.js imports");
        let dynamic = text(&format!("return import({name:?})"));
        assert_eq!(message(dynamic), expected, "{what}");
        let fixed = format!("import {name:?}; export const run = () => 0");
        assert_eq!(message(run_with(&fixed, &[], folders(&[]))), expected, "{what}");
    }
}

#[test]
fn a_module_runs_from_its_compiled_code_and_v8_refuses_the_code_of_another_text() {
    let run = |text: &'static str, code: Vec<u8>| {
        let module = Module { text: text.into(), code: Some(code.into()) };
        let modules = BTreeMap::from([("main.js".to_owned(), module)]);
        let (host, output) = support::host(folders(&[]));
        support::program(&modules).run(&support::command(), host).map(|_| output.stdout.take())
    };
    let main = "export const run = (_, host) => { host.stdout(new Error().stack); return 0; }";
    let code = compile(main).expect("the text is right");
    let stack = run(main, code).expect("V8 takes the code");
    assert!(stack.contains("file:///main.js:1:"), "{stack}");
    // V8 reads a text of ASCII in place, and copies this one.
    let accents = "export const run = (_, host) => { host.stdout('é → 🎬'); return 0; }";
    let code = compile(accents).expect("the text is right");
    assert_eq!(run(accents, code).as_deref(), Ok("é → 🎬"));
    let code = compile(main).expect("the text is right");
    let other = "export const run = (_, host) => { host.stdout('other'); return 0; }";
    assert_eq!(message(run(other, code)), "Error: V8 refuses the compiled code of file:///main.js");
}

#[test]
fn a_run_with_a_full_heap_fails_and_the_host_continues() {
    for (what, body) in [
        ("the heap", "const all = []; for (;;) all.push({ all: [1, 2, 3] })"),
        ("one large array", "return new Array(1e8).fill(0).length"),
        ("large arrays", "const all = []; for (;;) all.push(new Array(1e6).fill(all.length))"),
        ("texts", "const all = []; for (;;) all.push('é'.repeat(1e6) + all.length)"),
        (
            "caught",
            "for (;;) try { const all = []; for (;;) all.push(new Array(1e5).fill(0)) } catch {}",
        ),
    ] {
        let full = text(body);
        assert!(matches!(full, Err(RunError::Memory(_))), "{what}: {full:?}");
        the_host_continues();
    }
}

#[test]
fn only_the_heap_has_a_limit() {
    let run = |body: &str| {
        let main = format!("export async function run() {{ {body} }}");
        run_with(&main, &[], folders(&[])).map(|(code, _)| code)
    };
    assert_eq!(run("return new Uint8Array(1e9).fill(1)[9]"), Ok(1));
    assert_eq!(run("await new Promise((done) => setTimeout(done, 50)); return 0"), Ok(0));
    // The end of an asynchronous compilation is a task of V8: the run waits for it with no deadline.
    let main = "const own = WebAssembly;
        export async function run() {
            await own.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
            return 0;
        }";
    assert_eq!(run_with(main, &[], folders(&[])).map(|(code, _)| code), Ok(0));
}

#[test]
fn a_stop_ends_each_code_and_the_host_continues() {
    for (what, body) in [
        ("a loop", "for (;;);"),
        ("caught", "for (;;) try { for (;;); } catch {} finally { for (;;); }"),
        ("promises", "for (;;) await null"),
        ("a timer", "await new Promise((done) => setTimeout(done, 1e6))"),
        ("timers", "for (;;) await new Promise((done) => setTimeout(done))"),
        (
            "code that a function of the host calls",
            "console.log(new Proxy({}, { get() { for (;;); } }))",
        ),
        ("a pattern", "return /(a+)+b/.test('a'.repeat(100))"),
    ] {
        let start = Instant::now();
        let main = format!("export async function run() {{ {body} }}");
        let stop = stop::stop_after(Duration::from_millis(300));
        let ran = run_until(stop, None, &main, &[], folders(&[])).map(|(code, _)| code);
        assert_eq!(ran, Err(RunError::Stopped), "{what}");
        assert!(start.elapsed() < Duration::from_secs(5), "{what}");
        the_host_continues();
    }
}

#[test]
fn an_error_ends_the_run() {
    for (body, expected) in [
        ("throw new TypeError('no')", "TypeError: no"),
        ("throw 'text'", "text"),
        (
            "setTimeout(() => { throw new Error('late') }); await new Promise(() => {})",
            "Error: late",
        ),
        (
            "queueMicrotask(() => { throw new Error('micro') }); await new Promise(() => {})",
            "Error: micro",
        ),
        ("Promise.reject(new Error('lost')); await new Promise(() => {})", "Error: lost"),
        ("await new Promise(() => {})", "the run waits for a promise that nothing settles"),
        ("const f = () => f(); f()", "RangeError: Maximum call stack size exceeded"),
    ] {
        assert_eq!(message(text(body)), expected, "{body}");
    }
    let handled = "const p = Promise.reject(1); try { await p } catch (e) { return e }";
    assert_eq!(text(handled).as_deref(), Ok("1"));
    let failure = |main| message(run_with(main, &[], folders(&[])).map(|(code, _)| code));
    assert_eq!(failure("export const run = () => 'a'"), "run of main.js gave no exit code");
    assert_eq!(failure("export const other = 1"), "the program exports no function run");
}

/// An empty folder of the test `name`, with the folders `in` and `out`.
fn folder(name: &str) -> std::path::PathBuf {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join("folders").join(name);
    let _ = fs::remove_dir_all(&folder);
    for name in ["in", "out"] {
        fs::create_dir_all(folder.join(name)).expect("the folder is made");
    }
    folder.canonicalize().expect("the folder is there")
}

#[test]
fn the_code_uses_the_files_of_its_folders() {
    let folder = folder("in-folders");
    let (one, two) = (folder.join("in"), folder.join("out"));
    for (target, link) in [("a/b", "link"), ("none", "dangling"), ("loop", "loop")] {
        symlink(target, one.join(link)).expect("the link is made");
    }
    let body = format!(
        "const {{ fs }} = host;
        const [one, two] = [{one:?}, {two:?}];
        const seen = [];
        fs.mkdir(one + '/a/b');
        fs.mkdir(one + '/a/b');
        fs.writeFile(one + '/a/b/large', new Uint8Array(100000).fill(7));
        fs.writeFile(one + '/a/b/small', new Uint8Array([9, 1, 2, 9]).subarray(1, 3));
        seen.push(fs.readFile(one + '/link/large').length, fs.readFile(one + '/a/../link/small'));
        seen.push(JSON.stringify([fs.readdir(one), fs.readdir(one + '/link')]));
        seen.push(JSON.stringify(['/a/b/small', '/link', '/dangling', '/no', '/a/b/small/no'].map((at) => fs.stat(one + at)?.kind)), fs.stat(one + '/a/b/small').size);
        seen.push(fs.stat(one).kind);
        fs.rename(one + '/a/b/small', two + '/moved');
        seen.push(fs.readFile(two + '/moved'), fs.stat(one + '/a/b/small'));
        fs.rm(one + '/link');
        seen.push(fs.stat(one + '/a/b/large').size);
        fs.rm(one + '/a');
        fs.rm(one + '/a');
        seen.push(fs.readdir(one).map((entry) => entry.name));
        return seen.join(' ');"
    );
    let expected = r#"100000 1,2 [[{"name":"a","kind":"folder"},{"name":"dangling","kind":"link"},{"name":"link","kind":"link"},{"name":"loop","kind":"link"}],[{"name":"large","kind":"file"},{"name":"small","kind":"file"}]] ["file","folder",null,null,null] 2 folder 1,2  100000 dangling,loop"#;
    assert_eq!(text_in(&body, folders(&[&one, &two])).as_deref(), Ok(expected));
}

#[test]
fn an_error_of_a_file_is_that_of_node() {
    let folder = folder("errors");
    let root = folder.join("in");
    fs::create_dir_all(root.join("a/b")).expect("the folder is made");
    fs::write(root.join("f"), "x").expect("the file is made");
    symlink("loop", root.join("loop")).expect("the link is made");
    let body = format!(
        "const {{ fs }} = host;
        const root = {root:?};
        const none = new Uint8Array();
        const lines = [];
        for (const call of [
            () => fs.readFile(root + '/no'), () => fs.readFile(root + '/a'), () => fs.readFile(root + '/f/x'),
            () => fs.readFile(root + '/loop'),
            () => fs.writeFile(root + '/no/x', none), () => fs.writeFile(root + '/a', none),
            () => fs.readdir(root + '/no'), () => fs.readdir(root + '/f'),
            () => fs.stat(root + '/loop'),
            () => fs.mkdir(root + '/f'), () => fs.mkdir(root + '/f/x/y'),
            () => fs.rename(root + '/no', root + '/y'), () => fs.rename(root + '/a', root + '/a/b/c'),
            () => fs.rename(root + '/f', root + '/a'),
        ]) {{
            try {{ call(); lines.push('no error'); }} catch (error) {{
                lines.push(error.code + '|' + error.message.replaceAll(root, ''));
            }}
        }}
        return lines.join('\\n');"
    );
    let expected = [
        "ENOENT|ENOENT: no such file or directory, open '/no'",
        "EISDIR|EISDIR: illegal operation on a directory, read",
        "ENOTDIR|ENOTDIR: not a directory, open '/f/x'",
        "ELOOP|ELOOP: too many symbolic links encountered, open '/loop'",
        "ENOENT|ENOENT: no such file or directory, open '/no/x'",
        "EISDIR|EISDIR: illegal operation on a directory, open '/a'",
        "ENOENT|ENOENT: no such file or directory, scandir '/no'",
        "ENOTDIR|ENOTDIR: not a directory, scandir '/f'",
        "ELOOP|ELOOP: too many symbolic links encountered, stat '/loop'",
        "EEXIST|EEXIST: file already exists, mkdir '/f'",
        "ENOTDIR|ENOTDIR: not a directory, mkdir '/f/x/y'",
        "ENOENT|ENOENT: no such file or directory, rename '/no' -> '/y'",
        "EINVAL|EINVAL: invalid argument, rename '/a' -> '/a/b/c'",
        "EISDIR|EISDIR: illegal operation on a directory, rename '/f' -> '/a'",
    ];
    let folders = text_in(&body, folders(&[&root])).expect("the run passes");
    assert_eq!(folders.lines().collect::<Vec<_>>(), expected);
}

#[test]
fn the_code_reaches_no_file_outside_its_folders() {
    let folder = folder("outside");
    let (inside, outside) = (folder.join("in"), folder.join("out"));
    let secret = outside.join("secret");
    fs::write(&secret, "secret").expect("the file is made");
    fs::write(inside.join("own"), "own").expect("the file is made");
    fs::create_dir(inside.join("sub")).expect("the folder is made");
    fs::create_dir(folder.join("in-too")).expect("the folder is made");
    fs::write(folder.join("in-too/secret"), "secret").expect("the file is made");
    for (target, link) in [
        (secret.as_path(), "absolute"),
        (Path::new("../out/secret"), "relative"),
        (Path::new("../out"), "folder"),
        (Path::new("../out/new"), "dangling"),
        (Path::new("sub/../../out/secret"), "through"),
    ] {
        symlink(target, inside.join(link)).expect("the link is made");
    }

    let paths = [
        "/etc/passwd".to_owned(),
        "etc/passwd".to_owned(),
        "../out/secret".to_owned(),
        String::new(),
        secret.display().to_string(),
        format!("{}/../out/secret", inside.display()),
        format!("{}/./../out/secret", inside.display()),
        format!("{}-too/secret", inside.display()),
        format!("{}/absolute", inside.display()),
        format!("{}/relative", inside.display()),
        format!("{}/folder/secret", inside.display()),
        format!("{}/folder/../out/secret", inside.display()),
        format!("{}/dangling", inside.display()),
        format!("{}/through", inside.display()),
        format!("/proc/self/root{}", secret.display()),
    ];
    let own = inside.join("own");
    for path in &paths {
        for call in [
            "readFile(path)",
            "writeFile(path, new Uint8Array(1))",
            "readdir(path)",
            "mkdir(path + '/made')",
            "rename(own, path + '/made')",
            "stat(path)",
            "rm(path + '/../secret')",
        ] {
            let body = format!(
                "const [path, own] = [{path:?}, {own:?}];
                try {{ host.fs.{call} }} catch (error) {{ return error.code }}
                return 'no error'"
            );
            let result = text_in(&body, folders(&[&inside]));
            assert_eq!(result.as_deref(), Ok("EACCES"), "{call} of {path}");
        }
    }
    // A link itself is in the folder: to remove it does not touch its target.
    let body = format!(
        "host.fs.rm({:?}); host.fs.rm({:?})",
        inside.join("folder"),
        inside.join("relative")
    );
    text_in(&body, folders(&[&inside])).expect("the links go");
    let list = |folder: &Path| fs::read_dir(folder).expect("the folder reads").count();
    assert_eq!((list(&outside), list(&inside)), (1, 5));
    assert_eq!(fs::read(&secret).expect("the file is there"), b"secret");
    assert_eq!(fs::read(&own).expect("the file is there"), b"own");
}

#[test]
fn the_code_only_reads_a_folder_that_it_does_not_change() {
    let folder = folder("read");
    let (inside, outside) = (folder.join("in"), folder.join("out"));
    let (own, kept) = (inside.join("own"), outside.join("kept"));
    fs::write(&own, "own").expect("the file is made");
    fs::write(&kept, "kept").expect("the file is made");
    symlink("../out", inside.join("relative")).expect("the link is made");
    symlink(&outside, inside.join("absolute")).expect("the link is made");
    let run = |call: &str| {
        let body = format!(
            "const [own, inside, outside] = [{own:?}, {inside:?}, {outside:?}];
            try {{ return String(host.fs.{call}) }} catch (error) {{ return error.code }}"
        );
        let files = folders(&[&inside]).and_read(&outside).expect("the folder opens");
        text_in(&body, files)
    };
    assert_eq!(run("readFile(outside + '/kept').length").as_deref(), Ok("4"));
    assert_eq!(run("stat(outside + '/kept').size").as_deref(), Ok("4"));
    assert_eq!(run("readdir(outside).length").as_deref(), Ok("1"));
    for call in [
        "writeFile(outside + '/kept', new Uint8Array(1))",
        "writeFile(outside + '/new', new Uint8Array(1))",
        "mkdir(outside + '/new')",
        "rm(outside + '/kept')",
        "rm(outside)",
        "rename(own, outside + '/new')",
        "rename(own, outside + '/kept')",
        "rename(outside + '/kept', inside + '/new')",
        "writeFile(inside + '/relative/new', new Uint8Array(1))",
        "writeFile(inside + '/absolute/new', new Uint8Array(1))",
        "writeFile(inside + '/../out/new', new Uint8Array(1))",
        "mkdir(inside + '/relative/new')",
        "rm(inside + '/relative/kept')",
        "rename(own, inside + '/relative/new')",
        "rename(inside + '/absolute/kept', inside + '/new')",
    ] {
        assert_eq!(run(call).as_deref(), Ok("EACCES"), "{call}");
    }
    let list = |folder: &Path| fs::read_dir(folder).expect("the folder reads").count();
    assert_eq!((list(&inside), list(&outside)), (3, 1));
    assert_eq!(fs::read(&kept).expect("the file is there"), b"kept");
    // A folder in the other one has two rules for one file.
    for (one, read) in [(&folder, &outside), (&outside, &folder), (&outside, &outside)] {
        let error = folders(&[one]).and_read(read).expect_err("the folders share files");
        assert!(error.to_string().contains("the two folders must be separate"), "{error}");
    }
}

/// Writes a scene of one frame, a square, to `path`.
fn write_scene(path: &Path) {
    let mut recording = Recording::default();
    recording.frame(&[square(2.0).set_fill(WHITE, 1.0)]);
    fs::write(path, recording.scene([0.0; 3]).to_bytes()).expect("the scene is written");
}

/// JavaScript: `job(change)` is a job of `draw.pictures` for the scene `in/scene` of `folder`, with 2
/// pictures in `in/drawn`, and the fields of `change`.
fn job_in(folder: &Path) -> String {
    let inside = folder.join("in");
    format!(
        "const inside = {inside:?};
        const page = {{ folder: 'stills', file: 'sheet.png', cols: 2, rows: 1, width: 427, height: 240,
            tiles: [{{ name: 'a', frame: 0 }}, {{ name: 'b', frame: 0, embed: {{ lines: ['a clip'] }} }}] }};
        const job = (change) => ({{ scene: inside + '/scene', out: inside + '/drawn', guides: false, page, ...change }});
        const failure = (promise) => promise.then(() => 'no error', (error) =>
            [error instanceof Error, error.code, error.message.replaceAll(inside, '')].join('|'));"
    )
}

#[test]
fn a_job_reaches_no_file_outside_the_folders() {
    let folder = folder("draw-outside");
    write_scene(&folder.join("in/scene"));
    write_scene(&folder.join("out/scene"));
    symlink("../out", folder.join("in/link")).expect("the link is made");
    fs::create_dir(folder.join("in/drawn")).expect("the folder is made");
    symlink("../../out", folder.join("in/drawn/linked")).expect("the link is made");
    let body = format!(
        "{}
        const outside = inside + '/../out';
        const clip = {{ picture: outside + '/scene', lines: [] }};
        const codes = [];
        for (const change of [
            {{ scene: outside + '/scene' }}, {{ scene: inside + '/link/scene' }}, {{ scene: '/etc/passwd' }},
            {{ out: outside }}, {{ out: inside + '/link' }},
            {{ page: {{ ...page, folder: '../../../out' }} }}, {{ page: {{ ...page, folder: 'linked' }} }},
            {{ page: {{ ...page, folder: '/tmp' }} }},
            {{ page: {{ ...page, file: '../../../out/sheet.png' }} }},
            {{ page: {{ ...page, tiles: [{{ name: '../../../out/a', frame: 0 }}] }} }},
            {{ page: {{ ...page, tiles: [{{ name: 'a', frame: 0, embed: clip }}] }} }},
        ]) codes.push((await failure(host.draw.pictures(job(change)))).split('|')[1]);
        return codes;",
        job_in(&folder)
    );
    let codes = text_in(&body, folders(&[&folder.join("in")])).expect("the run passes");
    let mut expected = ["EACCES"; 11];
    // The link is there, and cap-std does not follow it: it is no folder.
    expected[6] = "EEXIST";
    assert_eq!(codes, expected.join(","));
    assert_eq!(fs::read_dir(folder.join("out")).expect("the folder reads").count(), 1);
}

#[test]
fn the_jobs_stop_when_the_run_ends() {
    let folder = folder("draw-end");
    write_scene(&folder.join("in/scene"));
    let jobs = format!(
        "{}
        for (let n = 0; n < 2000; n++) void host.draw.pictures(job({{ out: inside + '/drawn/' + n }}));",
        job_in(&folder)
    );
    let drawn = || fs::read_dir(folder.join("in/drawn")).map_or(0, Iterator::count);

    assert_eq!(text_in(&jobs, Disk::default()).as_deref(), Ok("undefined"));
    let count = drawn();
    assert!(count < 2000, "{count} jobs ran");

    let main = format!(
        "export async function run(command, host) {{ {jobs} await new Promise(() => {{}}) }}"
    );
    let stop = stop::stop_after(Duration::from_millis(300));
    let ran = run_until(stop, None, &main, &[], Disk::default()).map(|(code, _)| code);
    assert_eq!(ran, Err(RunError::Stopped));
    let count = drawn();
    assert!(count < 2000, "{count} jobs ran");

    std::thread::sleep(Duration::from_millis(100));
    assert_eq!(drawn(), count, "no job runs after the run");
}

/// JavaScript: `sh(script)` runs a script of the shell, which is ffmpeg in these tests, and `clip(script)`
/// gives it 3 frames of the scene `in/scene` of `folder`.
fn ffmpeg_in(folder: &Path) -> String {
    format!(
        "{}
        const sh = (script) => host.ffmpeg(['-c', script]);
        const clip = (script, change) => host.draw.clip({{ scene: inside + '/scene', out: inside + '/new/a.mp4',
            frames: [0, 0, 0], width: 40, height: 20, captions: [], ffmpeg: ['-c', script], ...change }});
        const json = async (promise) => JSON.stringify(await promise);",
        job_in(folder)
    )
}

#[test]
fn ffmpeg_ends_when_the_run_ends() {
    let folder = folder("ffmpeg-end");
    write_scene(&folder.join("in/scene"));
    let ffmpeg = ffmpeg_in(&folder);
    // `sleep` does not read its input: the pipe of the frames is full.
    for (name, end) in [
        ("returns", "return 0;"),
        ("throws", "throw new Error('no');"),
        ("waits", "await new Promise(() => {});"),
    ] {
        let main = format!(
            "export async function run(command, host) {{
                {ffmpeg}
                const many = {{ frames: Array(100000).fill(0) }};
                const script = (n) => `echo $$ > '${{inside}}/{name}-${{n}}'; exec sleep 600`;
                void sh(script(0));
                void clip(script(1), many);
                while (host.fs.readdir(inside).filter((one) => one.name.startsWith('{name}')).length < 2)
                    await new Promise((done) => setTimeout(done, 5));
                {end}
            }}"
        );
        let start = Instant::now();
        let stop = stop::stop_after(Duration::from_secs(2));
        let ran = run_until(stop, Some("sh"), &main, &[], Disk::default()).map(|(code, _)| code);
        assert_eq!(ran.is_ok(), name == "returns", "{ran:?}");
        assert!(start.elapsed() < Duration::from_secs(8), "the run waits for ffmpeg");
        for n in 0..2 {
            let id = fs::read_to_string(folder.join(format!("in/{name}-{n}"))).expect("it started");
            let sent = Command::new("kill").args(["-0", id.trim()]).output().expect("kill runs");
            assert!(!sent.status.success(), "{name}: the process {n} is there after the run");
        }
    }
}
