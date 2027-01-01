//! What the pages say about the changes of a draft, of a version and of a commit: one case for each story of
//! `packages/aula-storybook/src/cloud/changes.stories.tsx`, through the router.
//!
//! The Storybook shows the answers from the files of `storybook/`, which `packages/aula-cloud-client` copies. To write them
//! again: `UPDATE_SNAPSHOTS=1 cargo test -p aula-cloud-bff changes`, look at the diff, then run `pnpm build:engine`.

use std::collections::BTreeMap;
use std::env;
use std::iter;
use std::path::{Path, PathBuf};

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde::Deserialize;

use super::*;

const DAY: &str = "2026-12-01T10:00:00.000Z";
/// The branch of the draft of each case. The other pages of the stories have the same one.
const DRAFT: &str = "feature/add-docs";
/// The person with code mode on. Ana has it off.
const CODER: &str = "coder";
/// Another file of `FILES` than `PICTURE`: the thumbnail that a draft changed.
const OTHER_PICTURE: &str = "2222222222222222222222222222222222222222222222222222222222222222.png";
/// The commits of git have the time of the test in their hash: a file has this one in the place of the base.
const BASE: &str = "3a5f0c1e9b7d2468ace13579bdf02468ace13579";

/// The hash of `parts`. `Video::text` gives each hash the parts that a real build gives it
/// (`crates/aula-check/src/snapshot.rs`): so a change here gives the pages what the same change of a project gives them.
fn hash(parts: &[&str]) -> String {
    format!("{:x}", Sha256::digest(parts.join("\n")))
}

#[derive(Clone)]
struct Chapter {
    id: String,
    heading: String,
    /// The text of each paragraph.
    says: Vec<String>,
    /// The text of its `show`.
    shows: &'static str,
    /// What it draws after its card. The picture hash of a real build does not have the number and the heading of the card.
    picture: &'static str,
    /// Its pauses and its pronunciations.
    timing: &'static str,
    /// Its length in tenths of a second. `None`: the length of its words.
    tenths: Option<u32>,
}

#[derive(Clone)]
struct Video {
    id: String,
    /// Another text is another `linkId`.
    link: String,
    title: String,
    narrator: &'static str,
    voices: Vec<&'static str>,
    music: &'static str,
    captions: &'static str,
    /// A file of `FILES`.
    thumbnail: &'static str,
    /// Its heading is the title.
    intro: Chapter,
    chapters: Vec<Chapter>,
}

#[derive(Clone)]
struct Playlist {
    id: String,
    title: String,
    description: &'static str,
    videos: Vec<Video>,
}

#[derive(Clone)]
struct Site {
    description: &'static str,
    playlists: Vec<Playlist>,
}

/// The id of a title: `What interest is` is `what-interest-is`.
fn id_of(title: &str) -> String {
    let words = title.split(|letter: char| !letter.is_ascii_alphanumeric());
    let words: Vec<_> = words.filter(|word| !word.is_empty()).map(str::to_lowercase).collect();
    words.join("-")
}

fn chapter(heading: &str, says: &[&str]) -> Chapter {
    Chapter {
        id: id_of(heading),
        heading: heading.to_owned(),
        says: says.iter().map(|&text| text.to_owned()).collect(),
        shows: "the picture fades in",
        picture: "",
        timing: "",
        tenths: None,
    }
}

fn video(title: &str, chapters: Vec<Chapter>) -> Video {
    Video {
        id: id_of(title),
        link: id_of(title),
        title: title.to_owned(),
        narrator: "aula/george",
        voices: vec!["aula/george", "aula/dora"],
        music: "",
        captions: "",
        thumbnail: PICTURE,
        intro: Chapter { id: "intro".to_owned(), tenths: Some(25), ..chapter(title, &[]) },
        chapters,
    }
}

fn playlist(title: &str, description: &'static str, videos: Vec<Video>) -> Playlist {
    Playlist { id: id_of(title), title: title.to_owned(), description, videos }
}

fn site(playlists: Vec<Playlist>) -> Site {
    Site { description: "Short videos about money.", playlists }
}

/// `site`, with the change `change`.
fn with(site: &Site, change: impl FnOnce(&mut Site)) -> Site {
    let mut site = site.clone();
    change(&mut site);
    site
}

