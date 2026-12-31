//! The readings, the script and the problems of a text with the real models of the G2P, and the level of the music under
//! the real voice (`music`). The files come from the asset cache. A file that is not there is downloaded one time.

mod music;

use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, LazyLock, Mutex};
use std::{env, fs, process};

use aula_cdn::Pin;
use aula_contract::{NarrationLanguage, SpokenSentence};
use aula_diagnostic::{Diagnostic, Severity};
use aula_voice_g2p::parity;
use aula_voice_tts::tokens::Tokens;
use aula_voices::text_models::text_model;
use aula_voices::voice_files;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use crate::script::{Cue, Script, VideoText, sentences_of};
use crate::unclear::UnclearWord;
use crate::voice::{Models, Voice};

const EN: NarrationLanguage = NarrationLanguage::En;
const PT: NarrationLanguage = NarrationLanguage::PtBr;
const ES: NarrationLanguage = NarrationLanguage::Es;

/// The asset cache.
fn cache() -> PathBuf {
    env::var_os("AULA_CACHE")
        .map_or_else(|| env::home_dir().unwrap().join(".cache/aula/assets"), PathBuf::from)
}

/// The bytes of `file`. A file at its place in the cache was checked. The tests run at the same time: one of them downloads
/// the file, and the others wait for it.
fn cached(file: &Pin) -> Vec<u8> {
    static ONE: Mutex<()> = Mutex::new(());
    let _one = ONE.lock().unwrap();
    let hosted = aula_cdn::hosted_file(file, None);
    let place = cache().join(hosted.cache_path());
    if let Ok(bytes) = fs::read(&place) {
        return bytes;
    }
    let url = hosted.url();
    let got = Command::new("curl").args(["-sSfL", &url]).output().unwrap();
    assert!(got.status.success(), "{url}: {}", String::from_utf8_lossy(&got.stderr));
    let sha = format!("{:x}", Sha256::digest(&got.stdout));
    assert_eq!(sha, file.sha256, "{url}");
    fs::create_dir_all(place.parent().unwrap()).unwrap();
    let part = place.with_extension(format!("{}.part", process::id()));
    fs::write(&part, &got.stdout).unwrap();
    fs::rename(part, place).unwrap();
    got.stdout
}

/// The voice of a language, with the file of its G2P. The tests share the models.
struct Model(Voice);

impl Model {
    fn of(language: NarrationLanguage) -> Model {
        static MODELS: LazyLock<Arc<Models>> = LazyLock::new(Arc::default);
        cached(&text_model(language)[0]);
        Model(Voice::new(language, cache(), Arc::clone(&MODELS), Arc::new(cached_dag::Disk)))
    }

