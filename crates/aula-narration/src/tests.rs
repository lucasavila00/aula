//! The readings, the script and the problems of a text with the real models of the G2P, and the level of the music under
//! the real voice (`music`). The files come from the asset cache. A file that is not there is downloaded one time.

mod music;

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, LazyLock};
use std::{env, fs};

use aula_cdn::{Download, Pin};
use aula_contract::{NarrationLanguage, WordSounds};
use aula_diagnostic::{Diagnostic, Severity};
use aula_voice_g2p::parity;
use aula_voice_tts::tokens::Tokens;
use aula_voices::live_voice;
use aula_voices::text_models::text_model;
use cached_dag::{Disk, LockFiles};
use serde_json::{Value, json};
use tokio::runtime;

use crate::lexicon::{self, FrontEnd};
use crate::script::{
    Lexicon, OnUnclear, Script, ScriptCue, SpokenSentence, VideoText, page_sentences,
};
use crate::stored::SpeechKey;
use crate::unclear::{Source, UnclearWord, of_text, to_copy};
use crate::voice::{LiveVoice, Models};

const EN: NarrationLanguage = NarrationLanguage::En;
const PT: NarrationLanguage = NarrationLanguage::PtBr;
const ES: NarrationLanguage = NarrationLanguage::Es;

/// The asset cache.
fn cache() -> PathBuf {
    aula_cdn::asset_cache(env::var_os("AULA_CACHE"), &env::home_dir().unwrap())
}

/// The bytes of `file` in the asset cache. Of the tests that need a file that is not there, one downloads it, and the others
/// wait for it.
fn cached(file: &Pin) -> Vec<u8> {
    let (cache, file) = (cache(), aula_cdn::hosted_file(file, None));
    let url = file.url();
    let disk: Arc<dyn LockFiles> = Arc::new(Disk::default());
    let runtime = runtime::Builder::new_current_thread().enable_time().build().unwrap();
    let started = Download::start(&disk, &cache, &file, Path::metadata);
    if let Some(mut download) = runtime.block_on(started).unwrap() {
        let got = Command::new("curl").args(["-sSfL", &url]).output().unwrap();
        assert!(got.status.success(), "{url}: {}", String::from_utf8_lossy(&got.stderr));
        download.write(&got.stdout).unwrap();
        assert!(download.finish().unwrap(), "{url} has the wrong SHA-256");
    }
    fs::read(cache.join(file.cache_path())).unwrap()
}

/// The voice of a language, with the file of its G2P. The tests share the models.
struct Model(LiveVoice);

impl Model {
    fn of(language: NarrationLanguage) -> Model {
        static MODELS: LazyLock<Arc<Models>> = LazyLock::new(Arc::default);
        cached(&text_model(language));
        Model(LiveVoice::new(
            language,
            cache(),
            Arc::clone(&MODELS),
            Arc::new(cached_dag::Disk::default()),
        ))
    }

    /// The phonemes of the sentence `text` from the G2P.
    fn read(&self, text: &str) -> String {
        self.0.reads(|model| model.reader().phonemes(text)).unwrap()
    }

    /// The phonemes and the token ids that the voice gets for `text`, with the pads.
    fn tokens(&self, text: &str) -> (String, Vec<u32>) {
        let Tokens { ids, phonemes, .. } = Tokens::of(&self.read(text));
        (phonemes, ids)
    }

    fn phonemes(&self, text: &str) -> String {
        self.tokens(text).0
    }

    fn script(&self, text: Value) -> Script {
        let text: VideoText = serde_json::from_value(text).unwrap();
        let parts = (0..text.parts()).map(|part| self.0.read(&text, part).unwrap()).collect();
        text.script(parts, self.0.language)
    }

    /// The unclear words of a paragraph with the text `text`.
    fn unclear(&self, text: &str) -> Vec<String> {
        let script = self.script(video("Yes", &[], "Yes", &[text]));
        unclear(script).pop().unwrap()
    }
}

/// The words of each chapter of `script` with a warning: `unknown word`, `unsure word` or `name word`.
fn unclear(script: Script) -> Vec<Vec<String>> {
    let line = |UnclearWord { word, warning }: UnclearWord| {
        assert_eq!((warning.is_error(), warning.code.as_deref()), (false, Some("sound-unclear")));
        let kinds = [("unknown", "not know"), ("unsure", "not sure"), ("name", "can be a name")];
        let kind = kinds.iter().find(|(_, why)| warning.message.contains(why));
        format!("{} {word}", kind.unwrap().0)
    };
    script.unclear.into_iter().map(|words| words.into_iter().map(line).collect()).collect()
}

/// The parts of a `say`: `written=sounds|text|…`, where a part with a `=` is a `pronounce` word.
fn parts(text: &str) -> Value {
    text.split('|')
        .map(|part| match part.split_once('=') {
            Some((text, ipa)) => json!({ "text": text, "ipa": ipa }),
            None => json!({ "text": part }),
        })
        .collect()
}

/// A text at `line`.
fn say(line: u32, text: &str) -> Value {
    json!({ "place": place(line), "parts": parts(text) })
}

fn place(line: u32) -> Value {
    json!({ "file": "video.ts", "line": line, "col": 1 })
}

/// A video whose title and lexicon are at line 2, with an intro at line 1 that is only the title, and one chapter: its heading
/// at line 3 and one paragraph, whose says start at line 5.
fn video(title: &str, lexicon: &[(&str, &str)], heading: &str, says: &[&str]) -> Value {
    let entries: Vec<_> =
        lexicon.iter().map(|(word, ipa)| json!({ "word": word, "ipa": ipa })).collect();
    let says: Vec<_> = says.iter().zip(5..).map(|(text, line)| say(line, text)).collect();
    json!({
        "lexicon": { "place": place(2), "entries": entries },
        "speakTitle": true,
        "speakHeadings": true,
        "paragraphPauseSeconds": 1.0,
        "sentencePauseSeconds": 0.5,
        "chapters": [{ "place": place(1), "headingParts": parts(title), "paragraphs": [] }, {
            "place": place(3),
            "headingParts": parts(heading),
            "paragraphs": [{ "place": place(4), "says": says }],
        }],
    })
}

/// The code, the line and the message of each error.
fn errors(problems: &[Diagnostic]) -> Vec<(&str, u32, &str)> {
    let error = |d: &Diagnostic| assert_eq!(d.severity, Severity::Error);
    problems.iter().for_each(error);
    let line = |d: &Diagnostic| d.location.as_ref().unwrap().line;
    problems.iter().map(|d| (d.code.as_deref().unwrap_or(""), line(d), &*d.message)).collect()
}

/// The cues of `script`, which has no problem: the title, the heading and the paragraph.
fn cues(script: Script) -> [ScriptCue; 3] {
    assert_eq!(script.lexicon, []);
    assert_eq!(script.texts.concat(), []);
    script.cues.concat().try_into().unwrap()
}

/// The texts of `data` that are already the words of a person, with their phonemes from the Python model: no digit, sign or
/// word of aula's lexicon.
fn python(data: &str, language: NarrationLanguage) -> Vec<(&str, &str)> {
    let rows = data.lines().filter(|line| !line.is_empty());
    let rows = rows.map(|line| {
        let mut row = line.split('\t');
        (row.next().unwrap(), row.next().unwrap_or(""))
    });
    let words = |text: &str| {
        let same = |said: &str| said.split_whitespace().eq(text.split_whitespace());
        let said = lexicon::say(text, FrontEnd::of(language));
        said.is_ok_and(|(said, given)| given.is_empty() && same(&said))
    };
    rows.filter(|(text, _)| text.contains(char::is_alphabetic) && words(text)).collect()
}

#[test]
fn the_english_voice_gets_the_phonemes_of_python() {
    let en = Model::of(EN);
    let rows = python(parity::ENGLISH, EN);
    assert_eq!(rows.len(), 960);
    for (text, phonemes) in rows {
        assert_eq!(en.read(text), phonemes, "{text}");
    }
    for text in ["", " ", "\n\t "] {
        assert_eq!(en.phonemes(text), "");
    }
}

/// A symbol that is not in the token table is dropped, as the tokenizer of aula-voice does.
fn has_the_tokens_of_python(language: NarrationLanguage, data: &str, count: usize) {
    let model = Model::of(language);
    let rows = python(data, language);
    assert_eq!(rows.len(), count);
    for (text, phonemes) in rows {
        assert_eq!(model.tokens(text).1, Tokens::of(phonemes).ids, "{text}");
    }
}

#[test]
fn the_portuguese_voice_gets_the_tokens_of_python() {
    has_the_tokens_of_python(PT, parity::PORTUGUESE, 317);
}

#[test]
fn the_spanish_voice_gets_the_tokens_of_python() {
    has_the_tokens_of_python(ES, parity::SPANISH, 280);
}

