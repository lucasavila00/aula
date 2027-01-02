//! Each command of the table: its help, its arguments, and each argument error in its one form.

use aula_diagnostic::Diagnostic;
use aula_runtime::command::{
    Command, CommandLine, CommandName, ExportCaptions, Isolation, command_help, command_list, read,
};

/// Each command with values for its required arguments.
const COMMANDS: [(CommandName, &[&str]); 13] = [
    (CommandName::Install, &[]),
    (CommandName::Check, &[]),
    (CommandName::Timeline, &[]),
    (CommandName::Preview, &["out"]),
    (CommandName::Speak, &["out"]),
    (CommandName::Music, &["out"]),
    (CommandName::Draw, &["a.png"]),
    (CommandName::Export, &["a.mp4"]),
    (CommandName::ExportCloud, &["video", "a.mp4"]),
    (CommandName::Build, &["out"]),
    (
        CommandName::BuildCloud,
        &["out", "--speech-server", "http://127.0.0.1:9", "--cloud", "http://127.0.0.1:9"],
    ),
    (CommandName::Player, &["out"]),
    (CommandName::Daemon, &["stop"]),
];

/// Each option, with a value when it takes one.
const OPTIONS: [&[&str]; 19] = [
    &["--project", "x"],
    &["--video", "x"],
    &["--json"],
    &["--words"],
    &["--text", "x"],
    &["--narrator", "x"],
    &["--track", "x"],
    &["--seed", "x"],
    &["--speech-server", "x"],
    &["--dry-run"],
    &["--no-guides"],
    &["--captions", "off"],
    &["--resolution", "1080"],
    &["--fps", "30"],
    &["--base", "x"],
    &["--copy-cdn"],
    &["--prebuilt"],
    &["--isolation", "process"],
    &["--cloud", "https://a.test"],
];

fn line(args: &[&str]) -> Result<CommandLine, Diagnostic> {
    read(&args.iter().map(|arg| (*arg).to_owned()).collect::<Vec<_>>())
}

fn command(args: &[&str]) -> Command {
    match line(args) {
        Ok(CommandLine::Run(command)) => *command,
        other => panic!("{args:?} is no command: {other:?}"),
    }
}

/// The message and the fix of the error of `args`.
fn error(args: &[&str]) -> (String, String) {
    let error = line(args).expect_err("an argument error");
    assert_eq!(error.code.as_deref(), Some("wrong-argument"));
    (error.message, error.hint.expect("a fix"))
}

/// Whether the command of `base` takes `option`.
fn takes(base: &[&str], option: &[&str]) -> bool {
    line(&[base, option].concat())
        .map_or_else(|error| !error.message.contains(" takes no "), |_| true)
}

#[test]
fn each_command_has_its_help_in_80_columns() {
    for (name, required) in COMMANDS {
        let (help, name) = (command_help(name), name.as_str());
        for args in [&[name, "--help"][..], &[name, "-h"], &["help", name], &[name, "-j", "--help"]]
        {
            assert_eq!(line(args), Ok(CommandLine::Help(help.clone())), "{args:?}");
        }
        let (usage, rest) = help.split_once('\n').expect("more than one line");
        assert!(command_list().contains(&format!("{usage}\n")), "{name}");
        assert!(rest.lines().all(|line| line.chars().count() <= 80), "{name}");
        // The help has each option that the command takes, and no other one.
        let base = [&[name], required].concat();
        for option in OPTIONS {
            let taken = takes(&base, option);
            let listed = rest.lines().any(|line| line.split_whitespace().next() == Some(option[0]));
            assert_eq!(listed, taken, "{name} {option:?}");
            let used = usage.split(['[', ']', ' ']).any(|word| word == option[0]);
            // The usage line has no option that many commands share.
            let shared = ["--project", "--isolation", "--cloud"].contains(&option[0])
                && !base.contains(&option[0]);
            assert_eq!(used, taken && !shared, "{name} {option:?}");
        }
        // The commands that run the code of a video. The process of `build-cloud` is always the sandbox.
        let runs_a_video =
            ["check", "timeline", "preview", "speak", "draw", "export", "build"].contains(&name);
        assert_eq!(takes(&base, &["--isolation", "none"]), runs_a_video, "{name}");
    }
}

#[test]
fn a_wrong_argument_of_a_command_is_an_error() {
    for (name, required) in COMMANDS {
        let name = name.as_str();
        let base = [&[name], required].concat();
        let fails = |more: &[&str], message: &str| {
            let expected = (message.to_owned(), format!("run `aula {name} --help`"));
            assert_eq!(error(&[&base, more].concat()), expected);
        };
        fails(&["--nosuch"], "unknown option --nosuch");
        fails(&["-j"], "unknown option -j");
        let repeated = match name {
            "speak" => "--narrator",
            "music" => "--seed",
            _ => "",
        };
        for option in OPTIONS.into_iter().filter(|option| option[0] != repeated) {
            if takes(&base, option) {
                let given =
                    if base.contains(&option[0]) { option } else { &[option, option].concat() };
                fails(given, &format!("{} is given two times", option[0]));
            } else {
                fails(option, &format!("aula {name} takes no {}", option[0]));
            }
        }
        // The folder of `aula music` is optional.
        for count in 0..required.len() * usize::from(name != "music") {
            let message = error(&base[..=count]).0;
            assert!(message.starts_with("missing "), "{name} {count}: {message}");
        }
        if !["check", "timeline", "preview", "speak"].contains(&name) {
            fails(&["extra"], "unexpected argument extra");
        }
    }
    assert_eq!(error(&["build-cloud", "out"]).0, "missing --cloud");
    let action = error(&["daemon", "start"]).0;
    assert_eq!(action, "aula daemon takes status or stop, and it is start");
    let (message, fix) = error(&["build", "out", "--speech-server", "http://127.0.0.1:9"]);
    assert_eq!(message, "aula build takes --speech-server only with --prebuilt");
    assert_eq!(fix, "add --prebuilt: in a plain site, the browser speaks with the voice of aula");
}