    /// The phonemes of `text` from the G2P.
    fn read(&self, text: &str) -> String {
        self.0.reads(|reader| reader.phonemes(text)).unwrap()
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

/// The unclear words of each cue of a video with one chapter, as the note of `aula check` gives them: `kind word: reading`.
fn unclear(script: Script) -> Vec<Vec<String>> {
    let line = |word: UnclearWord| {
        let word = serde_json::to_value(word).unwrap();
        let [kind, word, reading] = ["kind", "word", "reading"].map(|key| word[key].as_str());
        let reading = reading.map(|reading| format!(": {reading}")).unwrap_or_default();
        format!("{} {}{reading}", kind.unwrap(), word.unwrap())
    };
    let lines = |words: Vec<UnclearWord>| words.into_iter().map(line).collect();
    script.unclear.into_iter().flatten().map(lines).collect()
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

/// A video with the title at line 1, the lexicon at line 2, and one chapter: its heading at line 3 and one paragraph, whose
/// says start at line 5.
fn video(title: &str, lexicon: &[(&str, &str)], heading: &str, says: &[&str]) -> Value {
    let entries: Vec<_> =
        lexicon.iter().map(|(word, ipa)| json!({ "word": word, "ipa": ipa })).collect();
    let says: Vec<_> = says.iter().zip(5..).map(|(text, line)| say(line, text)).collect();
    json!({
        "title": say(1, title),
        "lexicon": { "place": place(2), "entries": entries },
        "paragraphPauseSeconds": 1.0,
        "sentencePauseSeconds": 0.5,
        "chapters": [{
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
fn cues(script: Script) -> [Cue; 3] {
    assert_eq!(script.lexicon, []);
    assert_eq!(script.texts.concat(), []);
    script.cues.concat().try_into().unwrap()
}

/// The texts of `data`, with their phonemes from the Python model, that the spoken step does not change: a digit, a
/// symbol, a file name, a word of aula's lexicon, or a text with no letter, which the model does not read.
fn python(data: &str, changed: impl Fn(&str) -> bool) -> Vec<(&str, &str)> {
    let file_name = |text: &str| {
        let chars: Vec<char> = text.chars().collect();
        chars.windows(3).any(|w| w[1] == '.' && w[0].is_alphanumeric() && w[2].is_alphanumeric())
    };
    let rows = data.lines().filter(|line| !line.is_empty());
    let rows = rows.map(|line| {
        let mut row = line.split('\t');
        (row.next().unwrap(), row.next().unwrap_or(""))
    });
    rows.filter(|(text, _)| {
        text.contains(char::is_alphabetic)
            && !text.contains(|c: char| c.is_ascii_digit() || matches!(c, '²' | '³'))
            && !file_name(text)
            && !changed(text)
    })
    .collect()
}

#[test]
fn the_english_voice_gets_the_phonemes_of_python() {
    let en = Model::of(EN);
    let json = |text: &str| text.split(|c: char| !c.is_alphanumeric()).any(|word| word == "json");
    let rows = python(parity::ENGLISH, json);
    assert_eq!(rows.len(), 1098);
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
    let rows = python(data, |text| text.contains('/'));
    assert_eq!(rows.len(), count);
    for (text, phonemes) in rows {
        assert_eq!(model.tokens(text).1, Tokens::of(phonemes).ids, "{text}");
    }
}

#[test]
fn the_portuguese_voice_gets_the_tokens_of_python() {
    has_the_tokens_of_python(PT, parity::PORTUGUESE, 397);
}

#[test]
fn the_spanish_voice_gets_the_tokens_of_python() {
    has_the_tokens_of_python(ES, parity::SPANISH, 363);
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
            "In 2023, it covered $250,000 per depositor!",
            "ɪn twˈɛnti twˈɛnti θɹˈiː, ɪt kˈʌvəd tˈuː hˈʌndɹəd fˈɪfti θˈaʊzənd dˈɒləz pˈɜː dɪpˈɒzɪtə!",
        ),
        // A number is read whole, with its currency after it.
        ("$1", "wˈʌn dˈɒlə"),
        ("$1.5 million", "wˈʌn pˈɔɪnt fˈaɪv mˈɪljən dˈɒləz"),
        ("$250,000", "tˈuː hˈʌndɹəd fˈɪfti θˈaʊzənd dˈɒləz"),
        ("1, 2, 3", "wˈʌn, tˈuː, θɹˈiː"),
        ("1,500", "wˈʌn θˈaʊzənd fˈaɪv hˈʌndɹəd"),
        ("10%", "tˈɛn pəsˈɛnt"),
        ("3,000.50", "θɹˈiː θˈaʊzənd pˈɔɪnt fˈaɪv zˈɪəɹəʊ"),
        ("€40,000", "fˈɔːti θˈaʊzənd jˈʊəɹəʊz"),
        // aula's lexicon.
        ("stdout", "stˈændəd ˈaʊt"),
        ("kHz", "kˈɪləʊhɜːts"),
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
        ("e.g. this", "fə ɪɡzˈɑːmpəl ðˈɪs"),
        ("index.ts", "ˈɪndɛks dˈɒt tˌiːˈɛs"),
        ("join.wasm", "ʤˈɔɪn dˈɒt wˈɒzəm"),
        ("package.json", "pˈækɪʤ dˈɒt ʤˈeɪsən"),
        ("size.lock", "sˈaɪz dˈɒt lˈɒk"),
        // A word of the lexicon with marks, a possessive or a new line. The lexicon keeps a word joined to another word
        // (`x(Noether`) as the G2P reads it.
        ("'TOML'", "\"tˈɒməl\""),
        ("(WASM)", "(wˈɒzəm)"),
        ("Noether's voice", "nˈɜːtəz vˈɔɪs"),
        ("One line\nNoether on the next", "wˈʌn lˈaɪn nˈɜːtə ɒn ðə nˈɛkst"),
        ("Open package.json's keys.", "ˈəʊpən pˈækɪʤ dˈɒt ʤˈeɪsənz kˈiːz."),
        ("The JSON's keys.", "ðə ʤˈeɪsənz kˈiːz."),
        ("the WASM-based file", "ðə wˈɒzəm-bˈeɪst fˈaɪl"),
        ("word-for-word extracts", "wˈɜːd-fə-wˈɜːd ˈɛkstɹˌækts"),
        ("x(Noether", "ˈɛks(nəʊðə"),
        ("“WASM”", "“wˈɒzəm”"),
        // Symbols, units, maths, times and dates.
        (".ts", "dˈɒt tˌiːˈɛs"),
        ("03/04", "zˈɪəɹəʊ θɹˈiː zˈɪəɹəʊ fˈɔː"),
        ("2026-12-02", "tˈuː dɪsˈɛmbə twˈɛnti twˈɛnti sˈɪks"),
        ("25°C", "twˈɛnti fˈaɪv dɪɡɹˈiːz sˈɛlsiəs"),
        ("3/4", "θɹˈiː kwˈɔːtəz"),
        ("50 ms", "fˈɪfti mˈɪlɪsˌɛkəndz"),
        ("8GB", "ˈeɪt ɡˈɪɡəbˌaɪts"),
        ("9:30am", "nˈaɪn θˈɜːti ˌeɪˈɛm"),
        ("a => b", "ə ˈæɹəʊ bˈiː"),
        ("f'(x)", "ˈɛf pɹˈaɪm əv ˈɛks"),
        ("x ≠ y", "ˈɛks nˈɒt ˈiːkwəl tə wˈaɪ"),
        ("x²", "ˈɛks skwˈɛəd"),
        ("∑", "sˈʌm"),
        // A `say` that spells a name: the first "A" is a letter, and before a letter and a noun it is the article.
        ("A Y dot example", "ˌeɪwˈaɪ dˈɒt ɪɡzˈɑːmpəl"),
        ("A R dot example", "ˌeɪˈɑː dˈɒt ɪɡzˈɑːmpəl"),
        ("A U dot example", "ˌeɪjˈuː dˈɒt ɪɡzˈɑːmpəl"),
        ("A Y axis is vertical.", "ə wˈaɪ ˈæksɪs ɪz vˈɜːtɪkəl."),
    ] {
        assert_eq!(en.phonemes(text), phonemes, "{text}");
    }
}

/// Each form has the phonemes of its words: the spoken step runs before the G2P, so it gets no digit.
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
            ("a => b", "a seta b"),
            ("a != b", "a diferente de b"),
            ("a < b", "a menor que b"),
            ("o # aqui", "o cerquilha aqui"),
            ("∑ de tudo", "soma de tudo"),
            ("x ∈ A", "x pertence a A"),
            ("package.json", "package ponto json"),
            (".ts", "ponto T S"),
            ("x²", "x ao quadrado"),
            ("10⁻³", "10 elevado a menos 3"),
            ("custa R$ 3,5 milhões", "custa 3,5 milhões de reais"),
            ("custa R$ 20", "custa 20 reais"),
            ("em 12%", "em 12 por cento"),
            ("3,5", "três vírgula cinco"),
            ("1.024", "mil e vinte e quatro"),
            ("2024", "dois mil e vinte e quatro"),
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
            ("a => b", "a flecha b"),
            ("a != b", "a distinto de b"),
            ("a < b", "a menor que b"),
            ("el # aquí", "el numeral aquí"),
            ("∑ de todo", "suma de todo"),
            ("x ∈ A", "x pertenece a A"),
            ("package.json", "package punto json"),
            (".ts", "punto T S"),
            ("x²", "x al cuadrado"),
            ("10⁻³", "10 elevado a menos 3"),
            ("cuesta $ 3,5 millones", "cuesta 3,5 millones de pesos"),
            ("cuesta US$ 20", "cuesta 20 dólares"),
            ("en 12%", "en 12 por ciento"),
            ("Mira la figura No. 5. Es clara.", "Mira la figura número 5. Es clara."),
            ("3,5", "tres coma cinco"),
            ("1.024", "mil veinticuatro"),
            ("2024", "dos mil veinticuatro"),
        ],
    );
    // The voice has no token for the opening marks.
    let es = Model::of(ES);
    for text in ["¿Quién llama? ¡Nadie!", "Dime, ¿cuándo llegas?", "¿¡Cómo!?"] {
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
    // aula's lexicon reads "GB" as "gigabytes", and the entry of the project replaces it.
    assert_eq!(en.phonemes("GB"), en.phonemes("gigabytes"));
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
    let text =
        "It takes 50 ms. Then the |GB=ˈdʒiː ˈbiː| drive and the 2 |lead=ˈlɛd| pipes, as JSON, end.";
    let [_, heading, cue] = cues(en.script(video("Pipes", &[], "Units", &[text])));
    assert_eq!(
        cue.plain.join("|"),
        "It|takes|fifty|milliseconds.|Then|the|GB|drive|and|the|two|lead|pipes,|as|JSON,|end."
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
    let [title, _, _] = cues(pt.script(video("Dez ms", &[], "Fim", &["Fim."])));
    assert_eq!(title.plain, ["Dez", "milissegundos."]);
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
        let script = model.script(video(&over, &[], "A", &[most, &format!("Radio. {over}")]));
        let error = long(&start, &format!("{sounds} sounds and marks in 46"));
        assert_eq!(errors(&script.texts[0]), [("sentence-too-long", 1, &*error)]);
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
    assert_eq!(messages(&script.texts[0]), wanted(1));
    assert_eq!(messages(&script.texts[1]), [wanted(3), wanted(6)].concat());
    let joined = en.script(video("Pipes", &[], "Pipes", &["It is 4|GB=ˈɡɪɡəˌbaɪts|."]));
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
    assert_eq!(errors(&dots.texts[0]), [("title-no-spoken", 1, message)]);
}

#[test]
fn a_word_that_no_rule_reads_is_an_error_at_its_say() {
    let en = Model::of(EN);
    let script = en.script(video(
        "The 24/7 [sic] desk",
        &[],
        "From 10-20",
        &["It holds.", "I met [Dr. Lee] there. (Ca2+) goes in.", "Write to a@b.com."],
    ));
    let error = |line, word| ("say-unread", line, format!("say: no rule of aula reads \"{word}\""));
    let found = |problems: &[Diagnostic]| -> Vec<_> {
        let errors = errors(problems).into_iter();
        errors.map(|(_, line, text)| ("say-unread", line, text.to_owned())).collect()
    };
    assert_eq!(found(&script.texts[0]), [error(1, "24/7"), error(1, "[sic]")]);
    assert_eq!(
        found(&script.texts[1]),
        [
            error(3, "10-20"),
            error(6, "[Dr."),
            error(6, "Lee]"),
            error(6, "(Ca2+)"),
            error(7, "a@b.com."),
        ]
    );
    let phrase = sentences_of("In [sic] it is.", &[], EN).unwrap_err();
    assert_eq!(phrase.code.as_deref(), Some("say-unread"));
    let reading = sentences_of("The [gif](/dʒɪf ɪf/) is.", &[], EN).unwrap_err();
    assert_eq!(reading.code.as_deref(), Some("say-unread"));

    let read = [
        (
            EN,
            "On 24 May 2026, at 9:30am, Dr. Lee (e.g. in No. 5) paid $5 for 12x more. It is 50 ms, 10-20%, x², C++, v1.4.2 and package.json.",
        ),
        (
            PT,
            "Em 02/12/2026, às 9:30, o Dr. Lee (p. ex. na No. 5) pagou R$ 20. São 50 ms, 10-20%, x², C++, v1.4.2 e package.json.",
        ),
        (
            ES,
            "El 02/12/2026, a las 9:30, el Dr. Lee (p. ej. en la No. 5) pagó US$ 20. Son 50 ms, 10-20%, x², C++, v1.4.2 y package.json.",
        ),
    ];
    for (language, text) in read {
        let script = Model::of(language).script(video("A", &[], "A", &[text]));
        assert_eq!(errors(&script.texts[1]), []);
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
    let text = "(Vrelkin) and “Vrelkin's” file. Vrelkin, then.";
    assert_eq!(en.unclear(text), ["unknown Vrelkin"; 3]);
    // The common words, the numbers, the symbols and the words of aula's lexicon are known.
    let text = "The river is 50 ms wide at 9:30am, with x² ≤ 1, on GitHub.";
    assert_eq!(en.unclear(text), none);
    assert_eq!(
        en.unclear("The sin of x and cos x. Sin is here."),
        ["ambiguous sin: sine", "ambiguous cos: koz", "ambiguous Sin: sine"]
    );
    assert_eq!(
        en.unclear("In GB, (GB) is a code. a * 2"),
        ["ambiguous GB: gigabytes", "ambiguous GB: gigabytes", "ambiguous *: times"]
    );
    assert_eq!(
        en.unclear("At 3:00 we meet, or at 14:30."),
        ["ambiguous 3:00: three o'clock", "ambiguous 14:30: fourteen thirty"]
    );
    // A unit after a number and a time with "am" or "pm" have one reading.
    let text = "It is 4 GB or 8GB, at 9:30am and 3:00pm. The MB and 2 * 3.";
    assert_eq!(en.unclear(text), ["ambiguous *: times"]);
    // `GB` and `3:00` are ambiguous in English only. "nginx" is a word of the training that the model is not sure of.
    let pt = Model::of(PT);
    let text = "O Vrelkin de GB roda o nginx às 3:00.";
    assert_eq!(pt.unclear(text), ["unknown Vrelkin", "unsure nginx"]);
    assert_eq!(pt.unclear("O café e o pão estão na mesa."), none);
    let es = Model::of(ES);
    let text = "¿Vrelkin usa GB a las 3:00? El laser corta el metal.";
    assert_eq!(es.unclear(text), ["unknown Vrelkin", "unsure laser"]);
    assert_eq!(es.unclear("El café y el pan están en la mesa."), none);
}

#[test]
fn a_word_that_pronounce_or_the_lexicon_decides_is_clear() {
    let en = Model::of(EN);
    let found = |lexicon: &[(&str, &str)], says: &[&str]| {
        let script = en.script(video("The lexicon of sin", lexicon, "Lottie in GB", says));
        unclear(script).into_iter().map(|words| words.join(", ")).collect::<Vec<_>>()
    };
    // Only the use with no `pronounce`.
    let says = ["|Manim=ˈmæn ˈɪm| has |sin=ˈsaɪn| and 4 |GB=ˈɡɪɡəˌbaɪts|.", "Then sin is here."];
    assert_eq!(
        found(&[], &says),
        ["ambiguous sin: sine", "ambiguous GB: gigabytes", "ambiguous sin: sine"]
    );
    let lexicon = [("Vrelkin", "ˈvɹɛl ˈkɪn"), ("GB", "ˈɡɪɡəˌbaɪts"), ("sin", "ˈsaɪn")];
    let says = ["Vrelkin's GB and Lottie, with sin and (Vrelkin)."];
    assert_eq!(found(&lexicon, &says), ["", "", ""]);
}

#[test]
fn two_asset_caches_use_one_model() {
    cached(&text_model(EN)[0]);
    cached(&voice_files(EN)[0]);
    let models = Arc::<Models>::default();
    let time = |cache: PathBuf| {
        let voice = Voice::new(EN, cache, Arc::clone(&models), Arc::new(cached_dag::Disk));
        let words = vec!["Go.".to_owned()];
        let sentence = SpokenSentence { ipa: vec![], plain: "Go.".to_owned(), words };
        voice.time(&sentence).map(|time| format!("{time:?}")).unwrap()
    };
    // The second cache has no file: a voice that reads a model again gives an error.
    assert_eq!(time(cache()), time("/nonexistent".into()));
}