#[test]
fn english_texts_have_their_phonemes() {
    let en = Model::of(EN);
    for (text, phonemes) in [
        // The punctuation and the stress marks stay.
        (
            "A bank lends the deposits of savers to borrowers, plus interest.",
            "ə bˈæŋk lˈɛndz ðə dɪpˈɒzɪts əv sˈeɪvəz tə bˈɔːɹəʊəz, plˈʌs ˈɪntɹɪst.",
        ),
        (
            "In May 2023, it covered 250,000 dollars per depositor!",
            "ɪn meɪ twˈɛnti twˈɛnti θɹˈiː, ɪt kˈʌvəd tˈuː hˈʌndɹəd ənd fˈɪfti θˈaʊzənd dˈɒləz pˈɜː dɪpˈɒzɪtə!",
        ),
        // A number is read whole, with its currency after it.
        ("$1", "wˈʌn dˈɒlə"),
        ("1.5 million dollars", "wˈʌn pˈɔɪnt fˈaɪv mˈɪljən dˈɒləz"),
        ("250,000 dollars", "tˈuː hˈʌndɹəd ənd fˈɪfti θˈaʊzənd dˈɒləz"),
        ("1, 2, 3", "wˈʌn, tˈuː, θɹˈiː"),
        ("1,500", "wˈʌn θˈaʊzənd fˈaɪv hˈʌndɹəd"),
        ("10%", "tˈɛn pəsˈɛnt"),
        ("3,000.5", "θɹˈiː θˈaʊzənd pˈɔɪnt fˈaɪv"),
        ("40,000 euros", "fˈɔːti θˈaʊzənd jˈʊəɹəʊz"),
        // aula's lexicon.
        ("stdout", "stˈændəd ˈaʊt"),
        ("kHz", "kˈɪləhˌɜːts"),
        ("simd", "sˈɪmdiː"),
        ("SIMD", "sˈɪmdiː"),
        ("JSON", "ʤˈeɪsən"),
        ("json", "ʤˈeɪsən"),
        ("WASM", "wˈɒzəm"),
        ("TOML", "tˈɒməl"),
        ("println", "pɹˈɪnt lˈaɪn"),
        ("Noether", "nˈɜːtə"),
        ("YAML", "jˈæməl"),
        ("IDEs", "ˌaɪdˌiːˈiːz"),
        ("NaN", "nˈæn"),
        ("Config", "kˈɒnfɪɡ"),
        ("sinh", "ʃˈaɪn"),
        // A file name is said with "dot" between its parts, and a full stop does not change.
        ("It ends here.", "ɪt ˈɛndz hˈɪə."),
        ("Node.js", "nˈəʊd dˈɒt ʤˌeɪˈɛs"),
        ("index.ts", "ˈɪndɛks dˈɒt tˌiːˈɛs"),
        ("join.wasm", "ʤˈɔɪn dˈɒt wˈɒzəm"),
        ("package.json", "pˈækɪʤ dˈɒt ʤˈeɪsən"),
        ("size.lock", "sˈaɪz dˈɒt lˈɒk"),
        // A word of the lexicon with marks, a possessive or a new line.
        ("'TOML'", "\"tˈɒməl\""),
        ("(WASM)", "(wˈɒzəm)"),
        ("Noether's voice", "nˈɜːtəz vˈɔɪs"),
        ("One line\nNoether on the next", "wˈʌn lˈaɪn nˈɜːtə ɒn ðə nˈɛkst"),
        ("Open package.json's keys.", "ˈəʊpən pˈækɪʤ dˈɒt ʤˈeɪsənz kˈiːz."),
        ("The JSON's keys.", "ðə ʤˈeɪsənz kˈiːz."),
        ("the WASM-based file", "ðə wˈɒzəm-bˈeɪst fˈaɪl"),
        ("word-for-word extracts", "wˈɜːd-fə-wˈɜːd ˈɛkstɹˌækts"),
        ("“WASM”", "“wˈɒzəm”"),
        // Units, times and dates.
        (".ts", "dˈɒt tˌiːˈɛs"),
        ("2026-12-02", "dɪsˈɛmbə ðə sˈɛkənd, twˈɛnti twˈɛnti sˈɪks"),
        ("1°C", "wˈʌn dɪɡɹˈiː sˈɛlsiəs"),
        ("1 ms", "wˈʌn mˈɪlɪsˌɛkənd"),
        ("1GB", "wˈʌn ɡˈɪɡəbˌaɪt"),
        ("9:30am", "nˈaɪn θˈɜːti ˌeɪˈɛm"),
        // A `say` that spells a name: the first "A" is a letter, and before a letter and a noun it is the article.
        ("A Y dot example", "ˌeɪwˈaɪ dˈɒt ɪɡzˈɑːmpəl"),
        ("A R dot example", "ˌeɪˈɑː dˈɒt ɪɡzˈɑːmpəl"),
        ("A U dot example", "ˌeɪjˈuː dˈɒt ɪɡzˈɑːmpəl"),
        ("A Y axis is vertical.", "ə wˈaɪ ˈæksɪs ɪz vˈɜːtɪkəl."),
    ] {
        assert_eq!(en.phonemes(text), phonemes, "{text}");
    }
}

/// Each form has the phonemes of its words: aula-text-to-words runs before the G2P, so it gets no digit.
fn reads_the_same(language: NarrationLanguage, pairs: &[(&str, &str)]) {
    let model = Model::of(language);
    for (text, words) in pairs {
        assert_eq!(model.phonemes(text), model.phonemes(words), "{text}");
    }
}

#[test]
fn portuguese_forms_are_said_as_words() {
    reads_the_same(
        PT,
        &[
            ("em 50 ms", "em 50 milissegundos"),
            ("em 8 GB", "em 8 gigabytes"),
            ("a 25°C", "a 25 graus Celsius"),
            ("em 3 s", "em 3 segundos"),
            ("a 10 km/h", "a 10 quilômetros por hora"),
            ("package.json", "package ponto json"),
            (".rs", "ponto rs"),
            ("custa R$ 3,5 milhões", "custa três vírgula cinco milhões de reais"),
            ("custa R$ 20", "custa 20 reais"),
            ("em 12%", "em 12 por cento"),
            ("3,5", "três vírgula cinco"),
            ("1.024 mesas", "mil e vinte e quatro mesas"),
            ("em maio de 2024", "em maio de dois mil e vinte e quatro"),
        ],
    );
}

#[test]
fn spanish_forms_are_said_as_words() {
    reads_the_same(
        ES,
        &[
            ("en 50 ms", "en 50 milisegundos"),
            ("en 8 GB", "en 8 gigabytes"),
            ("a 25°C", "a 25 grados Celsius"),
            ("en 3 s", "en 3 segundos"),
            ("a 10 km/h", "a 10 kilómetros por hora"),
            ("package.json", "package punto json"),
            (".rs", "punto rs"),
            ("cuesta US$ 3,5 millones", "cuesta tres coma cinco millones de dólares"),
            ("cuesta US$ 20", "cuesta 20 dólares"),
            ("en 12%", "en 12 por ciento"),
            ("Mira la figura nº 5.", "Mira la figura número cinco."),
            ("3,5", "tres coma cinco"),
            ("1024", "mil veinticuatro"),
            ("2024", "dos mil veinticuatro"),
        ],
    );
    // The voice has no token for the opening marks.
    let es = Model::of(ES);
    for text in ["¡Nadie llama!", "Dime, ¿cuándo llegas?", "¿¡Cómo!?"] {
        let (phonemes, ids) = es.tokens(text);
        assert!(!phonemes.contains(['¿', '¡']), "{phonemes}");
        assert_eq!(ids.len(), phonemes.chars().count() + 2);
    }
}

/// The spoken words of the first paragraph `text` of a video with the lexicon `lexicon`.
fn spoken(model: &Model, lexicon: &[(&str, &str)], text: &str) -> String {
    let [_, _, cue] = cues(model.script(video("Words", lexicon, "Words", &[text])));
    cue.words.join(" ")
}

#[test]
fn a_word_of_the_project_lexicon_has_its_reading_in_each_language() {
    let pt = Model::of(PT);
    let words = spoken(&pt, &[("nginx", "ˈẽdʒĩ ˈʃis")], "o nginx roda");
    let phonemes = pt.phonemes(&words);
    assert_eq!(phonemes, "ʊ ˈe\u{303}ʤi\u{303} ʃˈis xˈɔdɐ");
    assert_ne!(phonemes, pt.phonemes("o nginx roda"));
    let es = Model::of(ES);
    for (text, phonemes) in
        [("el nginx corre", "el ˈenʧin ˈekis kˈore"), ("¿nginx corre?", "ˈenʧin ˈekis kˈore?")]
    {
        let words = spoken(&es, &[("nginx", "ˈentʃin ˈekis")], text);
        assert_eq!(es.phonemes(&words), phonemes);
    }
}

const LEXICON: [(&str, &str); 3] =
    [("aula", "ˈaʊlə"), ("Mobject", "ˈɛm ˈɒbdʒɛkt"), ("GB", "ˈɡɹeɪt ˈbɹɪtən")];