impl Site {
    fn videos(&mut self) -> impl Iterator<Item = &mut Video> {
        self.playlists.iter_mut().flat_map(|playlist| &mut playlist.videos)
    }

    fn video(&mut self, id: &str) -> &mut Video {
        self.videos().find(|video| video.id == id).unwrap()
    }
}

impl Video {
    fn chapter(&mut self, id: &str) -> &mut Chapter {
        self.chapters.iter_mut().find(|chapter| chapter.id == id).unwrap()
    }

    /// The intro, then each chapter.
    fn parts(&self) -> impl Iterator<Item = &Chapter> {
        iter::once(&self.intro).chain(&self.chapters)
    }

    fn description(&self) -> &str {
        self.parts().flat_map(|chapter| &chapter.says).next().unwrap()
    }

    /// The times of its parts, which each of its voices has.
    fn starts(&self) -> Value {
        let seconds = |tenths: u32| f64::from(tenths) / 10.0;
        let mut end = 0;
        let (mut chapters, mut paragraphs) = (Vec::new(), Vec::new());
        for chapter in self.parts() {
            chapters.push(seconds(end));
            // The heading takes three seconds, and each word 0.4.
            let mut at = end + 30;
            let starts = chapter.says.iter().map(|text| {
                let start = at;
                at += 4 * u32::try_from(text.split_whitespace().count()).unwrap();
                seconds(start)
            });
            paragraphs.push(starts.collect::<Vec<_>>());
            end = chapter.tenths.map_or(at + 10, |tenths| end + tenths);
        }
        json!({ "chapters": chapters, "paragraphs": paragraphs, "end": seconds(end) })
    }

    /// What it says and shows: its text file.
    fn text(&self) -> Value {
        let chapters = self.parts().map(|chapter| {
            let picture = hash(&[chapter.picture]);
            let says = chapter.says.join("\n");
            let mut items = vec![json!({ "kind": "show", "text": chapter.shows })];
            for text in &chapter.says {
                items.push(json!({ "kind": "paragraph", "text": "" }));
                items.push(json!({ "kind": "say", "text": text }));
            }
            json!({
                "id": chapter.id, "heading": chapter.heading, "picture": picture, "items": items,
                "fingerprint": hash(&[&picture, &chapter.heading, &says, chapter.timing]),
            })
        });
        let chapters: Vec<_> = chapters.collect();
        let settings = [self.music, self.captions, self.thumbnail];
        let settings = settings.join("\n");
        let head = hash(&[self.description(), self.narrator, &settings]);
        json!({ "id": self.id, "title": self.title, "head": head, "chapters": chapters })
    }
}

