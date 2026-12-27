//! The steps of the other isolates in the code of a test.

/// Three functions for `main.js`. `goes(host)` gives the function that gives a value to an isolate: a promise of
/// `{ value, printed }`. `serves(task)` gives what `serve` gives: `task` gets the value, and gives `{ value, last }`.
/// `opened(host)` opens the project of the working folder, which a run needs before `goes`.
///
/// An isolate does the steps of a check. The project of the check has one video, whose id is the JSON of the value, and whose
/// chapter has one error: the JSON of what `task` gave.
pub const STEPS: &str = r#"
    const place = { file: 'index.ts', line: 1, col: 1 };
    const of = (right) => ({ value: { _tag: 'Right', right }, last: false });
    const projectOf = (id) => ({
        list: { single: true, videos: [{ id, linkId: null, place, chapters: 1, voices: [] }] },
        load: [{ _tag: 'Right', right: {
            title: '', storyboard: '', names: ['0', '1'], ambientMotions: ['off', 'off'], chapters: [], findings: [], thumbnail: [],
            text: { title: { place, parts: [] }, lexicon: { place, entries: [] }, paragraphPauseSeconds: 2, sentencePauseSeconds: 1, chapters: [] },
            look: { narrator: 'aula/george', captions: { on: false, size: 'medium', colors: 'white-on-dark' } },
            background: '#000000',
        } }],
        rules: { playlist: [], repository: [] },
    });
    const goes = (host) => async (given) => {
        const project = projectOf(JSON.stringify(given));
        const build = { site: false, snapshot: false, prebuilt: false };
        const made = await host.checks.project(build, async ({ step }) => of(project[step]), () => {});
        if (made.value._tag === 'Left') throw new Error(JSON.stringify(made.value.left));
        const [{ finding: { rule, message } }] = made.value.right.findings;
        if (rule === 'thrown') throw new Error(message);
        return { value: JSON.parse(message).value, printed: made.printed };
    };
    const serves = (task) => async ({ video }) => {
        const { value, last } = await task(JSON.parse(video));
        const error = { severity: 'error', code: 'step', message: JSON.stringify({ value }), stack: [], related: [] };
        return { value: { _tag: 'Left', left: [error] }, last: last ?? false };
    };
    const opened = (host) => {
        const project = host.project.open(host.env.cwd, 'mix');
        if (project._tag === 'Left') throw new Error(JSON.stringify(project.left));
        return host;
    };
"#;