/// The screen has the written word, and the narrator says its reading: one spoken word for each written word, so the word
/// has its time.
#[test]
fn a_word_of_the_project_lexicon_is_spoken_with_its_reading() {
    let en = Model::of(EN);
    let [object, britain, gigabytes] = [LEXICON[1].1, LEXICON[2].1, "ˈɡɪɡəˌbaɪts"];
    let text = "So (aula's) Mobject is here.";
    let [title, heading, cue] =
        cues(en.script(video("Aula and GB", &LEXICON, "What aula's Mobject draws", &[text])));
    assert_eq!(title.text, "Aula and GB.");
    assert_eq!(title.words, ["[Aula](/ˈaʊlə/)", "and", &format!("[GB](/{britain}/).")]);
    assert_eq!(heading.text, "What aula's Mobject draws.");
    let object = format!("[Mobject](/{object}/)");
    assert_eq!(heading.words, ["What", "[aula's](/ˈaʊləz/)", &object, "draws."]);
    assert_eq!(cue.text, text);
    assert_eq!(cue.words, ["So", "([aula's](/ˈaʊləz/))", &object, "is", "here."]);
    for (text, words) in [
        // The case is the same, but a lowercase key has its word with a capital first letter too. Only the whole word.
        ("Aula and aula.", "[Aula](/ˈaʊlə/) and [aula](/ˈaʊlə/)."),
        ("AULA, mobject, MOBJECT, gb and Gb.", "AULA, mobject, MOBJECT, gb and Gb."),
        ("aulas, Mobjects and GBs.", "aulas, Mobjects and GBs."),
        // `pronounce` comes before the lexicon.
        (
            "The file is 4 |GB=ˈɡɪɡəˌbaɪts|, in GB.",
            &format!("The file is 4 [GB](/{gigabytes}/), in [GB](/{britain}/)."),
        ),
        // The words next to a `pronounce` word are spoken as they are with no `pronounce`.
        (
            "Mobject and/or |GB=ˈɡɪɡəˌbaɪts|, and/or aula.",
            &format!("{object} and/or [GB](/{gigabytes}/), and/or [aula](/ˈaʊlə/)."),
        ),
    ] {
        assert_eq!(spoken(&en, &LEXICON, text), words);
    }
    // A letter and its mark can be one character or two, in the key and in the text.
    let (one, two) = ("caf\u{e9}", "cafe\u{301}");
    for (key, word) in [(one, two), (two, one), (two, two)] {
        let words = spoken(&en, &[(key, "ˈkæfeɪ")], &format!("The {word} is open."));
        assert_eq!(words, format!("The [{word}](/ˈkæfeɪ/) is open."));
    }
    let words = spoken(&en, &LEXICON, "It is GB.");
    assert_eq!(en.phonemes(&words), en.phonemes("It is Great Britain."));
    let words = spoken(&en, &[], "Yes and/or |GB=ˈɡɪɡəˌbaɪts|.");
    assert_eq!(en.phonemes(&words), en.phonemes("Yes and/or gigabytes."));
}

#[test]
fn pronounce_gives_the_reading_of_a_word_in_the_title_a_heading_and_a_say() {
    let en = Model::of(EN);
    let led = "[lead](/ˈlɛd/)";
    let text = "Why |lead=ˈlɛd| pipes failed.";
    let [title, heading, cue] = cues(en.script(video(
        "The |GB=ˈɡɹeɪt ˈbɹɪtən| story",
        &[("GB", "ˈɡɪɡəˌbaɪts")],
        "Why |lead=ˈlɛd| pipes failed",
        &[text],
    )));
    assert_eq!(title.words, ["The", "[GB](/ˈɡɹeɪt ˈbɹɪtən/)", "story."]);
    assert_eq!(heading.words, ["Why", led, "pipes", "failed."]);
    assert_eq!((heading.text, heading.words), (cue.text, cue.words));
}

/// `plain` is the text for a speech server, and `ipa` the sounds of its words that have a reading.
#[test]
fn a_cue_has_the_text_and_the_sounds_of_each_word_and_the_first_word_of_each_sentence() {
    let en = Model::of(EN);
    let says = [
        "It takes 1 ms.",
        "Then the |GB=ˈdʒiː ˈbiː| drive and the 2 |lead=ˈlɛd| pipes, as JSON, end.",
    ];
    let [_, heading, cue] = cues(en.script(video("Pipes", &[], "Units", &says)));
    assert_eq!(
        cue.plain.join("|"),
        "It|takes||one millisecond.|Then|the|GB|drive|and|the|two|lead|pipes,|as|JSON,|end."
    );
    assert_eq!(cue.sentences, [0, 4]);
    assert_eq!(heading.plain, ["Units."]);
    // The place is that in the sentence.
    let sentences = serde_json::to_value(cue.spoken_sentences().unwrap()).unwrap();
    assert_eq!(sentences[0]["ipa"], json!([]));
    assert_eq!(
        sentences[1]["ipa"],
        json!([
            { "word": 3, "sounds": "ˈdʒiː ˈbiː" },
            { "word": 8, "sounds": "ˈlɛd" },
            { "word": 11, "sounds": "ˈdʒeɪsən" },
        ])
    );
    let lexicon = [("Felix", "ˈfiːlɪks"), ("GB", "ˈɡɹeɪt ˈbɹɪtən")];
    let [_, _, cue] = cues(en.script(video("Pipes", &lexicon, "Units", &["Felix's GB is red."])));
    assert_eq!(cue.plain, ["Felix's", "GB", "is", "red."]);
    assert_eq!(cue.ipa[0].sounds, "ˈfiːlɪksɪz");
    // Each language has its rules.
    let pt = Model::of(PT);
    let [title, _, _] = cues(pt.script(video("5 ms", &[], "Fim", &["Fim."])));
    assert_eq!(title.plain, ["", "cinco milissegundos."]);
}

/// The `'s` after a word of `pronounce` is a part of the word.
#[test]
fn a_possessive_after_pronounce_is_spoken() {
    let en = Model::of(EN);
    let words = spoken(&en, &[], "The |nginx=ˈɛndʒɪn ˈɛks|'s file.");
    assert_eq!(en.phonemes(&words), "ði ˈɛnʤɪn ˈɛksɪz fˈaɪl.");
}

#[test]
fn a_sentence_over_the_limit_is_an_error_at_its_say() {
    // Each text has 45 words, and 250 sounds and marks.
    for (language, most, more, sounds) in [
        (
            EN,
            "The Moon turns once in the same time that it takes to go around Earth, so we always see \
             the same side from the ground, while the far side, which also gets sunlight, stays hidden \
             until a ship flies behind it and sends us pictures.",
            "today",
            257,
        ),
        (
            PT,
            "Quando muita gente pede o dinheiro num só dia, o banco precisa vender seus títulos antes \
             do prazo, e cada comprador paga um pouco menos do que o anterior, e a perda sobe todo dia \
             até que o que sobra já não dá para todos.",
            "hoje",
            255,
        ),
        (
            ES,
            "Cuando mucha gente pide su dinero el mismo día, el banco tiene que vender bonos antes del \
             plazo, y cada comprador paga un poco menos que el anterior, así que la pérdida sube cada \
             día hasta que lo que queda ya no da para todos.",
            "hoy",
            254,
        ),
    ] {
        let model = Model::of(language);
        assert_eq!(model.phonemes(most).chars().count(), 250);
        let start = most.split(' ').take(8).collect::<Vec<_>>().join(" ");
        let long = |start: &str, length: &str| {
            format!(
                "this sentence is too long to narrate: \"{start}…\" has {length} words; a sentence has at most 250 \
                 sounds and marks"
            )
        };
        let over = most.replace('.', &format!(" {more}."));
        let script = model.script(video(&over, &[], "A", &[most, &over]));
        let error = long(&start, &format!("{sounds} sounds and marks in 46"));
        assert_eq!(errors(&script.texts[0]), [("sentence-too-long", 2, &*error)]);
        assert_eq!(errors(&script.texts[1]), [("sentence-too-long", 6, &*error)]);
        // The model has no place for so many capitals, so nobody counts their sounds.
        let capitals = [most.trim_end_matches('.'); 3].join(" ").to_uppercase();
        let script = model.script(video("A", &[], "A", &["Radio.", &capitals]));
        let error = long(&start.to_uppercase(), "more than 250 sounds and marks in 135");
        assert_eq!(errors(&script.texts[1]), [("sentence-too-long", 6, &*error)]);
    }
}

/// The error of a sound that English does not have: it names the word, the sound and the sounds of the language.
const NO_SHORT_A: &str = "pronounce: the reading of \"run\": British English has no sound \"ɑ\". Its sounds are: b d f h j k l m n p s t v w x z ð ŋ ɡ ɹ ʃ ʒ θ dʒ tʃ æ ɒ ə ɛ ɪ i ʊ u ʌ eɪ aɪ aʊ ɔɪ əʊ ɪə ɛə ʊə iː uː ɑː ɔː ɜː æ̃ æ̃ː ɑ̃ ɑ̃ː ɒ̃ ɒ̃ː ɔ̃ ɔ̃ː ɛ̃ ɛ̃ː";

