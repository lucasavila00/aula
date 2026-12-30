use super::*;

/// The result of tries that give `answers`, and then the last one again and again. Also the lines of the log.
async fn wait_for(longest: Duration, answers: &[&str]) -> (String, Vec<String>) {
    let (mut tries, mut lines) = (0, Vec::new());
    let open = async || {
        let answer = answers[tries.min(answers.len() - 1)];
        tries += 1;
        match answer {
            "open" => Ok("open".to_owned()),
            "wrong" => Err(Refused::Wrong("wrong".into())),
            reason => Err(Refused::NotYet(reason.to_owned())),
        }
    };
    let ended = wait_and_say("it", longest, open, |line| lines.push(line)).await;
    (ended.unwrap_or_else(|error| error.to_string()), lines)
}

#[tokio::test(start_paused = true)]
async fn after_5_minutes_the_error_has_the_last_reason() {
    let start = Instant::now();
    let (error, lines) = wait_for(LONGEST, &["refused", "refused", "starting"]).await;
    assert_eq!(error, "it was not ready after 5 minutes: starting");
    assert_eq!(start.elapsed(), LONGEST);
    // One line for each new reason.
    let line = |reason| format!("aula-cloud waits for it, for 5 minutes at most: {reason}");
    assert_eq!(lines, [line("refused"), line("starting")]);
}

#[tokio::test(start_paused = true)]
async fn a_shorter_wait_says_its_time() {
    let (error, lines) = wait_for(Duration::from_secs(30), &["refused"]).await;
    assert_eq!(error, "it was not ready after 30 seconds: refused");
    assert_eq!(lines, ["aula-cloud waits for it, for 30 seconds at most: refused"]);
}

#[tokio::test(start_paused = true)]
async fn what_is_wrong_ends_at_the_first_try() {
    let start = Instant::now();
    assert_eq!(wait_for(LONGEST, &["wrong", "open"]).await, ("wrong".to_owned(), vec![]));
    assert_eq!(start.elapsed(), Duration::ZERO);
}
