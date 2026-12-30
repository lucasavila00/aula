//! The cleaning of the folders of aula.

use std::fs::{self, File};
use std::path::Path;
use std::time::{Duration, SystemTime};

use cached_dag::results::{BUILT_IN, folders};
use cached_dag::{Disk, clean};

const DAY: Duration = Duration::from_secs(24 * 60 * 60);

/// The files of a real disk, with the table of a computer.
#[test]
fn only_the_folders_of_the_results_are_cleaned() {
    let cache = Path::new(env!("CARGO_TARGET_TMPDIR")).join("results");
    let _ = fs::remove_dir_all(&cache);
    let write = |path: &str| {
        let path = cache.join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, [0; 5000]).unwrap();
        path
    };
    let results = [
        "aula-speech/a",
        "aula-measured/a.json",
        "aula-check/a",
        "aula-draw/a",
        "aula-mix/a",
        "aula-render/a",
        "aula-sound/a",
    ]
    .map(write);
    let cdn = write("cdn/a/voice.bin");
    let packages = write("aula-packages/a");
    let there = || results.each_ref().map(|path| path.exists());
    let start = SystemTime::now();
    let clean_on = |day| clean(&folders(&cache, &BUILT_IN), start + DAY * day, &Disk).unwrap();

    clean_on(29);
    assert_eq!(there(), [true; 7]);
    for used in &results[1..] {
        File::open(used).unwrap().set_modified(start + DAY * 20).unwrap();
    }
    clean_on(32);
    assert_eq!(there(), [true; 7]);
    clean_on(51);
    assert_eq!(there(), [true, false, false, false, false, false, false]);
    clean_on(91);
    assert_eq!(there(), [false; 7]);
    assert!(cdn.exists() && packages.exists() && cache.join("aula-measured").exists());
    fs::remove_dir_all(&cache).unwrap();
}