#[test]
fn a_text_that_the_narrator_cannot_say_is_an_error_at_its_line() {
    let en = Model::of(EN);
    let bad = "The |lead pipes=ˈlɛd ˈpaɪps| |GB= | |run=ˈɹɑn";
    let script = en.script(video(bad, &[], bad, &["Yes.", bad]));
    let messages = |found: &[Diagnostic]| -> Vec<(u32, String)> {
        errors(found).into_iter().map(|(_, line, text)| (line, text.to_owned())).collect()
    };
    let wanted = |line| {
        [
            "pronounce: the reading of \"GB\": there are no sounds",
            NO_SHORT_A,
            "pronounce: the written part must be one word: \"lead pipes\"",
        ]
        .map(|text| (line, text.to_owned()))
    };
    assert_eq!(messages(&script.texts[0]), wanted(2));
    assert_eq!(messages(&script.texts[1]), [wanted(3), wanted(6)].concat());
    let joined = en.script(video("Pipes", &[], "Pipes", &["It is 1|GB=ˈɡɪɡəˌbaɪts|."]));
    assert_eq!(
        messages(&joined.texts[1]),
        [(5, "pronounce: the written part must be one word: \"GB\"".to_owned())]
    );

    let empty = en.script(video("Pipes", &[], "...", &["..."]));
    assert_eq!(
        errors(&empty.texts[1]),
        [
            ("heading-no-spoken", 3, "AulaChapter: heading \"...\" has no spoken words"),
            ("paragraph-no-spoken", 4, "paragraph \"...\" has no spoken words"),
        ]
    );
    let dots = en.script(video("...", &[], "Pipes", &["Yes."]));
    let message = "the title \"...\" has no spoken words";
    assert_eq!(errors(&dots.texts[0]), [("title-no-spoken", 2, message)]);
}

#[test]
fn a_card_that_is_not_spoken_has_its_text_and_no_words_and_no_problem() {
    let en = Model::of(EN);
    for bad in ["...", "The |lead pipes=ˈlɛd ˈpaɪps| Vrelkin"] {
        let mut text = video(bad, &[], bad, &["Yes."]);
        text["speakTitle"] = json!(false);
        text["speakHeadings"] = json!(false);
        let script = en.script(text);
        assert_eq!(script.unclear.concat(), []);
        let [title, heading, paragraph] = cues(script);
        for card in [title, heading] {
            assert_eq!(card.text, bad.replace("=ˈlɛd ˈpaɪps", "").replace('|', ""));
            assert!(!card.spoken && card.words.is_empty() && card.sentences.is_empty());
            assert!(card.spoken_sentences().unwrap().is_empty());
        }
        assert!(paragraph.spoken);
    }
}

/// The seconds that the voice of `language` needs for the heading `heading`, which nobody speaks.
fn read_seconds(language: NarrationLanguage, lexicon: &[(&str, &str)], heading: &str) -> f64 {
    cached(&live_voice(language).weights);
    let mut text = video("Yes", lexicon, heading, &["Si."]);
    text["speakHeadings"] = json!(false);
    text["speakTitle"] = json!(false);
    let [title, card, paragraph] = cues(Model::of(language).script(text));
    assert!(title.read_seconds > 0.6 && paragraph.read_seconds == 0.0);
    card.read_seconds
}

#[test]
fn a_card_that_is_not_spoken_has_the_predicted_time_of_its_speech() {
    let speech = |language, heading: &str| {
        let model = Model::of(language);
        let [_, card, _] = cues(model.script(video("Yes", &[], heading, &["Si."])));
        let times = card.spoken_sentences().unwrap().into_iter();
        let times = times.map(|one| model.0.time(&one).unwrap());
        f64::from(card.time(times.collect()).unwrap().samples) / aula_timing::SAMPLE_RATE
    };
    for (language, short, long) in [
        (EN, "Go", "The picture waits for its words, then it goes on"),
        (PT, "Ar", "Os objetos antes das palavras"),
        (ES, "Luz", "Una petición se convierte en un video"),
    ] {
        let [short, long] = [short, long].map(|heading| {
            let silent = read_seconds(language, &[], heading);
            println!("{heading}: {silent:.2} s");
            assert_eq!(silent, speech(language, heading), "{heading}");
            silent
        });
        // The card comes in for 0.8 s: one word has the 1.4 s that a viewer needs for a card.
        assert!(short >= 0.6 && long > 2.0 * short, "{short} {long}");
    }
    // A reading counts, as it does in a card that is spoken.
    let longer = [("Plots", "ˈplɒts ˈplɒts ˈplɒts")];
    assert!(read_seconds(EN, &longer, "Plots") > read_seconds(EN, &[], "Plots") + 0.5);
}

#[test]
fn a_card_that_is_not_spoken_and_that_no_rule_reads_has_a_time_and_no_problem() {
    // A word that no rule reads counts as its letters and its numbers.
    let near = |a: f64, b: f64| assert!((a - b).abs() < 0.3, "{a} {b}");
    near(read_seconds(EN, &[], "24/7"), read_seconds(EN, &[], "24 7"));
    near(read_seconds(EN, &[], "The Ca2+ in a cell"), read_seconds(EN, &[], "The Ca 2 in a cell"));
    // A first word with two readings, and a text that is too long for one call of the voice.
    assert!(read_seconds(EN, &[], "Lee pipes") > 0.6);
    assert!(read_seconds(EN, &[], &"a long title ".repeat(60)) > 30.0);
    assert_eq!(read_seconds(EN, &[], "..."), 0.0);
}

#[test]
fn a_change_of_an_option_changes_the_key_of_the_parts_that_it_decides() {
    let keys = |title: bool, headings: bool| {
        let mut text = video("Pipes", &[], "Pipes", &["Yes."]);
        text["speakTitle"] = json!(title);
        text["speakHeadings"] = json!(headings);
        let text: VideoText = serde_json::from_value(text).unwrap();
        [0, 1].map(|part| serde_json::to_string(&text.part_key(part)).unwrap())
    };
    let ([title, chapter], silent) = (keys(true, true), keys(false, false));
    assert!(title != silent[0] && chapter != silent[1]);
    assert_eq!(keys(false, true), [silent[0].clone(), chapter]);
}

#[test]
fn a_word_that_no_rule_reads_is_an_error_at_its_say() {
    let en = Model::of(EN);
    let script = en.script(video(
        "The 24/7 [sic] desk",
        &[],
        "From 10-20",
        &["It holds.", "I met [Dr. Lee] there, and (Ca2+) goes in.", "Write to a@b.com."],
    ));
    let error = |line, word| ("say-unclear", line, format!("{word:?}"));
    let found = |problems: &[Diagnostic]| -> Vec<_> {
        let errors = errors(problems).into_iter();
        let part = |text: &str| text.split_once(" is not clear: ").map(|(part, _)| part.to_owned());
        errors.map(|(_, line, text)| ("say-unclear", line, part(text).unwrap())).collect()
    };
    assert_eq!(found(&script.texts[0]), [error(2, "24/7"), error(2, "[sic]")]);
    assert_eq!(
        found(&script.texts[1]),
        [
            error(3, "10-20"),
            error(6, "[Dr"),
            error(6, "Lee]"),
            error(6, "Ca2+"),
            error(7, "a@b.com"),
        ]
    );
    // The errors of a request have the words of its caller.
    let request =
        |text| page_sentences(&[text], &[], &Lexicon::default(), EN, OnUnclear::Error).unwrap_err();
    let refused = request("Write to __init__ now.");
    assert_eq!(refused.code.as_deref(), Some("say-unclear"));
    assert_eq!(
        refused.message,
        "\"__init__\" is not clear: it is not a form that aula reads aloud"
    );
    assert_eq!(
        refused.hint.as_deref(),
        Some(
            "write the words that a person says; or give its sounds in `ipa`, with the number of the word"
        )
    );
    assert_eq!(request("The [gif](/dʒɪf ɪf/) is.").code.as_deref(), Some("say-unclear"));
    let point = request("He joined the U.S. Army.");
    assert!(point.message.starts_with("\"U.S.\" is not clear"), "{}", point.message);
    assert_eq!(point.hint.as_deref(), Some("write \"US\""));
    let point = request("It ends. It starts.");
    assert_eq!(
        point.hint.as_deref(),
        Some("give each sentence as a text of its own; or write the full word")
    );
    for empty in ["", " \n "] {
        assert_eq!(request(empty).message, "the text has no words");
    }

    let read = [
        (
            EN,
            "On May 24, 2026, at 9:30am, Mister Lee (in § 5) paid $1 for 12× more. / It is 1 ms, 10–20%, C++, v1.4.2 and package.json.",
        ),
        (
            PT,
            "Em 02/12/2026, às 9h30, o Lee (na nº 5) pagou R$ 20. / São 50 ms, 10–20%, C++, v1.4.2 e package.json.",
        ),
        (
            ES,
            "El 02/12/2026, a las 9:30 am, Lee (en la n.º 5) pagó US$ 20. / Son 50 ms, 10–20%, C++, v1.4.2 y package.json.",
        ),
    ];
    for (language, text) in read {
        let says: Vec<_> = text.split(" / ").collect();
        let script = Model::of(language).script(video("A", &[], "A", &says));
        assert_eq!(errors(&script.texts[1]), []);
    }
}

