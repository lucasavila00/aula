//! The steps of a check in the code of a test.

use std::collections::BTreeMap;

use aula_runtime::Module;

/// JavaScript for `main.js`: `steps(ids, task)` gives what `serve` gives. `ids` are videos of `aula.json`, each with only
/// its intro, or with `chapters` chapters, the intro too. `task` gets the `localId` of a video and the number of a
/// chapter, and does the step of the chapter in another isolate. It gives `{ value, last }`, and the value is the message of an error of the chapter, as JSON. `first` replaces steps of the first isolate.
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
        title: '', names: ['0'], ambientMotions: ['off'], chapters: [], findings: [],
        text: { title: { place, parts: [] }, lexicon: { place, entries: [] }, speakTitle: true, speakHeadings: true, paragraphPauseSeconds: 2, sentencePauseSeconds: 1, chapters: [] },
        look: { narrator: 'aula/george', captions: { on: false, size: 'medium', colors: 'white-on-dark' } },
        background: '#000000',
    };
    const steps = (ids, task, first, chapters = 1) => {
        const own = {
            list: () => right(ids.map((localId) => ({ _tag: 'Right', right: { localId, narrator: 'aula/george' } }))),
            load: ({ localIds }) => right(localIds.map(() => ({
                _tag: 'Right',
                right: { ...loaded, names: Array.from({ length: chapters }, (_, at) => `${at}`), ambientMotions: Array(chapters).fill('off') },
            }))),
            thumbnail: () => ({ ...right({ diagnostics: [], pictures: [] }), bytes: [new Uint8Array()] }),
            rules: () => right({ playlist: [], project: [] }),
            ...first,
        };
        return async (step) => {
            if (own[step.step] != null) return await own[step.step](step);
            const { value, last } = await task(step.localId, step.chapter);
            return left(JSON.stringify(value), last);
        };
    };
"#;

/// The program whose code is `STEPS` and `main`.
pub fn modules(main: &str) -> BTreeMap<String, Module> {
    [("main.js".to_owned(), format!("{STEPS}{main}").into())].into()
}
