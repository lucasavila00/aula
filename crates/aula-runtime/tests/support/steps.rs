//! The steps of the other isolates in the code of a test.

/// Two functions for `main.js`. `goes(host)` gives the function that gives a value to an isolate: a promise of
/// `{ value, printed }`. `serves(task)` is what `serve` gives: `task` gets the value.
pub const STEPS: &str = "
    const goes = (host) => (given) => host.chapters
        .draw({ video: JSON.stringify(given), chapters: [{ cues: [], times: [], keeps: 'timeline' }] })
        .then(({ drawn: [value], printed }) => ({ value, printed }));
    const serves = (task) => ({ video }) => task(JSON.parse(video));
";