#[test]
fn speak_and_music_take_an_option_more_than_one_time_and_not_with_each_other() {
    let speak = ["speak", "out", "2:131", "--narrator", "acme/zoey", "--narrator", "acme/adam"];
    let speak = command(&speak);
    assert_eq!(speak.positional, ["out", "2:131"]);
    assert_eq!(speak.narrators, ["acme/zoey", "acme/adam"]);
    let phrase = command(&["speak", "out", "--text", "A bank owes deposits."]);
    assert_eq!(phrase.text.as_deref(), Some("A bank owes deposits."));
    let both = |of_video: &[&str]| error(&[&["speak", "out", "--text", "x"], of_video].concat()).0;
    let message = "aula speak takes --text or a video, and this command has --text and";
    assert_eq!(both(&["--video", "banks"]), format!("{message} --video banks"));
    assert_eq!(both(&["2:131"]), format!("{message} the chapter 2:131"));

    assert_eq!(command(&["music", "--json"]).positional, [""; 0]);
    let mixes = ["music", "out", "--track", "minor-94", "--seed", "one", "--seed", "two"];
    assert_eq!(command(&mixes).seeds, ["one", "two"]);
    let list = |option: &str| error(&["music", option, "x"]).0;
    let message =
        |option| format!("aula music takes {option} x only with <out>, the folder of the sounds");
    assert_eq!(list("--track"), message("--track"));
    assert_eq!(list("--seed"), message("--seed"));
}

#[test]
fn a_command_line_with_no_command() {
    assert_eq!(line(&[]), Ok(CommandLine::Nothing(command_list())));
    for help in ["help", "--help", "-h"] {
        assert_eq!(line(&[help]), Ok(CommandLine::Help(command_list())));
    }
    for version in ["--version", "-V"] {
        assert_eq!(line(&[version]), Ok(CommandLine::Version));
    }
    assert_eq!(line(&["--commit"]), Ok(CommandLine::Commit));
    assert_eq!(line(&["--host", "clip"]), Ok(CommandLine::Host("clip".to_owned())));
    assert_eq!(line(&["daemon", "run", "--once"]), Ok(CommandLine::DaemonOnce));
    let daemon = CommandLine::Daemon { socket: "/a/s".to_owned(), max_memory: 9 };
    assert_eq!(line(&["daemon", "run", "/a/s", "9"]), Ok(daemon));
    for (args, message) in [
        (&["daemon", "run"][..], "missing <socket>"),
        (&["daemon", "run", "/a/s"], "missing <max memory>"),
        (&["daemon", "run", "/a/s", "x"], "<max memory> takes a number of bytes, and it is x"),
        (&["daemon", "run", "/a/s", "9", "x"], "unexpected argument x"),
        (&["daemon", "run", "--once", "x"], "unexpected argument x"),
    ] {
        assert_eq!(error(args), (message.to_owned(), "run `aula daemon --help`".to_owned()));
    }
    for (args, message) in [
        (&["script", "."][..], "unknown command script"),
        (&["help", "script"], "unknown command script"),
        (&["help", "check", "x"], "unexpected argument x"),
        (&["--version", "x"], "unexpected argument x"),
        (&["--commit", "1"], "unexpected argument 1"),
        (&["--host"], "missing <function> after --host"),
        (&["--host", "clip", "x"], "unexpected argument x"),
        (&["-j"], "unknown option -j"),
    ] {
        assert_eq!(error(args), (message.to_owned(), "run `aula --help`".to_owned()));
    }
}

#[test]
fn a_value_is_one_of_the_choices_of_its_option() {
    for (args, message) in [
        (&["--fps"][..], "missing <30|60> after --fps"),
        (&["--fps", "24"], "--fps 24 must be one of 30, 60"),
        (&["--fps", "60.0"], "--fps 60.0 must be one of 30, 60"),
        (&["--resolution", "1080p"], "--resolution 1080p must be one of 720, 1080, 1440, 2160"),
        (&["--isolation"], "missing <none|process|sandbox> after --isolation"),
        (&["--isolation", "no"], "--isolation no must be one of none, process, sandbox"),
        (&["--captions", "x"], "--captions x must be one of picture, track, srt, off"),
    ] {
        assert_eq!(error(&[&["export", "a.mp4"], args].concat()).0, message);
    }
    let takes = "--cloud takes an origin, for example https://videos.example.com, and it is";
    for value in ["nope", "https://a.test/path", "ftp://a.test"] {
        assert_eq!(error(&["check", "--cloud", value]).0, format!("{takes} {value}"));
    }
    let given = ["export", "a.mp4", "--fps", "30", "--resolution", "1080", "--captions", "srt"];
    let expected = Command {
        positional: vec!["a.mp4".to_owned()],
        fps: Some(30),
        resolution: Some(1080),
        captions: Some(ExportCaptions::Srt),
        ..Command::new(CommandName::Export)
    };
    assert_eq!(command(&given), expected);
    let given = ["check", "--isolation", "sandbox", "--cloud", "https://a.test"];
    let expected = Command {
        isolation: Some(Isolation::Sandbox),
        cloud: Some("https://a.test".to_owned()),
        ..Command::new(CommandName::Check)
    };
    assert_eq!(command(&given), expected);
    // A file can have the name `-`.
    assert_eq!(command(&["check", "3", "-", "--json"]).positional, ["3", "-"]);
}