/// What the voice of a page says of `sentences` when a part that is not clear is silence: the words of each sentence.
fn silenced(
    language: NarrationLanguage,
    sentences: &[&str],
    ipa: &[WordSounds],
) -> Result<Vec<String>, Diagnostic> {
    let (lexicon, silence) = (Lexicon::default(), OnUnclear::Silence);
    let said = page_sentences(sentences, ipa, &lexicon, language, silence)?;
    Ok(said.into_iter().map(|one| one.spoken.words.join(" ")).collect())
}

#[test]
fn a_page_can_ask_for_one_pause_in_the_place_of_a_part_that_is_not_clear() {
    for (language, text, said) in [
        // A part with two readings, and one with none.
        (EN, "It holds 1024 bytes of cash.", "It holds, bytes of cash."),
        (EN, "Your meeting is on 3/4 at the bank.", "Your meeting is on, at the bank."),
        (PT, "A reunião é em 3/4 no banco.", "A reunião é em, no banco."),
        (PT, "Entre as pessoas, 200 votaram.", "Entre as pessoas, votaram."),
        (ES, "La reunión es el 3/4 en el banco.", "La reunión es el, en el banco."),
        (ES, "Llegó el F-16 a la base.", "Llegó el, a la base."),
        // One pause for the parts and the marks that are side by side.
        (EN, "We meet, 3/4 x² , on time.", "We meet, on time."),
        (EN, "We meet 3/4 — at the bank.", "We meet, at the bank."),
        // No pause at the start and at the end.
        (EN, "3/4, x² is the date.", "is the date."),
        (EN, "Is the date, or not, 3/4?", "Is the date, or not?"),
        (ES, "¿Es el día, o no, 3/4?", "¿Es el día, o no?"),
        // The first part has the opening quotation mark, so the second one is not clear after it.
        (EN, "He said \"3/4 was 12\" today.", "He said, was, today."),
        // The mark of a sentence inside the text.
        (EN, "It ends. It starts.", "It ends, It starts."),
        (EN, "He said \"go!\" Then 3/4.", "He said \"go\", Then."),
        (PT, "Silva chegou… e saiu.", "Silva chegou, e saiu."),
        (ES, "Llega. Se va.", "Llega, Se va."),
        // A text that is clear.
        (EN, "It costs $1, on May 2nd.", "It costs $1, on May 2nd."),
    ] {
        assert_eq!(silenced(language, &[text], &[]).unwrap(), [said], "{text}");
    }
}

#[test]
fn a_page_with_silence_counts_the_words_that_it_gave_and_skips_an_empty_sentence() {
    let of = |word, sounds: &str| WordSounds { word, sounds: sounds.into() };
    for (language, text, ipa, said) in [
        (
            EN,
            ["On 3/4 they wind it.", "3/4.", "See F-16 and the wind."],
            [of(4, "ˈwaɪnd"), of(8, "ˌɛf sɪksˈtiːn")],
            ["On, they [wind](/ˈwaɪnd/) it.", "See [F-16](/ˌɛf sɪksˈtiːn/) and the wind."],
        ),
        (
            PT,
            ["Em 3/4 o jogo abre.", "3/4.", "O F-16 e o jogo."],
            [of(4, "ˈʒɔɡʊ"), of(8, "ˈɛfi")],
            ["Em, o [jogo](/ˈʒɔɡʊ/) abre.", "O [F-16](/ˈɛfi/) e o jogo."],
        ),
        (
            ES,
            ["El 3/4 el juego abre.", "3/4.", "El F-16 y el juego."],
            [of(4, "ˈxweɡa"), of(8, "ˈefe")],
            ["El, el [juego](/ˈxweɡa/) abre.", "El [F-16](/ˈefe/) y el juego."],
        ),
    ] {
        assert_eq!(silenced(language, &text, &ipa).unwrap(), said);
        assert_eq!(silenced(language, &["3/4.", "x² — F-16"], &[]).unwrap(), [""; 0]);
    }
    // An error of the page stays one.
    for ipa in [of(5, "ˈwaɪnd"), of(1, "qqq")] {
        assert!(silenced(EN, &["On 3/4 they wind."], &[ipa]).is_err());
    }
}

/// A `say` can go on in the next one, and the sounds of `pronounce` keep a short word with its point.
#[test]
fn a_sentence_ends_only_at_the_end_of_a_say() {
    let en = Model::of(EN);
    let says = ["Then |Dr.=ˈdɒktə| Lee left,", "and we stayed.", "It was late."];
    let [_, _, cue] = cues(en.script(video("A", &[], "A", &says)));
    assert_eq!(cue.sentences, [0, 7]);
    let two = "It ends. It starts.";
    let script = en.script(video(two, &[], two, &["Yes.", two]));
    let hints = |found: &[Diagnostic]| -> Vec<(u32, String)> {
        let hint = |d: &Diagnostic| (d.location.as_ref().unwrap().line, d.hint.clone().unwrap());
        found.iter().map(hint).collect()
    };
    let one = "write one sentence; or write the full word".to_owned();
    assert_eq!(hints(&script.texts[0]), [(2, one.clone())]);
    let next = "end the `say` there, and write the rest in the next one; or write the full word";
    assert_eq!(hints(&script.texts[1]), [(3, one), (6, next.to_owned())]);
}

/// The lines of an error or of a note with a reading: what the author copies.
fn lines_of(message: &str) -> Vec<&str> {
    let after_number = |line: &'_ str| -> Option<usize> { line.find(". ").map(|at| at + 2) };
    message.lines().skip(1).map(|line| &line[after_number(line).unwrap()..]).collect()
}

/// The written word and the sounds of `pronounce("200", { ipa: "…" })`, or of `"200": { ipa: "…" }`.
fn copied(line: &str) -> Option<(&str, &str)> {
    let (_, word) = line.strip_prefix("pronounce(").unwrap_or(line).split_once('"')?;
    let (word, rest) = word.split_once('"')?;
    let (_, sounds) = rest.split_once("{ ipa: \"")?;
    Some((word, sounds.split_once('"')?.0))
}

