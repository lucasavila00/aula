use std::io::Cursor;

use super::*;

/// What the file with the bytes `b` is.
fn probe_bytes(b: &[u8]) -> Found {
    probe_clip(Cursor::new(b)).expect("the bytes are there")
}

/// A file of the clips of the `embed-clip` fixture.
fn file(name: &str) -> Vec<u8> {
    let path = format!("{}/../../fixtures/embed-clip/{name}", env!("CARGO_MANIFEST_DIR"));
    std::fs::read(&path).unwrap_or_else(|e| panic!("{path}: {e}"))
}

/// A WAV header: PCM, mono, 8000 Hz, `samples` samples of 16 bits.
fn wav(samples: u32, format: u16) -> Vec<u8> {
    let mut b = Vec::new();
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&(36 + samples * 2).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes());
    b.extend_from_slice(&format.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&8000u32.to_le_bytes());
    b.extend_from_slice(&16000u32.to_le_bytes());
    b.extend_from_slice(&2u16.to_le_bytes());
    b.extend_from_slice(&16u16.to_le_bytes());
    b.extend_from_slice(b"data");
    b.extend_from_slice(&(samples * 2).to_le_bytes());
    b.resize(44 + samples as usize * 2, 0);
    b
}

fn seconds(found: &Found) -> f64 {
    match found {
        Ok(Clip::Video { seconds, .. } | Clip::Sound { seconds, .. }) => *seconds,
        other => panic!("{other:?}"),
    }
}

#[test]
fn reads_the_kind_the_format_and_the_length_of_each_file_the_example_plays() {
    let mp4 = probe_bytes(&file("clips/demo.mp4"));
    assert!(matches!(mp4, Ok(Clip::Video { format: "mp4", .. })), "{mp4:?}");
    let webm = probe_bytes(&file("clips/demo.webm"));
    assert!(matches!(webm, Ok(Clip::Video { format: "webm", .. })), "{webm:?}");
    let wav = probe_bytes(&file("samples/tone.wav"));
    assert!(matches!(wav, Ok(Clip::Sound { format: "wav", .. })), "{wav:?}");
    let mp3 = probe_bytes(&file("samples/tone.mp3"));
    assert!(matches!(mp3, Ok(Clip::Sound { format: "mp3", .. })), "{mp3:?}");
    for found in [&mp4, &webm, &wav, &mp3] {
        assert!(seconds(found) > 0.0);
    }
    assert_eq!(probe_bytes(&file("samples/tone.png")), Ok(Clip::Image { format: "png" }));
    assert_eq!(probe_bytes(&file("samples/tone.jpg")), Ok(Clip::Image { format: "jpeg" }));
}

#[test]
fn the_length_of_a_wav_is_its_samples_over_its_rate() {
    assert_eq!(probe_bytes(&wav(16000, 1)), Ok(Clip::Sound { format: "wav", seconds: 2.0 }));
}

#[test]
fn a_wav_that_is_not_pcm_a_wav_with_no_samples_and_a_truncated_file_are_problems() {
    assert_eq!(probe_bytes(&wav(100, 3)), Err("is a WAV file that is not PCM (format 3)".into()));
    assert_eq!(probe_bytes(&wav(0, 1)), Err("has no length in its header".into()));
    let cut = "is a WAV file that is cut short in its header";
    assert_eq!(probe_bytes(&wav(100, 1)[..30]), Err(cut.into()));
    assert!(probe_bytes(&file("clips/demo.mp4")[..40]).is_err());
    assert!(probe_bytes(&file("clips/demo.webm")[..30]).is_err());
}

#[test]
fn a_codec_that_aula_does_not_play_is_a_problem_that_names_the_formats() {
    let mut hevc = file("clips/demo.mp4");
    let at = hevc.windows(4).rposition(|w| w == b"avc1").expect("avc1");
    hevc[at..at + 4].copy_from_slice(b"hvc1");
    assert_eq!(
        probe_bytes(&hevc),
        Err("has the video codec hvc1, and aula plays H.264 (avc1) in MP4".into())
    );
}

#[test]
fn an_unknown_format_is_a_problem_that_names_the_formats() {
    let found = probe_bytes(b"just some text, not a media file").unwrap_err();
    assert!(found.starts_with("has an unknown format: aula plays MP4"), "{found}");
}

/// A clip whose movie box is after its sound and its pictures is a large file with its facts at the end.
#[test]
fn a_large_clip_is_read_in_parts() {
    struct Counted(Cursor<Vec<u8>>, usize);
    impl Read for Counted {
        fn read(&mut self, to: &mut [u8]) -> io::Result<usize> {
            let count = self.0.read(to)?;
            self.1 += count;
            Ok(count)
        }
    }
    impl Seek for Counted {
        fn seek(&mut self, to: io::SeekFrom) -> io::Result<u64> {
            self.0.seek(to)
        }
    }
    let demo = file("clips/demo.mp4");
    let mut boxed: Vec<u8> = Vec::new();
    for found in boxes(&*demo, 0, demo.len()).filter(|one| !one.is("moov")) {
        boxed.extend(&demo[found.start - 8..found.end]);
    }
    boxed.extend((8 + (4u32 << 20)).to_be_bytes());
    boxed.extend(b"free");
    boxed.resize(boxed.len() + (4 << 20), 0);
    let moov = boxes(&*demo, 0, demo.len()).find(|one| one.is("moov")).expect("moov");
    boxed.extend(&demo[moov.start - 8..moov.end]);
    let mut large = Counted(Cursor::new(boxed), 0);
    assert_eq!(probe_clip(&mut large).unwrap(), probe_bytes(&demo));
    assert!(large.1 < 1 << 19, "{} bytes read", large.1);
}

#[test]
fn a_read_that_fails_is_an_error() {
    struct Broken;
    impl Read for Broken {
        fn read(&mut self, _: &mut [u8]) -> io::Result<usize> {
            Err(io::Error::other("the disk is gone"))
        }
    }
    impl Seek for Broken {
        fn seek(&mut self, _: io::SeekFrom) -> io::Result<u64> {
            Ok(100)
        }
    }
    assert_eq!(probe_clip(Broken).unwrap_err().to_string(), "the disk is gone");
}
