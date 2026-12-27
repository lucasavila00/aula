//! Each command of the table: its help, its arguments, and each argument error in its one form.

use aula_command::{Captions, Command, CommandName, Line, command_help, command_list, read};
use aula_diagnostic::Diagnostic;

/// Each command with values for its required arguments.
const COMMANDS: [(CommandName, &[&str]); 10] = [
    (CommandName::Install, &[]),
    (CommandName::Check, &[]),
    (CommandName::Timeline, &[]),
    (CommandName::Preview, &["out"]),
    (CommandName::Draw, &["a.png"]),
    (CommandName::Export, &["a.mp4"]),
    (CommandName::ExportCloud, &["video", "a.mp4"]),
    (CommandName::Build, &["out"]),
    (
        CommandName::BuildCloud,
        &["out", "--speech-server", "http://127.0.0.1:9", "--language", "en"],
    ),
    (CommandName::Player, &["out"]),
];

/// Each option, with a value when it takes one.
const OPTIONS: [&[&str]; 14] = [
    &["--project", "x"],
    &["--video", "x"],
    &["--json"],
    &["--narrator", "x"],
    &["--speech-server", "x"],
    &["--language", "en"],
    &["--dry-run"],
    &["--no-guides"],
    &["--captions", "off"],
    &["--resolution", "1080"],
    &["--fps", "30"],
    &["--base", "x"],
    &["--copy-cdn"],
    &["--prebuilt"],
];

fn line(args: &[&str]) -> Result<Line, Diagnostic> {
    read(&args.iter().map(|arg| (*arg).to_owned()).collect::<Vec<_>>())
}

fn command(args: &[&str]) -> Command {
    match line(args) {
        Ok(Line::Run(command)) => command,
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
            assert_eq!(line(args), Ok(Line::Help(help.clone())), "{args:?}");
        }
        let (usage, rest) = help.split_once('\n').expect("more than one line");
        assert!(command_list().contains(&format!("{usage}\n")), "{name}");
        assert!(rest.lines().all(|line| line.chars().count() <= 80), "{name}");
        // The help has each option that the command takes, and no other one.
        for option in OPTIONS {
            let taken = takes(&[&[name], required].concat(), option);
            let listed = rest.lines().any(|line| line.split_whitespace().next() == Some(option[0]));
            assert_eq!(listed, taken, "{name} {option:?}");
            let used = usage.split(['[', ']', ' ']).any(|word| word == option[0]);
            assert_eq!(used, taken && option[0] != "--project");
        }
        let program = !["install", "build-cloud", "export-cloud", "player"].contains(&name);
        assert_eq!(help.contains("\n  --isolation <none|process|sandbox>"), program, "{name}");
        assert_eq!(
            help.contains("\n  --cloud <origin>"),
            program || name == "build-cloud",
            "{name}"
        );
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
        for option in OPTIONS {
            if takes(&base, option) {
                let given =
                    if base.contains(&option[0]) { option } else { &[option, option].concat() };
                fails(given, &format!("{} is given two times", option[0]));
            } else {
                fails(option, &format!("aula {name} takes no {}", option[0]));
            }
        }
        for count in 0..required.len() {
            let message = error(&base[..=count]).0;
            assert!(message.starts_with("missing "), "{name} {count}: {message}");
        }
        if !["check", "timeline", "preview"].contains(&name) {
            fails(&["extra"], "unexpected argument extra");
        }
    }
    assert_eq!(error(&["build-cloud", "out"]).0, "missing --language");
    let (message, fix) = error(&["build", "out", "--speech-server", "http://127.0.0.1:9"]);
    assert_eq!(message, "aula build takes --speech-server only with --prebuilt");
    assert_eq!(fix, "add --prebuilt: in a plain site, the browser speaks with the voice of aula");
}

#[test]
fn a_command_line_with_no_command() {
    assert_eq!(line(&[]), Ok(Line::Nothing(command_list())));
    for help in ["help", "--help", "-h"] {
        assert_eq!(line(&[help]), Ok(Line::Help(command_list())));
    }
    for version in ["--version", "-V"] {
        assert_eq!(line(&[version]), Ok(Line::Version));
    }
    for (args, message) in [
        (&["script", "."][..], "unknown command script"),
        (&["help", "script"], "unknown command script"),
        (&["help", "check", "x"], "unexpected argument x"),
        (&["--version", "x"], "unexpected argument x"),
        (&["-j"], "unknown option -j"),
    ] {
        assert_eq!(error(args), (message.to_owned(), "run `aula --help`".to_owned()));
    }
}

#[test]
fn a_value_is_one_of_the_choices_of_its_option() {
    for (args, message) in [
        (&["--fps"][..], "missing <30|60> after --fps"),
        (&["--fps", "x"], "--fps x is not a number"),
        (&["--fps", "24"], "--fps 24 must be one of 30, 60"),
        (&["--resolution", "999"], "--resolution 999 must be one of 720, 1080, 1440, 2160"),
        (&["--captions", "x"], "--captions x must be one of picture, track, srt, off"),
    ] {
        assert_eq!(error(&[&["export", "a.mp4"], args].concat()).0, message);
    }
    for (args, message) in [
        (["--fps", "24"], "--fps 24 must be one of 30, 60"),
        (["--resolution", "1440"], "--resolution 1440 must be one of 720, 1080"),
        (["--resolution", "2160"], "--resolution 2160 must be one of 720, 1080"),
        (["--captions", "srt"], "--captions srt must be one of picture, track, off"),
    ] {
        assert_eq!(error(&[&["export-cloud", "video", "a.mp4"], &args[..]].concat()).0, message);
    }
    let given = ["export", "a.mp4", "--fps", "30", "--resolution", "1080", "--captions", "srt"];
    let expected = Command {
        positional: vec!["a.mp4".to_owned()],
        fps: Some(30),
        resolution: Some(1080),
        captions: Some(Captions::Srt),
        ..Command::new(CommandName::Export)
    };
    assert_eq!(command(&given), expected);
    // A file can have the name `-`.
    assert_eq!(command(&["check", "3", "-", "--json"]).positional, ["3", "-"]);
}