/// The author copies a line of the error, and the check passes with that reading: for each kind of doubt, in each language.
#[test]
fn each_reading_of_an_error_can_be_copied() {
    for (language, sentence, lines) in [
        // A year or a quantity, a date, a short word, a product or a size.
        (
            EN,
            "It holds 1024 bytes.",
            [
                r#"pronounce("1024", { ipa: "ˈtɛn ˈtwɛnti ˈfɔː" }) for "ten twenty four""#,
                r#"pronounce("1024", { ipa: "ˈwʌn ˈθaʊzənd ənd ˈtwɛnti ˈfɔː" }) for "one thousand and twenty four""#,
            ],
        ),
        (
            EN,
            "Since 2/5/2020, it rose.",
            [
                r#"pronounce("2/5/2020", { ipa: "meɪ ðə ˈsɛkənd ˈtwɛnti ˈtwɛnti" }) for "May the second, twenty twenty""#,
                r#"pronounce("2/5/2020", { ipa: "ˈfɛbɹʊəɹi ðə ˈfɪfθ ˈtwɛnti ˈtwɛnti" }) for "February the fifth, twenty twenty""#,
            ],
        ),
        (EN, "Then Dr. Lee left.", [r#"write "Doctor""#, r#"write "Drive""#]),
        (EN, "Then St Mary left.", [r#"write "Saint""#, r#"write "Street""#]),
        (
            EN,
            "The box is 3x4.",
            [
                r#"pronounce("3x4", { ipa: "ˈθɹiː ˈtaɪmz ˈfɔː" }) for "three times four""#,
                r#"pronounce("3x4", { ipa: "ˈθɹiː baɪ ˈfɔː" }) for "three by four""#,
            ],
        ),
        (
            PT,
            "A caixa tem 3×4.",
            [
                r#"pronounce("3×4", { ipa: "ˈtɾez ˈvezɪs ˈkwatɾʊ" }) for "três vezes quatro""#,
                r#"pronounce("3×4", { ipa: "ˈtɾes por ˈkwatɾʊ" }) for "três por quatro""#,
            ],
        ),
        // The gender of a number, and the words of all of its form.
        (
            PT,
            "Há 200 caixas.",
            [
                r#"pronounce("200", { ipa: "duˈzẽtʊs" }) for "duzentos""#,
                r#"pronounce("200", { ipa: "duˈzẽtɐs" }) for "duzentas""#,
            ],
        ),
        (
            PT,
            "Há ~200 caixas.",
            [
                r#"pronounce("~200", { ipa: "ˈserkɐ dʒɪ duˈzẽtʊs" }) for "cerca de duzentos""#,
                r#"pronounce("~200", { ipa: "ˈserkɐ dʒɪ duˈzẽtɐs" }) for "cerca de duzentas""#,
            ],
        ),
        (
            PT,
            "Há 100–200 caixas.",
            [
                r#"pronounce("100–200", { ipa: "ˈsẽj̃ a duˈzẽtʊs" }) for "cem a duzentos""#,
                r#"pronounce("100–200", { ipa: "ˈsẽj̃ a duˈzẽtɐs" }) for "cem a duzentas""#,
            ],
        ),
        (
            PT,
            "É ½ caixa.",
            [
                r#"pronounce("½", { ipa: "ˈmejʊ" }) for "meio""#,
                r#"pronounce("½", { ipa: "ˈmejɐ" }) for "meia""#,
            ],
        ),
        (
            ES,
            "Hay 200 guardias.",
            [
                r#"pronounce("200", { ipa: "doˈsjentos" }) for "doscientos""#,
                r#"pronounce("200", { ipa: "doˈsjentas" }) for "doscientas""#,
            ],
        ),
        (
            ES,
            "El 1.º llegó tarde.",
            [
                r#"pronounce("1.º", { ipa: "pɾiˈmeɾ" }) for "primer""#,
                r#"pronounce("1.º", { ipa: "pɾiˈmeɾo" }) for "primero""#,
            ],
        ),
        // `pronounce` takes one word.
        (
            EN,
            "This 16 GB stick is full.",
            [r#"write "sixteen gigabyte""#, r#"write "sixteen gigabytes""#],
        ),
        (EN, "The box is 3 x 4.", [r#"write "three times four""#, r#"write "three by four""#]),
        (PT, "Há 200 mil caixas.", [r#"write "duzentos mil""#, r#"write "duzentas mil""#]),
        (ES, "Hay 200 mil guardias.", [r#"write "doscientos mil""#, r#"write "doscientas mil""#]),
    ] {
        let model = Model::of(language);
        // The title has no `pronounce`: its lines are entries of the video lexicon.
        let script = |title: &str, lexicon: &[(&str, &str)], text: &str| {
            model.script(video(title, lexicon, "A", &["Uno.", text]))
        };
        let found = script("A", &[], sentence);
        let [("say-unclear", 6, message)] = errors(&found.texts[1])[..] else {
            panic!("{sentence}: {:?}", found.texts[1])
        };
        let message = message.to_owned();
        assert_eq!(lines_of(&message), lines, "{sentence}");
        let warnings = unclear(found).pop().unwrap();
        for line in lines {
            let Some((word, sounds)) = copied(line) else {
                // `write "duzentos mil"`
                let (part, _) = message[1..].split_once('"').unwrap();
                let words = line.strip_prefix("write \"").unwrap().trim_end_matches('"');
                let found = script("A", &[], &sentence.replacen(part, words, 1));
                assert_eq!(errors(&found.texts[1]), [], "{line}");
                continue;
            };
            // The error says all about the word, so it has no warning.
            assert!(warnings.iter().all(|one| !one.contains(word)), "{warnings:?}");
            let given = format!("[{word}](/{sounds}/)");
            let found =
                script("A", &[], &sentence.replacen(word, &format!("|{word}={sounds}|"), 1));
            assert_eq!(errors(&found.texts[1]), [], "{line}");
            assert!(found.cues[1][1].words.join(" ").contains(&given), "{line}");
            // A key of the lexicon has no point.
            if word.ends_with('.') {
                continue;
            }
            let title = script(sentence.split('|').next().unwrap(), &[(word, sounds)], "");
            assert_eq!(errors(&title.texts[0]), [], "{line}");
            assert!(title.cues[0][0].words.join(" ").contains(&given), "{line}");
        }
    }
}

/// The lines of a Roman number have the sounds of each reading, and the author copies each one as it is.
#[test]
fn each_line_of_a_roman_number_can_be_copied() {
    let mut letters = vec![];
    for (language, text) in [
        (EN, "Malcolm X spoke."),
        (EN, "A CD is here."),
        (EN, "An X-ray is here."),
        (EN, "King George I ruled."),
        (PT, "No século XIX choveu."),
        (ES, "Carlos V reinó."),
        (ES, "Hay un CD ahí."),
        (PT, "Comprei um CD hoje."),
    ] {
        let model = Model::of(language);
        let errors_of = |text: &str| model.script(video("A", &[], "A", &["Uno.", text])).texts;
        let found = errors_of(text);
        let [("say-unclear", _, message)] = errors(&found[1])[..] else {
            panic!("{text}: {found:?}")
        };
        let (part, _) = message[1..].split_once('"').unwrap();
        // The line before the last one.
        letters.extend(lines_of(message).iter().rev().nth(1).map(|line| (*line).to_owned()));
        for line in lines_of(message) {
            let fixed = match copied(line) {
                Some((word, sounds)) => text.replacen(word, &format!("|{word}={sounds}|"), 1),
                None => {
                    let words = line.strip_prefix("write \"").unwrap().trim_end_matches('"');
                    text.replacen(part, words, 1)
                }
            };
            assert_eq!(errors(&errors_of(&fixed)[1]), [], "{line}");
        }
    }
    let letters_of =
        |word, ipa, names| format!("pronounce({word:?}, {{ ipa: \"{ipa}\" }}) for {names:?}");
    assert_eq!(
        letters,
        [
            letters_of("X", "ˈɛks", "ex"),
            letters_of("CD", "ˈsiː ˈdiː", "see dee"),
            letters_of("X-ray", "ˈɛks ˈɹeɪ", "ex-ray"),
            letters_of("I", "ðə ˈfɜːst", "the first"),
            letters_of("XIX", "ˈʃiz ˈi ˈʃis", "xis i xis"),
            letters_of("V", "ˈbe", "ve"),
            letters_of("CD", "ˈse ˈde", "ce de"),
            letters_of("CD", "ˈse ˈde", "cê dê"),
        ]
    );
}

/// Each line of the error of a short form is correct as it is: the author copies it, and the text has no error. This goes over each
/// form of the two lists of each language, with and without its point, in the middle and at the end, in a `say`, a heading and the title.
#[test]
fn each_line_of_a_short_form_can_be_copied() {
    let mut count = 0;
    for language in [EN, PT, ES] {
        let front_end = FrontEnd::of(language);
        let model = Model::of(language);
        let of = aula_text_to_words::short_forms(front_end.language());
        let forms: Vec<_> = of
            .flat_map(|(form, is_pointed)| {
                let forms = [form.to_owned() + ".", form.to_owned()];
                forms.into_iter().take(if is_pointed { 1 } else { 2 })
            })
            .collect();
        for form in &forms {
            for rest in ["", " xyz"] {
                for source in [Source::Say, Source::Heading, Source::Title] {
                    let text = format!("Xyz {form}{rest}");
                    let words = aula_timing::words(&text);
                    let unread = lexicon::unread_words(&words, front_end).swap_remove(0).1;
                    let error = model.0.reads(|model| {
                        Ok(of_text(unread.clone(), source, Some(&mut model.reader())))
                    });
                    let error = error.unwrap();
                    let message = &error.message;
                    assert!(message.starts_with(&format!("{form:?} is a short form")), "{message}");
                    assert!(
                        error.hint.unwrap().starts_with("for another reading, write the words")
                    );
                    let lines = match message.split_once(". Write ") {
                        Some((_, full)) => vec![format!("write {full}")],
                        None => lines_of(message).into_iter().map(str::to_owned).collect(),
                    };
                    assert!(message.contains("Pick one:") == (lines.len() > 1), "{message}");
                    for line in lines {
                        let fixed = match line.strip_prefix("write ") {
                            Some(full) => text.replacen(form, full.trim_matches('"'), 1),
                            None => with_letters(&line, form, &text),
                        };
                        // The text of the next `say` is after the line break.
                        for text in fixed.lines() {
                            let entry = copied(&line).filter(|_| matches!(source, Source::Title));
                            let entry = entry.map(|(word, ipa)| lexicon::LexiconEntry {
                                word: word.to_owned(),
                                ipa: ipa.to_owned(),
                            });
                            let lexicon = Lexicon::of(entry.as_slice(), language).unwrap();
                            let text = lexicon.read(text).unwrap();
                            let unread =
                                lexicon::unread_words(&aula_timing::words(&text), front_end);
                            assert!(unread.is_empty(), "{message}\n{line}\n{text}: {unread:?}");
                        }
                        count += 1;
                    }
                }
            }
        }
    }
    // Two cases at least for each form, in each place.
    assert!(count > 9 * 800, "{count}");
}

/// `text` with the letters of the short form `form` as a word, as `line` says: with its sounds, and with the point where the line has
/// it. A line break is the start of the next `say`.
fn with_letters(line: &str, form: &str, text: &str) -> String {
    let (word, sounds) = copied(line).unwrap();
    assert_ne!(sounds, "…", "{line}");
    let word = match line.starts_with("pronounce(") {
        true => format!("[{word}](/{sounds}/)"),
        false => word.to_owned(),
    };
    let point = if line.contains("and then the point") { "." } else { "" };
    let text = text.replacen(form, &(word + point), 1);
    if line.contains("write the rest in the next one") {
        text.replacen(". ", ".\n", 1)
    } else {
        text
    }
}

/// aula puts a point after a heading and a title with no final mark. That is not the point of a short form.
#[test]
fn the_end_of_a_card_is_not_the_point_of_a_short_form() {
    for (language, card) in [(EN, "Modern art"), (PT, "Perto do mar"), (ES, "Cerca del mar")] {
        let script = Model::of(language).script(video(card, &[], card, &["Uno."]));
        let [title, heading, _] = cues(script);
        for cue in [title, heading] {
            assert_eq!(cue.plain.join(" "), format!("{card}."));
            // The voice speaks it: the letters are the word, and the point is the end.
            let [sentence] = &cue.spoken_sentences().unwrap()[..] else { panic!("{cue:?}") };
            let said = Model::of(language).read(&sentence.words.join(" "));
            assert_eq!(said, Model::of(language).read(card) + ".");
        }
        let point = Model::of(language).script(video("A", &[], &format!("{card}."), &["Uno."]));
        assert_eq!(errors(&point.texts[1]).len(), 1);
    }
    let script = Model::of(EN).script(video("A", &[], "The Gen", &["Uno."]));
    let message = errors(&script.texts[1])[0].2.to_owned();
    assert!(
        message.starts_with("\"Gen\" is a short form, or the word \"Gen\". Pick one:"),
        "{message}"
    );
}

/// A heading with no final mark has the same speech as a `say` with the same words and a point: the same file, and the same text for a
/// speech server.
#[test]
fn a_heading_has_the_speech_of_the_same_words_in_a_say() {
    for (language, card) in [(EN, "Banks"), (PT, "Bancos"), (ES, "Los bancos")] {
        let script = Model::of(language).script(video(card, &[], card, &[&format!("{card}.")]));
        let [title, heading, paragraph] =
            cues(script).map(|cue| cue.sentences().unwrap().remove(0));
        assert_eq!(heading.text, paragraph.text);
        let speech = |one: &SpokenSentence| {
            let file = SpeechKey::live(language, one).speech_file(&cache());
            (file, one.plain.clone(), one.words.clone())
        };
        assert_eq!(speech(&heading.spoken), speech(&paragraph.spoken));
        assert_eq!(speech(&title.spoken), speech(&paragraph.spoken));
        assert_eq!(heading.spoken.plain, format!("{card}."));
    }
}

/// What the author reads for a short form.
#[test]
fn the_error_of_a_short_form_asks_with_each_meaning() {
    for (language, text, message) in [
        (EN, "Mr Lee came.", "\"Mr\" is a short form. Write \"Mister\""),
        (
            EN,
            "Ask Dr Lee.",
            "\"Dr\" is a short form of more than one word. Pick one:\n  1. write \"Doctor\"\n  2. write \"Drive\"",
        ),
        (
            EN,
            "It is from the Gen.",
            "\"Gen.\" is a short form, or the word \"Gen\" and the end of the sentence. Pick one:\n  1. write \"General\"\n  2. pronounce(\"Gen\", { ipa: \"ˈdʒɛn\" }) and then the point, for \"Gen\"",
        ),
        (
            EN,
            "Most Gen Z people agree.",
            "\"Gen\" is a short form, or the word \"Gen\". Pick one:\n  1. write \"General\"\n  2. pronounce(\"Gen\", { ipa: \"ˈdʒɛn\" }) for \"Gen\"",
        ),
        (
            EN,
            "Gen. Lee came.",
            "\"Gen.\" is a short form, or the word \"Gen\" and the end of the sentence. Pick one:\n  1. write \"General\"\n  2. pronounce(\"Gen\", { ipa: \"ˈdʒɛn\" }) and then the point, for \"Gen\": end the `say` there, and write the rest in the next one",
        ),
    ] {
        let script = Model::of(language).script(video("A", &[], "A", &["Uno.", text]));
        assert_eq!(errors(&script.texts[1]), [("say-unclear", 6, message)]);
    }
}

/// A video with such a word has no error, and each of the two lines is a correct way to give the sounds.
#[test]
fn a_first_word_that_can_be_a_name_is_a_warning() {
    for (language, sentence, [first, name]) in [
        (
            EN,
            "Nice is a city in France.",
            [r#"pronounce("Nice", { ipa: "ˈnaɪs" })"#, r#"pronounce("Nice", { ipa: "ˈniːs" })"#],
        ),
        (
            EN,
            "Polish-speaking people live here.",
            [
                r#"pronounce("Polish-speaking", { ipa: "ˈpɒlɪʃ ˈspiːkɪŋ" })"#,
                r#"pronounce("Polish-speaking", { ipa: "ˈpəʊlɪʃ ˈspiːkɪŋ" })"#,
            ],
        ),
        (
            EN,
            "Job's house fell.",
            [
                r#"pronounce("Job's", { ipa: "ˈdʒɒbz" })"#,
                r#"pronounce("Job's", { ipa: "ˈdʒəʊbz" })"#,
            ],
        ),
        (
            ES,
            "Lee llegó tarde.",
            [r#"pronounce("Lee", { ipa: "ˈlee" })"#, r#"pronounce("Lee", { ipa: "ˈli" })"#],
        ),
        (
            ES,
            "¿Lee llegó a las 3h00?",
            [r#"pronounce("Lee", { ipa: "ˈlee" })"#, r#"pronounce("Lee", { ipa: "ˈli" })"#],
        ),
        (
            ES,
            "Pete abrió |nginx=ˈentʃin ˈekis|.",
            [r#"pronounce("Pete", { ipa: "ˈpete" })"#, r#"pronounce("Pete", { ipa: "ˈpit" })"#],
        ),
    ] {
        let model = Model::of(language);
        let (word, _) = copied(first).unwrap();
        let script = model.script(video("A", &[], "A", &["Uno.", sentence]));
        assert_eq!(errors(&script.texts[1]), []);
        let warnings = script.unclear[1].iter().filter(|one| one.word == word);
        let [UnclearWord { warning, .. }] = warnings.collect::<Vec<_>>()[..] else {
            panic!("{sentence}: {:?}", script.unclear)
        };
        let message = format!(
            "{word:?} can be a name or another word, and its capital letter does not say which one: the voice of aula says {first}; the name is {name}"
        );
        assert_eq!((&warning.message, warning.location.as_ref().unwrap().line), (&message, 6));
        for line in [first, name] {
            let (_, sounds) = copied(line).unwrap();
            let given = sentence.replacen(word, &format!("|{word}={sounds}|"), 1);
            let script = model.script(video("A", &[], "A", &["Uno.", &given]));
            assert_eq!(errors(&script.texts[1]), [], "{line}");
            assert!(script.unclear[1].iter().all(|one| one.word != word), "{line}");
        }
        // The title gives the lines of the video lexicon.
        let script = model.script(video("Lee abre.", &[], "A", &[]));
        if matches!(language, ES) {
            let [one] = &script.unclear[0][..] else { panic!("{:?}", script.unclear) };
            assert!(
                one.warning.message.contains(r#"says "Lee": { ipa: "ˈlee" }; the name is "Lee""#)
            );
        }
    }
}

/// A capital letter says nothing after a colon, a dash or an opening quotation mark, and in a heading or a title where each word
/// has one.
#[test]
fn a_capital_letter_is_checked_at_each_place_where_it_says_nothing() {
    let mut wrong = vec![];
    let mut check = |script: Script, text: &'static str, words: &[&str]| {
        assert_eq!(errors(&script.texts[1]), []);
        let found = unclear(script).concat();
        let names: Vec<_> = found.iter().filter_map(|one| one.strip_prefix("name ")).collect();
        if names != words {
            wrong.push((text, names.join(" ")));
        }
    };
    for (language, text, words) in [
        (ES, "Ana pregunta: Lee llegó tarde.", &["Lee"][..]),
        (ES, "Ana sale — Lee llegó tarde.", &["Lee"]),
        (ES, "Ana sale—Lee llegó tarde.", &["Lee"]),
        (ES, "Ana dijo: “Lee llegó tarde”.", &["Lee"]),
        (ES, "Ana dijo «Lee llegó tarde».", &["Lee"]),
        (EN, "He said \"Nice is a city in France\".", &["Nice"]),
        (EN, "One place is best: Nice is a city in France.", &["Nice"]),
        // Inside a sentence, a capital letter is a name.
        (ES, "Ayer Lee llegó tarde.", &[]),
        (EN, "We like Nice and the sea.", &[]),
        (EN, "He is Polish.", &[]),
        (EN, "I am in Nice.", &[]),
        (EN, "He said: \"Open the file.\"", &[]),
        (ES, "La nota dice: “Abre la puerta”.", &[]),
    ] {
        let script = Model::of(language).script(video("A", &[], "A", &["Uno.", text]));
        check(script, text, words);
    }
    for (language, heading, words) in [
        (EN, "How to Polish the Table", &["Polish"][..]),
        (EN, "How to polish the table", &[]),
        (EN, "The Price of Money and the Cost of Time", &[]),
        (EN, "Rules That Work with Your Data and for Us", &[]),
        (PT, "O Preço do Dinheiro Para Você", &[]),
    ] {
        let script = Model::of(language).script(video("A", &[], heading, &["Uno."]));
        check(script, heading, words);
    }
    assert_eq!(wrong, []);
    let script = Model::of(EN).script(video("A", &[], "How to Polish the Table", &["Uno."]));
    assert_eq!(
        script.unclear[1][0].warning.message,
        r#""Polish" can be a name or another word, and its capital letter does not say which one: the voice of aula says pronounce("Polish", { ipa: "ˈpəʊlɪʃ" }); the other word is pronounce("Polish", { ipa: "ˈpɒlɪʃ" })"#
    );
}

/// The capital letter of these first words hides nothing.
#[test]
fn a_first_word_with_one_reading_has_no_warning() {
    for (language, text) in [
        (
            EN,
            "A bank lends money. / I see. / Read the guide. / Use the same key. / Objects fall. / Live data comes from the \
             server. / Will it work? / It is Lee. / The Polish word is here. / JSON is a format. / 3 pipes failed. / May we?",
        ),
        (
            PT,
            "O agente lê. / E você? / A porta abre. / Jogo novo na loja. / Jogo bola. / Gosto de café. / Governo novo assume. / \
             Este é o caso. / Olho por olho. / Não. / 3 pinos sobem. / Lee chegou tarde.",
        ),
        (
            ES,
            "A las nueve llueve. / Y así acaba. / No. / Se cae. / El gato duerme. / Si llueve, para. / Ayer Lee llegó. / Mide la \
             línea. / Abre la puerta. / Más agua cae. / 3 pinos suben. / Las llaves giran.",
        ),
    ] {
        let says: Vec<_> = text.split(" / ").collect();
        let script = Model::of(language).script(video("A", &[], "A", &says));
        assert_eq!(errors(&script.texts[1]), []);
        let found = unclear(script).concat();
        assert!(found.iter().all(|one| !one.starts_with("name")), "{found:?}");
    }
}

#[test]
fn a_bad_entry_of_the_lexicon_is_an_error_at_the_video_and_the_others_apply() {
    let en = Model::of(EN);
    let lexicon = [
        ("two words", "ˈtuː"),
        ("(aula)", "ˈaʊlə"),
        ("GB", " "),
        ("aula", "ˈaʊlə"),
        ("Felix", "fiɾ"),
    ];
    let script = en.script(video("Words", &lexicon, "Words", &["aula GB Felix"]));
    assert_eq!(
        errors(&script.lexicon),
        [
            ("lexicon-key", 2, "lexicon: the key \"two words\" is not one word"),
            ("lexicon-key", 2, "lexicon: the key \"(aula)\" is not one word"),
            ("lexicon-ipa", 2, "lexicon: the reading of \"GB\": there are no sounds"),
            (
                "lexicon-ipa",
                2,
                &NO_SHORT_A
                    .replace("pronounce", "lexicon")
                    .replace("run", "Felix")
                    .replace("sound \"ɑ\"", "sound \"ɾ\"")
            ),
        ]
    );
    assert_eq!(script.cues[1][1].words, ["[aula](/ˈaʊlə/)", "GB", "Felix"]);
}

#[test]
fn an_unclear_word_has_its_kind() {
    let en = Model::of(EN);
    let none: [&str; 0] = [];
    // The word has no marks around it and no possessive, and each use is in the list.
    let text = "(Vrelkin) and “Vrelkin's” file and Vrelkin, then.";
    assert_eq!(en.unclear(text), ["unknown Vrelkin"; 3]);
    // The common words, the numbers, the symbols and the words of aula's lexicon are known.
    let text = "The river is 50% wide at 9:30am, on GitHub.";
    assert_eq!(en.unclear(text), none);
    // "nginx" is a word of the training that the model is not sure of.
    let pt = Model::of(PT);
    let text = "O Vrelkin de GB roda o nginx às 3h00.";
    assert_eq!(pt.unclear(text), ["unknown Vrelkin", "unsure nginx"]);
    assert_eq!(pt.unclear("O café e o pão estão na mesa."), none);
    let es = Model::of(ES);
    let text = "¿Vrelkin usa GB a las 3h00, y el wifi se cayó durante la llamada?";
    assert_eq!(es.unclear(text), ["unknown Vrelkin", "unsure cayó"]);
    assert_eq!(es.unclear("El café y el pan están en la mesa."), none);
}

/// The author copies the line of a warning, in a `say` or in the lexicon, and the word has no warning.
#[test]
fn the_sounds_of_a_warning_can_be_copied() {
    for (language, text, sounds) in [
        // The G2P guesses only a part of "Vrelkin.js", and the line has all the sounds. The `'s` is not a part of the word.
        (
            EN,
            "A Vrelkin.js and a Bloptar's file.",
            [("Vrelkin.js", "ˈvɹɛlkɪn ˈdɒt ˌdʒeɪˈɛs"), ("Bloptar", "ˈblɒptɑː")],
        ),
        (
            PT,
            "O Vrelkin de GB roda o nginx às 3h00.",
            [("Vrelkin", "ˈvɾɛwkĩ"), ("nginx", "ndʒĩˈɛks")],
        ),
        (
            ES,
            "Vrelkin usa GB. / El wifi se cayó durante la llamada.",
            [("Vrelkin", "ˈbɾelkin"), ("cayó", "kaˈʃo")],
        ),
    ] {
        let model = Model::of(language);
        let found = |lexicon: &[(&str, &str)], text: &str| {
            let says: Vec<_> = text.split(" / ").collect();
            let script = model.script(video("A", lexicon, "A", &says));
            assert_eq!(errors(&script.texts[1]), []);
            let sounds = |one: &UnclearWord| {
                let (_, line) = one.warning.message.split_once("sounds").unwrap();
                let (word, sounds) = copied(line.split_once(": ").unwrap().1).unwrap();
                (word.to_owned(), sounds.to_owned())
            };
            script.unclear.concat().iter().map(sounds).collect::<Vec<_>>()
        };
        let all = sounds.map(|(word, sounds)| (word.to_owned(), sounds.to_owned()));
        assert_eq!(found(&[], text), all);
        for (at, (word, ipa)) in sounds.into_iter().enumerate() {
            assert_eq!(copied(&to_copy(Source::Say, word, ipa)), Some((word, ipa)));
            assert_eq!(copied(&to_copy(Source::Title, word, ipa)), Some((word, ipa)));
            let other = [all[1 - at].clone()];
            let given = text.replacen(word, &format!("|{word}={ipa}|"), 1);
            assert_eq!(found(&[], &given), other);
            assert_eq!(found(&[(word, ipa)], text), other);
        }
    }
}

#[test]
fn a_word_that_pronounce_or_the_lexicon_decides_is_clear() {
    let en = Model::of(EN);
    let found = |lexicon: &[(&str, &str)], says: &[&str]| {
        let script = en.script(video("The lexicon of Vrelkin", lexicon, "Lottie in GB", says));
        unclear(script).into_iter().map(|words| words.join(", ")).collect::<Vec<_>>()
    };
    // Only the use with no `pronounce`.
    let says =
        ["|Manim=ˈmæn ˈɪm| has |Vrelkin=ˈvɹɛl ˈkɪn| and 4 |GB=ˈɡɪɡəˌbaɪts|.", "Then Vrelkin."];
    assert_eq!(found(&[], &says), ["unknown Vrelkin", "unknown GB, unknown Vrelkin"]);
    let lexicon = [("Vrelkin", "ˈvɹɛl ˈkɪn"), ("GB", "ˈɡɪɡəˌbaɪts")];
    let says = ["Vrelkin's GB and Lottie, with (Vrelkin)."];
    assert_eq!(found(&lexicon, &says), ["", ""]);
}

#[test]
fn two_asset_caches_use_one_model() {
    cached(&text_model(EN));
    cached(&live_voice(EN).weights);
    let models = Arc::<Models>::default();
    let time = |cache: PathBuf| {
        let voice =
            LiveVoice::new(EN, cache, Arc::clone(&models), Arc::new(cached_dag::Disk::default()));
        let words = vec!["Go.".to_owned()];
        let sentence = SpokenSentence { ipa: vec![], plain: "Go.".to_owned(), words };
        voice.time(&sentence).map(|time| format!("{time:?}")).unwrap()
    };
    // The second cache has no file: a voice that reads a model again gives an error.
    assert_eq!(time(cache()), time("/nonexistent".into()));
}