/// A page that shows changes.
#[derive(Clone, Copy)]
enum Page {
    /// The page of the draft.
    Draft,
    /// The page of the draft, whose commits have no version.
    DraftAlone,
    /// The page of the draft, for a person with code mode on.
    DraftCodeMode,
    /// The page of the commit of the draft.
    Commit,
    /// The page of the version that the draft published, for a person with code mode on.
    Version,
    /// The page of the changes of this video of the draft.
    Video(&'static str),
}

/// A story: the videos of the base and those of the draft.
struct Case {
    /// The name of its file, and the address of its project.
    name: &'static str,
    page: Page,
    /// `None`: the project has no version.
    base: Option<Site>,
    /// `None`: the build of the draft did not start.
    draft: Option<Site>,
}

/// The project of most cases: three videos, and eight chapters.
fn money() -> Site {
    let interest = video(
        "Compound interest",
        vec![
            chapter(
                "What interest is",
                &[
                    "A lender gives money now and asks for more later.",
                    "Interest is the price of money.",
                    "You pay it every month, and the bank keeps a part of it. The part is small at first.",
                    "This is a reserve.",
                    "The bank keeps a part of it.",
                    "The rest of the chapter stays the same.",
                    "It has two sentences more.",
                ],
            ),
            chapter("The formula", &["The formula has three letters."]),
            chapter("Doubling time", &["Money doubles in ten years."]),
        ],
    );
    let simple = video(
        "Simple interest",
        vec![
            chapter("A fee for a loan", &["The fee is the same each year."]),
            chapter("Ten years", &["Ten fees are the price of ten years."]),
            chapter("An easy sum", &["Multiply three numbers."]),
        ],
    );
    let budget = video(
        "Your first budget",
        vec![
            chapter("What comes in", &["Write what you earn."]),
            chapter("What goes out", &["Then write what you pay."]),
        ],
    );
    site(vec![
        playlist("Money", "How a loan works.", vec![interest, simple]),
        playlist("Saving", "How to keep some money.", vec![budget]),
    ])
}

fn inflation() -> Video {
    video(
        "What inflation is",
        vec![
            chapter("The same bread", &["The bread costs more than last year."]),
            chapter("A basket of things", &["Take the price of a full basket."]),
            chapter("Your salary", &["A salary that stays the same buys less."]),
        ],
    )
}

/// A video of seven chapters, which starts with `first`.
fn of_seven(title: &str, first: &str) -> Video {
    let headings =
        ["Start", "The door", "The desk", "The safe", "The screens", "The people", "End"];
    let chapters = headings.iter().map(|heading| match *heading {
        "Start" => chapter(heading, &[first]),
        _ => chapter(heading, &[&format!("This part is about {}.", heading.to_lowercase())]),
    });
    video(title, chapters.collect())
}

/// `money`, with a video of each kind of change.
fn all_kinds() -> (Site, Site) {
    let base = with(&money(), |site| site.playlists[1].videos.push(inflation()));
    let draft = with(&money(), |site| {
        let first = video("First Video", vec![chapter("Hello", &["This is the first video."])]);
        site.playlists[0].videos.insert(0, first);
        let interest = site.video("compound-interest");
        let words = &mut interest.chapter("what-interest-is").says;
        words[1] = "Interest is the price of time.".to_owned();
        words[2] = "Think of a house. At first, most of what you pay is the price of a loan, and only a little is yours.".to_owned();
        words.remove(3);
        words.insert(4, "You pay it each year.".to_owned());
        interest.chapter("the-formula").picture = "a larger formula";
        interest.chapters.push(chapter("An example", &["Put 100 in the bank."]));
    });
    (base, draft)
}

/// Three videos with four chapters each.
fn first_version() -> Site {
    with(&money(), |site| {
        let more = [
            ("compound-interest", "An example", "Put 100 in the bank."),
            ("simple-interest", "When it ends", "The last fee is the end of the loan."),
            ("your-first-budget", "What stays", "Keep what stays."),
            ("your-first-budget", "Each month", "Do it again each month."),
        ];
        for (id, heading, says) in more {
            site.video(id).chapters.push(chapter(heading, &[says]));
        }
    })
}

/// A video whose fourteen chapters all change but the first one: twelve have other words, the last one goes, and one comes.
fn many_chapters() -> (Site, Site) {
    let parts = [
        "door",
        "desk",
        "safe",
        "vault",
        "screens",
        "loans",
        "savings",
        "cards",
        "reserve",
        "branch",
        "auditor",
        "regulator",
    ];
    let tour = |says: &str, picture, last: Chapter| {
        let mut chapters = vec![chapter("The tour starts", &["A bank has many rooms."])];
        chapters.extend(parts.iter().map(|part| Chapter {
            picture,
            ..chapter(&format!("The {part}"), &[&format!("{says} the {part}.")])
        }));
        chapters.push(last);
        video("A tour of a bank", chapters)
    };
    let old = tour("This is", "", chapter("The way out", &["The tour ends here."]));
    let new = tour("Now look at", "a large room", chapter("The shop", &["Buy a small bank."]));
    let of = |tour| with(&money(), |site| site.playlists[0].videos.insert(0, tour));
    (of(old), of(new))
}

const LONG: &str = "Introducing the complete catalog of the videos about money, with each of the playlists of the finance team and of its guests";

/// Gives the intro of the video on compound interest the hook `says`.
fn hook(site: &mut Site, says: &str) {
    let intro = &mut site.video("compound-interest").intro;
    (intro.says, intro.tenths) = (vec![says.to_owned()], None);
}

/// The videos of `all_kinds`, with long titles and headings.
fn long_titles() -> (Site, Site) {
    let (mut base, mut draft) = all_kinds();
    for site in [&mut base, &mut draft] {
        for video in site.videos() {
            video.title = format!("{}: {LONG}", video.title);
            video.intro.heading.clone_from(&video.title);
            for chapter in &mut video.chapters {
                chapter.heading = format!(
                    "{}, and all the other things that this long chapter says",
                    chapter.heading
                );
            }
        }
    }
    (base, draft)
}

fn cases() -> Vec<Case> {
    let case =
        |name, base, draft| Case { name, page: Page::Draft, base: Some(base), draft: Some(draft) };
    // A change of `money`.
    let of_money = |name, change: &dyn Fn(&mut Site)| case(name, money(), with(&money(), change));
    let replaced = |name, title: &str, id: &str| {
        let of = |video| site(vec![playlist("Tours", "Look at a bank.", vec![video])]);
        let new = Video {
            id: id.to_owned(),
            link: id.to_owned(),
            ..of_seven(title, "A run starts with a rumour.")
        };
        case(name, of(of_seven("The old tour", "Here is the old tour.")), of(new))
    };
    let with_inflation = || with(&money(), |site| site.playlists[0].videos.push(inflation()));
    let investing = |titles: &[&str]| {
        let videos = titles.iter().map(|title| {
            video(
                title,
                vec![
                    chapter("A promise", &["It is a promise to pay."]),
                    chapter("Its price", &["The price moves each day."]),
                ],
            )
        });
        let list = playlist("Investing", "Bonds and shares.", videos.collect());
        with(&money(), |site| site.playlists.push(list))
    };
    let ((many, many_now), (kinds, kinds_now)) = (many_chapters(), all_kinds());
    let (long, long_now) = long_titles();
    let of_kinds =
        |name, page| Case { name, page, base: Some(kinds.clone()), draft: Some(kinds_now.clone()) };
    vec![
        replaced("video-replaced", "Bank runs", "bank-runs"),
        replaced("video-replaced-same-title", "The old tour", "the-new-tour"),
        case("video-added", money(), with_inflation()),
        case("video-removed", with_inflation(), money()),
        case("playlist-added", money(), investing(&["What a bond is"])),
        case("playlist-removed", investing(&["What a bond is", "What a share is"]), money()),
        case("many-chapters", many, many_now),
        of_kinds("all-kinds", Page::Draft),
        of_money("video-id", &|site| site.video("simple-interest").id = "easy-interest".to_owned()),
        of_money("video-link", &|site| {
            site.video("simple-interest").link = "another link".to_owned();
        }),
        of_money("video-moved", &|site| {
            let moved = site.playlists[0].videos.pop().unwrap();
            site.playlists[1].videos.push(moved);
        }),
        of_money("project-order", &|site| {
            site.playlists[0].videos.reverse();
            site.playlists.reverse();
        }),
        of_money("project-texts", &|site| {
            site.description = "Short videos about money, for each new person of the team.";
            site.playlists[0].title = "Loans".to_owned();
            site.playlists[1].description = "How to keep some money each month.";
        }),
        of_money("title-and-narrator", &|site| {
            let video = site.video("simple-interest");
            (video.title, video.narrator) = ("Interest with an easy sum".to_owned(), "aula/dora");
            video.intro.heading.clone_from(&video.title);
        }),
        of_money("music-and-thumbnail", &|site| {
            let video = site.video("simple-interest");
            (video.music, video.captions) = ("other music", "larger captions");
            video.thumbnail = OTHER_PICTURE;
        }),
        of_money("voices", &|site| site.video("simple-interest").voices.truncate(1)),
        // The background of the theme is in each chapter.
        of_money("theme", &|site| {
            for video in site.videos() {
                for chapter in iter::once(&mut video.intro).chain(&mut video.chapters) {
                    chapter.picture = "a dark background";
                }
            }
        }),
        of_money("chapter-added-and-removed", &|site| {
            let chapters = &mut site.video("compound-interest").chapters;
            chapters.remove(1);
            chapters.push(chapter("An example", &["Put 100 in the bank."]));
        }),
        case("intro-hook", with(&money(), |site| hook(site, "One bank pays 5 percent.")), {
            with(&money(), |site| hook(site, "Two banks pay 5 percent, and one pays more."))
        }),
        of_money("chapter-order", &|site| {
            site.video("compound-interest").chapters.swap(1, 2);
        }),
        of_money("chapter-heading", &|site| {
            site.video("compound-interest").chapter("the-formula").heading =
                "The formula of interest".to_owned();
        }),
        of_money("chapter-timing", &|site| {
            site.video("compound-interest").chapter("the-formula").timing = "a longer pause";
        }),
        of_money("chapter-move-text", &|site| {
            site.video("compound-interest").chapter("the-formula").shows = "the formula comes in";
        }),
        of_money("chapter-picture", &|site| {
            site.video("compound-interest").chapter("the-formula").picture = "a larger formula";
        }),
        of_money("paragraphs", &|site| {
            let words = &mut site.video("compound-interest").chapter("what-interest-is").says;
            words[1] = "Interest is the price of time.".to_owned();
            words.remove(3);
            words.push("The next chapter has the formula.".to_owned());
        }),
        of_money("no-change", &|_| ()),
        Case { name: "first-version", page: Page::Draft, base: None, draft: Some(first_version()) },
        Case { name: "no-base", page: Page::DraftAlone, base: Some(money()), draft: Some(money()) },
        Case { name: "not-ready", page: Page::Draft, base: Some(money()), draft: None },
        of_kinds("code-mode", Page::DraftCodeMode),
        case("long-titles", long, long_now),
        of_kinds("of-version", Page::Version),
        Case {
            name: "of-first-version",
            page: Page::Version,
            base: None,
            draft: Some(first_version()),
        },
        of_kinds("of-commit", Page::Commit),
        of_kinds("one-video-added", Page::Video("first-video")),
        of_kinds("one-video-removed", Page::Video("what-inflation-is")),
        of_kinds("one-video-changed", Page::Video("compound-interest")),
    ]
}

impl Install {
    /// The site file of `site` for the project at `address`, with the files of its videos.
    async fn site_file(&self, address: &str, site: &Site) -> SiteFile {
        let mut videos = Vec::new();
        for video in site.playlists.iter().flat_map(|playlist| &playlist.videos) {
            let starts = video.starts();
            let of_voices = json!({ "aula/george": starts, "aula/dora": starts });
            let chapters = video.parts().zip(starts["chapters"].as_array().unwrap());
            let chapters = chapters.map(|(chapter, start)| {
                json!({ "id": chapter.id, "heading": chapter.heading, "start": start })
            });
            videos.push(json!({
                "id": video.id, "linkId": link_id(address, &video.link), "title": video.title,
                "description": video.description(), "seconds": starts["end"], "narrator": video.narrator,
                "voices": video.voices, "picture": video.thumbnail,
                "settings": {
                    "music": hash(&[video.music]),
                    "captions": hash(&[video.captions]),
                }, "chapters": chapters.collect::<Vec<_>>(),
                "text": self.keeps(TEXTS, &video.text()).await,
                "play": self.plays_with(&video.id, &of_voices, &json!({})).await,
            }));
        }
        let playlists = site.playlists.iter().map(|playlist| {
            let videos: Vec<_> = playlist.videos.iter().map(|video| &video.id).collect();
            json!({
                "id": playlist.id, "title": playlist.title, "description": playlist.description,
                "videos": videos,
            })
        });
        serde_json::from_value(json!({
            "project": self.id(address).await.key(), "aula": "1.9.0", "description": site.description,
            "playlists": playlists.collect::<Vec<_>>(), "videos": videos,
        }))
        .unwrap()
    }

