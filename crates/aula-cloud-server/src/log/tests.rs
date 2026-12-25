use std::fs;

use aula_git_server::RepositoryId;

use super::*;
use crate::projects::ProjectId;

fn build() -> BuildId {
    let project = RepositoryId::parse("00000000-0000-4000-8000-000000000000").unwrap();
    BuildId::of(&ProjectId::of(project), "c", 1)
}

/// The text of each line, with `-- <step>` for the start of a step and `!` before an error.
fn texts(files: &Files, id: &BuildId) -> Vec<String> {
    let lines = files.log(id, 0).unwrap().0.into_iter();
    let text = |LogLine { step, text, level, .. }| match text {
        Some(text) => format!("{}{text}", if level == Some(LogLevel::Error) { "! " } else { "" }),
        None => format!("-- {step}"),
    };
    lines.map(text).collect()
}

#[test]
fn a_line_is_only_text() {
    for (line, expected) in [
        ("\u{1b}[1;31merror\u{1b}[0m: no", "error: no"),
        ("\u{1b}]8;;https://a.test\u{1b}\\a link\u{1b}]8;;\u{7}.", "a link."),
        ("10%\r50%\r100%\r", "100%"),
        ("a\0\u{8}\u{7f}\u{9b}b\tc", "ab\tc"),
        ("a\u{202e}b\u{2066}c\u{2028}d", "abcd"),
        ("<script>alert(1)</script>", "<script>alert(1)</script>"),
        ("\u{1b}[", ""),
        ("{\"at\":\"\",\"step\":\"x\"}", "{\"at\":\"\",\"step\":\"x\"}"),
    ] {
        assert_eq!(plain(line), expected);
    }
    // A line cannot end its record and start another one.
    let folder = tempfile::tempdir().unwrap();
    let (files, id) = (Files::open(folder.path()).unwrap(), build());
    let mut log = Log::open(&files, &id).unwrap();
    log.line("a\n{\"at\":\"2026-01-01T00:00:00Z\",\"step\":\"wait\",\"text\":\"b\"}");
    assert_eq!(files.log(&id, 0).unwrap().0.len(), 1);
}

#[test]
fn a_line_of_the_check_says_its_problem() {
    for (line, expected) in [
        ("  12:3 warning[layout-overlap]: the label", Some(LogLevel::Warning)),
        ("  12 error[js]: a broken chapter", Some(LogLevel::Error)),
        ("error: no scene", Some(LogLevel::Error)),
        ("  24 note[unknown]: \"insured\"", None),
        ("one: 0 errors, 2 warnings, 0 open moves, 0 notes", None),
        ("a warning of the code", None),
    ] {
        assert_eq!(level(line), expected, "{line}");
    }
}

#[test]
fn a_log_continues_after_a_stop_and_gives_only_the_next_lines() {
    let folder = tempfile::tempdir().unwrap();
    let (files, id) = (Files::open(folder.path()).unwrap(), build());
    assert!(texts(&files, &id).is_empty());
    let mut log = Log::open(&files, &id).unwrap();
    log.step("npm ci");
    log.line("one");
    let (_, next) = files.log(&id, 0).unwrap();
    log.line("two");
    let (lines, end) = files.log(&id, next).unwrap();
    assert_eq!(lines.iter().map(|line| line.text.as_deref()).collect::<Vec<_>>(), [Some("two")]);
    assert_eq!(files.log(&id, end).unwrap().1, end);
    drop(log);

    // The computer stops in the middle of a line.
    let path = folder.path().join("files").join(key(&id));
    let text = fs::read(&path).unwrap();
    fs::write(&path, [&*text, b"{\"at\":\"2026"].concat()).unwrap();
    assert_eq!(files.log(&id, end).unwrap().1, end);
    let mut log = Log::open(&files, &id).unwrap();
    log.errors("the server stopped\nretry");
    assert_eq!(texts(&files, &id), ["-- npm ci", "one", "two", "! the server stopped", "! retry"]);
    assert_eq!(files.log(&id, end).unwrap().0[0].step, "npm ci");
}

#[test]
fn a_log_does_not_grow_over_its_limit() {
    let folder = tempfile::tempdir().unwrap();
    let (files, id) = (Files::open(folder.path()).unwrap(), build());
    let mut log = Log::open(&files, &id).unwrap();
    log.step("aula build");
    for _ in 0..20_000 {
        log.line(&"\"".repeat(100));
    }
    log.step("aula mix");
    log.line("short");
    log.errors("aula mix failed:\nwhy");
    let texts = texts(&files, &id);
    let end = &texts[texts.len() - 4..];
    let full = "the log has more than 1 MB: the next lines are not kept";
    assert_eq!(end, [full, "-- aula mix", "! aula mix failed:", "! why"]);
    log.errors(&"a\n".repeat(100_000));
    let size = fs::metadata(folder.path().join("files").join(key(&id))).unwrap().len();
    assert!((900_000..=MOST).contains(&size), "{size}");
}
