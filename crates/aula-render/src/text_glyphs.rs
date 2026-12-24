//! A golden picture of text that needs the fallback face (#551): the IPA letters of
//! phonemes (`ʃ ɹ ɛ ɒ ː`), the arrows and a Greek letter, in regular, semibold and slanted
//! text. The test draws the frame and compares it with `fixtures/text-glyphs.png`. The
//! body face has none of these characters: without the fallback face, each is the box of a missing glyph.
//!
//! The comparison is pixel by pixel with a channel delta of at most [`LIMIT`]: the renderer
//! draws the same pixels on a machine on every run, and the limit keeps the test from failing
//! when another CPU rounds an antialiased edge in another way. A missing glyph, a wrong
//! weight, a wrong place or another size is far above it.
//!
//! To change the picture on purpose, run
//! `UPDATE_SNAPSHOTS=1 cargo test -p aula-render text_glyphs`, look at the new
//! `fixtures/text-glyphs.png`, and commit it.

use aula_mobject::Mob;
use aula_mobject::color::WHITE;
use aula_mobject::text::{BOLD, Slant, TextStyle, text, text_styled};
use vello_cpu::Pixmap;

use crate::manim::player;

const GOLDEN: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/fixtures/text-glyphs.png");

/// The largest channel delta from the golden picture.
const LIMIT: u8 = 2;

const SENTENCE: &str = "ʃˌiː kˈiːps ðə fɹˈɛʃ bɹˈɛd ˌɒn ðə tˈɒp ʃˈɛlf.";

fn frame() -> Vec<Mob> {
    let bold = TextStyle { weight: Some(BOLD), ..TextStyle::default() };
    let mixed = TextStyle {
        t2w: vec![("fɹˈɛʃ".into(), BOLD), ("ˌɒn".into(), BOLD)],
        t2s: vec![("ʃˈɛlf".into(), Slant::Italic)],
        ..TextStyle::default()
    };
    let rows = [
        text("ʃ ɹ ɛ ɒ ː ə ð l f ˈ ˌ", 48.0, WHITE).expect("the house font"),
        text(SENTENCE, 30.0, WHITE).expect("the house font"),
        text_styled(SENTENCE, 30.0, WHITE, &bold).expect("the house font"),
        text_styled(SENTENCE, 30.0, WHITE, &mixed).expect("the house font"),
        text("ɑ\u{303} θ χ ↓ → ↗ ↘", 36.0, WHITE).expect("the house font"),
    ];
    rows.into_iter().enumerate().map(|(i, row)| row.move_to([0.0, 2.8 - i as f64 * 1.45])).collect()
}

fn mismatch(ours: &[u8], golden: &[u8]) -> Option<String> {
    if ours.len() != golden.len() {
        return Some(format!("the frame has {} bytes, the golden {}", ours.len(), golden.len()));
    }
    let mut past = 0;
    let mut worst = (0, 0);
    for (i, (a, b)) in ours.chunks(4).zip(golden.chunks(4)).enumerate() {
        let delta = (0..3).map(|k| a[k].abs_diff(b[k])).max().unwrap();
        if delta > LIMIT {
            past += 1;
        }
        if delta > worst.0 {
            worst = (delta, i);
        }
    }
    (past > 0).then(|| {
        let (delta, i) = worst;
        format!("{past} pixels past {LIMIT}, worst ({}, {}): delta {delta}", i % 854, i / 854)
    })
}

#[test]
fn text_glyphs_match_the_golden_picture() {
    let mut player = player(&frame());
    if std::env::var_os("UPDATE_SNAPSHOTS").is_some() {
        std::fs::write(GOLDEN, player.png(0)).expect("the golden picture is written");
        return;
    }
    let ours = player.frame(0).to_vec();
    let png = std::fs::read(GOLDEN).unwrap_or_else(|e| {
        panic!(
            "{GOLDEN}: {e}\nMake it with: UPDATE_SNAPSHOTS=1 cargo test -p aula-render text_glyphs"
        )
    });
    let golden = Pixmap::from_png(std::io::Cursor::new(png)).expect("the golden picture is a PNG");
    if let Some(difference) = mismatch(&ours, golden.data_as_u8_slice()) {
        let actual = std::env::temp_dir().join("aula-text-glyphs-actual.png");
        std::fs::write(&actual, player.png(0)).expect("the new picture is written");
        panic!(
            "the text frame differs from {GOLDEN}: {difference}\nThe new picture is {}.\nIf the change is on purpose, run UPDATE_SNAPSHOTS=1 cargo test -p aula-render text_glyphs, look at {GOLDEN} and commit it.",
            actual.display()
        );
    }
}