    /// Makes the project at `address`, with an empty folder of work.
    async fn starts(&self, address: &str) {
        assert!(self.create(address).await);
        fs::remove_dir_all(self.work()).unwrap();
        fs::create_dir(self.work()).unwrap();
        self.clone_of(address).await;
    }

    /// A push of the draft, whose build passed with the videos of `site`.
    async fn pushes(&self, address: &str, draft: &str, site: Option<&Site>) -> String {
        let text = format!("{draft} {}", self.git(&["rev-list", "--all", "--count"]));
        let commit = self.push(draft, &text);
        let project = self.id(address).await;
        self.git_build.follow(&project, draft, By::Close(&ana())).await.unwrap();
        if let Some(site) = site {
            let site = self.site_file(address, site).await;
            self.built(address, draft, &commit, DAY, &site).await;
        }
        commit
    }

    /// Publishes the draft, and starts the next one from its version. Gives the commit of the version.
    async fn publishes_draft(&self, address: &str, draft: &str, commit: &str) -> String {
        let body = json!({ "address": address, "branch": draft, "commit": commit });
        let (status, answer) = self.act("draft/publish", body).await;
        assert_eq!(status, StatusCode::SEE_OTHER, "{answer}");
        let main = self.main();
        self.git(&["checkout", "-q", "-B", "work", &main]);
        main
    }

