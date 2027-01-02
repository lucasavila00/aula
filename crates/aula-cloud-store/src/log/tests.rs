use super::*;

/// The text of each line that is not written, with `-- <step>` for the start of a step and `!` before an error.
fn texts(log: &Log) -> Vec<String> {
    let text = |StoredLogLine { step, text, error, .. }| match text {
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
fn a_full_log_takes_no_more_lines() {
    let full = "the log has 1.0 MB: the next lines are not kept";
    let more = |log: &mut Log| {
        log.step("store");
        log.line("short");
        log.failed();
        log.errors("why");
    };
    let of_lines = |log: &mut Log| log.line(&"\"".repeat(100));
    let of_errors = |log: &mut Log| log.errors(&"\"".repeat(100));
    let of_steps = |log: &mut Log| log.step(&"s".repeat(100));
    for fill in [of_lines as fn(&mut Log), of_errors, of_steps] {
        let mut log = Log::new();
        more(&mut log);
        assert_eq!(texts(&log), ["-- store", "short", "! store failed:", "! why"]);
        for _ in 0..20_000 {
            fill(&mut log);
        }
        more(&mut log);
        let lines = log.news().lines();
        assert_eq!(lines.last().unwrap().text.as_deref(), Some(full));
        let size: usize = lines.iter().map(StoredLogLine::size).sum();
        assert!((FULL..FULL + 1000).contains(&size), "{size}");
        // The log of a run that goes on after a stop of the server.
        let mut log = Log::after(&lines);
        more(&mut log);
        assert_eq!(texts(&log), [""; 0]);
    }
}
