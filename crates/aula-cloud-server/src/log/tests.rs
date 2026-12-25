use super::*;

/// The text of each line that is not written, with `-- <step>` for the start of a step and `!` before an error.
fn texts(log: &Log) -> Vec<String> {
    let text = |Line { step, text, error, .. }| match text {
        Some(text) => format!("{}{text}", if error { "! " } else { "" }),
        None => format!("-- {step}"),
    };
    log.news().lines().into_iter().map(text).collect()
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
fn a_log_does_not_grow_over_its_limit() {
    let mut log = Log::new();
    log.step("aula build");
    for _ in 0..20_000 {
        log.line(&"\"".repeat(100));
    }
    log.step("aula mix");
    log.line("short");
    log.errors("aula mix failed:\nwhy");
    let texts = texts(&log);
    let end = &texts[texts.len() - 4..];
    let full = "the log has more than 1 MB: the next lines are not kept";
    assert_eq!(end, [full, "-- aula mix", "! aula mix failed:", "! why"]);
    log.errors(&"a\n".repeat(100_000));
    let lines = log.news().lines();
    let size =
        lines.iter().map(|line| ROW + line.step.len() + line.text.as_ref().map_or(0, String::len));
    let size: usize = size.sum();
    assert!((900_000..=MOST).contains(&size), "{size}");
}