    /// What the page at `path` has of the changes, with `BASE` in the place of the commit `base`.
    async fn changes_at(&self, person: &str, path: &str, base: &str) -> Value {
        let (component, page) = self.page_of(person, path).await;
        assert_ne!(component, "Error", "{path}: {page}");
        let of_changes = ["base", "changes", "notPublishable", "video"];
        let props = page.as_object().unwrap().iter();
        // The page of a commit has a property `video` too, in `commit`.
        let props = props.filter(|(name, _)| of_changes.contains(&name.as_str()));
        let file: Value = props.map(|(name, value)| (name.clone(), value.clone())).collect();
        let text = file.to_string();
        serde_json::from_str(&if base.is_empty() { text } else { text.replace(base, BASE) })
            .unwrap()
    }

    /// The answer of the page of a case.
    async fn answer(&self, Case { name, page, base, draft }: &Case) -> Value {
        self.starts(name).await;
        let mut main = String::new();
        if let Some(base) = base {
            let commit = self.pushes(name, "ana/first", Some(base)).await;
            main = self.publishes_draft(name, "ana/first", &commit).await;
        }
        if matches!(page, Page::DraftAlone) {
            self.git(&["checkout", "-q", "--orphan", "alone"]);
        }
        let commit = self.pushes(name, DRAFT, draft.as_ref()).await;
        let project = format!("/acme/projects/{name}");
        let (person, path) = match page {
            Page::Draft | Page::DraftAlone => ("ana", format!("drafts/{DRAFT}")),
            Page::DraftCodeMode => (CODER, format!("drafts/{DRAFT}")),
            Page::Commit => (CODER, format!("commits/{DRAFT}/{commit}")),
            Page::Video(video) => ("ana", format!("changes/{}/{DRAFT}", link_id(name, video))),
            Page::Version => {
                self.publishes_draft(name, DRAFT, &commit).await;
                (CODER, format!("history/{}", if base.is_some() { 2 } else { 1 }))
            }
        };
        self.changes_at(person, &format!("{project}/{path}"), &main).await
    }
}

/// The `linkId` of the video with the text `link` in the project at `address`.
fn link_id(address: &str, link: &str) -> String {
    URL_SAFE_NO_PAD.encode(&Sha256::digest(format!("{address}/{link}"))[..16])
}

/// Checks what each answer of a page has: the line has the numbers of the lists, and each change says what it is.
fn agrees(name: &str, answer: &Value) {
    let changes = &answer["changes"];
    let Some(videos) = changes["videos"].as_array() else { return };
    let words =
        [("added", "added"), ("removed", "removed"), ("changed", "changed"), ("same", "unchanged")];
    let states: Vec<_> = videos.iter().map(|video| video["state"].as_str().unwrap()).collect();
    let place = |state: &&str| words.iter().position(|(one, _)| one == state);
    assert!(states.is_sorted_by_key(place), "{name}: {states:?}");
    let line = changes["line"].as_str().unwrap();
    let project = !changes["project"].is_null();
    assert_eq!(project, line.ends_with(" The project changed."), "{name}: {line}");
    if states.iter().any(|state| *state != "same") {
        let said = line.split(". ").next().unwrap().trim_end_matches('.').split(", ");
        let said = said.map(|part| {
            let (count, word) =
                (part.split(' ').next().unwrap(), part.split(' ').next_back().unwrap());
            (count.parse::<usize>().unwrap(), word)
        });
        let counted = words
            .iter()
            .map(|(state, word)| (states.iter().filter(|one| one == &state).count(), *word));
        let counted = counted.filter(|(count, _)| *count > 0);
        assert_eq!(said.collect::<Vec<_>>(), counted.collect::<Vec<_>>(), "{name}: {line}");
    }
    let has = |value: &Value| !value["parts"].as_array().unwrap().is_empty();
    for video in videos {
        let chapters = video["chapters"].as_array().unwrap();
        let id = &video["localId"];
        if video["state"] == "changed" {
            let changed = chapters.iter().any(|chapter| chapter["state"] != "same");
            assert!(has(video) || changed, "{name}: {id} does not say why it changed");
            for chapter in chapters {
                assert_eq!(has(chapter), chapter["state"] == "changed", "{name}: {chapter}");
            }
        } else {
            assert!(!has(video) && !chapters.iter().any(has), "{name}: {id}");
        }
    }
}

/// An install with a person who has code mode on.
async fn install() -> Install {
    let install = Install::with(|settings| {
        settings.builds_per_person_per_hour = MANY;
    })
    .await;
    install.sign_in(CODER).await;
    install.sql("UPDATE person_settings SET code_mode = TRUE WHERE person = 'coder'").await;
    install
}

/// The file `name` of the data of the Storybook.
fn storybook(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("src/pages/tests/storybook").join(name)
}

/// Compares the answers with those of the file `file`, or writes the file.
fn compare(file: &str, answers: Vec<(&str, Value)>) {
    for (name, answer) in &answers {
        agrees(name, answer);
    }
    let answers: BTreeMap<_, _> = answers.into_iter().collect();
    let path = storybook(file);
    if env::var_os("UPDATE_SNAPSHOTS").is_some() {
        fs::write(&path, format!("{:#}\n", json!(answers))).unwrap();
        return;
    }
    let kept = fs::read(&path).unwrap();
    let kept: BTreeMap<&str, Value> = serde_json::from_slice(&kept).unwrap();
    let mut others = Vec::new();
    for (name, answer) in &answers {
        if kept.get(name) != Some(answer) {
            others.push(format!("{name}: the server says {answer:#}"));
        }
    }
    others.extend(
        kept.keys()
            .filter(|name| !answers.contains_key(*name))
            .map(|name| format!("{name}: no case")),
    );
    assert!(
        others.is_empty(),
        "{file}\n{}\nIf the change is on purpose, run UPDATE_SNAPSHOTS=1 cargo test -p aula-cloud-bff changes, look at the diff of the file, commit it, and run pnpm build:engine.",
        others.join("\n")
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn each_story_has_the_changes_that_the_server_gives() {
    let install = install().await;
    let mut answers = Vec::new();
    for case in cases() {
        answers.push((case.name, install.answer(&case).await));
    }
    compare("demo-changes.json", answers);
}

/// A playlist of the project "Explainer videos" of the happy path of the Storybook.
#[derive(Deserialize)]
struct Explainers {
    title: String,
    videos: Vec<Explainer>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Explainer {
    local_id: String,
    title: String,
    /// The heading and the seconds of each chapter.
    chapters: Vec<(String, f64)>,
}

/// The videos of "Explainer videos", from the file that the pages of the Storybook read.
fn explainers() -> Site {
    let file = fs::read(storybook("explainers.json")).unwrap();
    let lists: Vec<Explainers> = serde_json::from_slice(&file).unwrap();
    let lists = lists.into_iter().map(|list| {
        let videos = list.videos.into_iter().map(|one| {
            let chapters = one.chapters.iter().map(|(heading, seconds)| Chapter {
                #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
                tenths: Some((seconds * 10.0).round() as u32),
                ..chapter(heading, &[&format!("{heading}.")])
            });
            // The pages of the Storybook do not count the intro.
            let intro = Chapter { tenths: Some(0), ..video(&one.title, vec![]).intro };
            Video {
                id: one.local_id.clone(),
                link: one.local_id,
                intro,
                ..video(&one.title, chapters.collect())
            }
        });
        playlist(&list.title, "", videos.collect())
    });
    let mut site = site(lists.collect());
    let limit = [
        "The limit applied per depositor, per insured bank, per ownership category. Above that line, money was uninsured.",
        "Uninsured balances give large depositors a reason to leave first and wait for answers later.",
        "The money spreads out, and the limit stays the same.",
    ];
    for (video, chapter, says) in [
        ("bank-funding-and-solvency", "insured-up-to-a-line", &limit[..]),
        (
            "bond-prices",
            "a-better-promise-next-door",
            &["Nobody pays the full price for the old one."],
        ),
        ("central-bank", "one-rate-for-all", &["The central bank sets one rate."]),
    ] {
        site.video(video).chapter(chapter).says =
            says.iter().map(|&text| text.to_owned()).collect();
    }
    site
}

/// The drafts of the happy path and of the stories of the runs, in one project, as their pages tell them.
#[tokio::test(flavor = "multi_thread")]
async fn the_stories_of_explainer_videos_have_the_changes_that_the_server_gives() {
    const PROJECT: &str = "explainer-videos";
    let install = install().await;
    install.starts(PROJECT).await;
    let videos = explainers();
    // `site`, with `sentence` at the end of the first paragraph of a chapter.
    let says = |site: &Site, video: &str, chapter: &str, sentence: &str| {
        with(site, |site| {
            let says = &mut site.video(video).chapter(chapter).says[0];
            *says = format!("{says} {sentence}");
        })
    };
    let page = |path: String| format!("/acme/projects/{PROJECT}/{path}");
    let mut answers = Vec::new();
    let mut both =
        async |[of_draft, of_commit]: [&'static str; 2], draft: &str, commit: &str, base: &str| {
            for (name, path) in [
                (of_draft, format!("drafts/{draft}")),
                (of_commit, format!("commits/{draft}/{commit}")),
            ] {
                answers.push((name, install.changes_at(CODER, &page(path), base).await));
            }
        };

    let draft = "ana-first-videos-1212";
    let first = install.pushes(PROJECT, draft, Some(&videos)).await;
    both(["runs-first-draft", "runs-first-commit"], draft, &first, "").await;
    install.publishes_draft(PROJECT, draft, &first).await;
    let draft = "ben-equity-video-1217";
    let second = install.pushes(PROJECT, draft, Some(&videos)).await;
    let version_2 = install.publishes_draft(PROJECT, draft, &second).await;

    let draft = "ana-insured-line-1219";
    let insured = says(
        &videos,
        "bank-funding-and-solvency",
        "insured-up-to-a-line",
        "Money above that line can be lost.",
    );
    let insured = with(&insured, |site| {
        site.video("bank-funding-and-solvency").chapter("insured-up-to-a-line").says[2] =
            "The money spreads out, and no bank's limit rises.".to_owned();
    });
    install.pushes(PROJECT, draft, None).await;
    install.pushes(PROJECT, draft, None).await;
    let third = install.pushes(PROJECT, draft, Some(&insured)).await;
    let of_draft = install.changes_at(CODER, &page(format!("drafts/{draft}")), &version_2).await;
    let version_3 = install.publishes_draft(PROJECT, draft, &third).await;
    let of_version = install.changes_at(CODER, &page("history/3".to_owned()), &version_2).await;

    let draft = "diego-old-bond-1221";
    let bond =
        says(&insured, "bond-prices", "a-better-promise-next-door", "The old one sells for less.");
    let commit = install.pushes(PROJECT, draft, Some(&bond)).await;
    both(["runs-bond-draft", "runs-bond-commit"], draft, &commit, &version_3).await;

    let draft = "diego-rate-label-1221";
    install.git(&["checkout", "-q", "-B", "work", &version_3]);
    let rate = says(&insured, "central-bank", "one-rate-for-all", "Today it is two percent.");
    for _ in 0..6 {
        install.pushes(PROJECT, draft, None).await;
    }
    let commit = install.pushes(PROJECT, draft, Some(&rate)).await;
    both(["runs-rate-draft", "runs-rate-commit"], draft, &commit, &version_3).await;

    answers.extend([("happy-path-draft", of_draft), ("happy-path-version", of_version)]);
    compare("explainer-changes.json", answers);
}
