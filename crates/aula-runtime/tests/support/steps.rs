//! The steps of a check in the code of a test.

use std::collections::BTreeMap;

use aula_runtime::Module;

/// JavaScript for `main.js`: `steps(ids, task)` gives what `serve` gives. The project has the videos `ids`, each with one
/// chapter, or with `chapters` ones. `task` gets the id of a video and does the step of its chapter in another isolate. It gives `{ value, last }`,
/// and the value is the message of an error of the chapter, as JSON. `first` replaces steps of the first isolate.
const STEPS: &str = r#"
    export const provided = {};
    // The names are gone when a function of the program runs.
    const { setTimeout, TextDecoder } = globalThis;
    const place = { file: 'index.ts', line: 1, col: 1 };
    const right = (right) => ({ value: { _tag: 'Right', right }, last: false });
    const left = (message, last) => ({
        value: { _tag: 'Left', left: [{ severity: 'error', code: 'step', message, stack: [], related: [] }] },
        last: last ?? false,
    });
    const loaded = {
        title: '', storyboard: '', names: ['0', '1'], ambientMotions: ['off', 'off'], chapters: [], findings: [],
        text: { title: { place, parts: [] }, lexicon: { place, entries: [] }, paragraphPauseSeconds: 2, sentencePauseSeconds: 1, chapters: [] },
        look: { narrator: 'aula/george', captions: { on: false, size: 'medium', colors: 'white-on-dark' } },
        background: '#000000',
    };
    const steps = (ids, task, first, chapters = 1) => {
        const own = {
            list: () => right({
                root: 'playlist', title: '', playlists: [{ id: 'all', title: '' }],
                videos: ids.map((id) => ({ id, linkId: null, playlist: 'all', place, module: place.file, entryTheme: false, chapters, narrator: 'aula/george' })),
            }),
            load: ({ videos }) => right(videos.map(() => ({
                _tag: 'Right',
                right: { ...loaded, names: loaded.names.slice(0, chapters + 1), ambientMotions: loaded.ambientMotions.slice(0, chapters + 1) },
            }))),
            thumbnail: () => ({ ...right({ diagnostics: [], pictures: [] }), bytes: [new Uint8Array()] }),
            rules: () => right({ playlist: [], project: [] }),
            ...first,
        };
        return async (step) => {
            if (own[step.step] != null) return await own[step.step](step);
            const { value, last } = await task(step.video);
            return left(JSON.stringify(value), last);
        };
    };
"#;

/// The program whose code is `STEPS` and `main`.
pub fn modules(main: &str) -> BTreeMap<String, Module> {
    [("main.js".to_owned(), format!("{STEPS}{main}").into())].into()
}
