//! The merge of a new version into the open drafts: `docs/adr/81-a-merge-keeps-each-video-as-it-was.md`.

use std::collections::BTreeSet;

use aula_cloud_git::{Merged, MergedSide};
use aula_cloud_rules::git::CommitId;
use aula_cloud_rules::sites::SiteFile;
use aula_cloud_store::Failure;
use aula_cloud_store::projects::ProjectId;
use aula_cloud_store::records::{self, current};
use aula_cloud_store::stored::SITES;
use aula_contract::NarrationLanguage;
use aula_contract::aula_json::{self, AulaJson, DeclaredVideo};
use aula_diagnostic::causes;

use crate::GitBuild;
use crate::drafts::By;

/// One side of a merge: the draft or the new version.
struct Side<'a> {
    json: AulaJson,
    /// The site of its build.
    site: &'a SiteFile,
    /// The path of each file that is not the same in this side and in the merge.
    different: &'a BTreeSet<String>,
}

impl<'a> Side<'a> {
    /// `None`: its `aula.json` has an error, or its build does not say the files of a video, because the project had an
    /// older aula.
    fn new(site: &'a SiteFile, side: &'a MergedSide) -> Option<Self> {
        let json = read(side.aula_json.as_deref())?;
        let side = Self { json, site, different: &side.different };
        let has_files =
            side.json.videos().all(|(_, video, _)| side.files(&video.local_id).is_some());
        has_files.then_some(side)
    }

    fn files(&self, local_id: &str) -> Option<&Vec<String>> {
        self.site.video(local_id)?.files.as_ref()
    }

    /// Whether this side has the video with the `linkId` `link`, and `merge` has the same one.
    fn is_kept(&self, link: &str, merge: &AulaJson) -> bool {
        let same = |file| !self.different.contains(file);
        entry(&self.json, link).is_some_and(|one| {
            let files = self.files(&one.video.local_id);
            entry(merge, link) == Some(one) && files.is_some_and(|files| files.iter().all(same))
        })
    }
}

/// Whether each video of the draft and of the new version is in the merge, the same as in the draft or the same as in the
/// new version. `draft` and `version` are the sites of their builds.
fn keeps_each_video(draft: &SiteFile, version: &SiteFile, merged: &Merged) -> bool {
    let sides = [Side::new(draft, &merged.draft), Side::new(version, &merged.version)];
    let [Some(draft), Some(version)] = sides else { return false };
    let Some(merge) = read(merged.aula_json.as_deref()) else { return false };
    let mut videos = draft.json.videos().chain(version.json.videos());
    videos.all(|(_, video, _)| {
        // The check of a build refuses a video with no `linkId`.
        let link = video.link_id.as_deref();
        link.is_some_and(|link| draft.is_kept(link, &merge) || version.is_kept(link, &merge))
    })
}

fn read(aula_json: Option<&str>) -> Option<AulaJson> {
    aula_json::read("aula.json", aula_json).ok()
}

/// The entry of a video in `aula.json`, with the values that it takes from its playlist and the project, as written.
#[derive(PartialEq)]
struct Entry<'a> {
    video: &'a DeclaredVideo,
    playlist_theme: Option<&'a str>,
    project_theme: &'a str,
    language: NarrationLanguage,
    warnings_are_errors: bool,
}

fn entry<'a>(json: &'a AulaJson, link: &str) -> Option<Entry<'a>> {
    let mut videos = json.videos();
    let (playlist, video, _) =
        videos.find(|(_, video, _)| video.link_id.as_deref() == Some(link))?;
    Some(Entry {
        video,
        playlist_theme: playlist.theme.as_deref(),
        project_theme: &json.theme,
        language: json.language,
        warnings_are_errors: json.warnings_are_errors,
    })
}

impl GitBuild {
    /// Calls [`GitBuild::add_version`] for each open draft of a project, after a publish.
    pub(crate) async fn add_version_to_drafts(&self, project: &ProjectId) {
        let open = sqlx::query_scalar!(
            "SELECT branch FROM drafts WHERE project = $1 AND closed_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM versions WHERE versions.project = $1 AND draft = branch)
             ORDER BY branch",
            project.key(),
        );
        match open.fetch_all(&self.store.database).await {
            Ok(branches) => {
                for branch in branches {
                    self.add_version(project, &branch).await;
                }
            }
            Err(error) => {
                eprintln!("aula-cloud error: the open drafts of {}: {error}", project.key());
            }
        }
    }

    /// Calls [`GitBuild::add_version`] for each open draft whose newest commit is `commit`, after its build passed.
    pub(crate) async fn add_version_at(&self, project: &ProjectId, commit: &CommitId) {
        match self.store.drafts_at(project, commit).await {
            Ok(drafts) => {
                for draft in drafts.iter().filter(|draft| draft.is_open()) {
                    self.add_version(project, &draft.branch).await;
                }
            }
            Err(error) => {
                eprintln!("aula-cloud error: the drafts at {commit} of {}: {error}", project.key());
            }
        }
    }

    /// Merges the newest version into the draft `branch`, when the draft does not have it and the merge keeps each
    /// video. The merge is a new head of the draft, as that of a push. Its build calls it again when it passes. The
    /// log has its error: the publish or the build before it is done.
    pub(crate) async fn add_version(&self, project: &ProjectId, branch: &str) {
        if let Err(failure) = self.try_add_version(project, branch).await {
            let why = causes(&*failure);
            let of = project.key();
            eprintln!("aula-cloud error: the newest version in the draft {branch} of {of}: {why}");
        }
    }

    async fn try_add_version(&self, project: &ProjectId, branch: &str) -> Result<(), Failure> {
        let draft = records::draft(&self.store.database, project, branch).await?;
        let Some(draft) = draft.filter(records::DraftRow::is_open) else { return Ok(()) };
        let head = &draft.newest.commit;
        let newest = self.git.read(project, |git| git.version_to_add(head))?;
        let Some(newest) = newest else { return Ok(()) };
        let Some(of_draft) = self.site_of(project, head).await? else { return Ok(()) };
        let Some(of_version) = self.site_of(project, &newest.commit).await? else { return Ok(()) };
        let merged = self.git.merged(project, head, &newest).await?;
        let kept = merged.filter(|merged| keeps_each_video(&of_draft, &of_version, merged));
        if let Some(Merged { tree, .. }) = kept
            && self.git.add_version(project, branch, head, &newest, &tree).await?
        {
            self.follow(project, branch, By::Git).await?;
        }
        Ok(())
    }

    /// The site of the build of a commit. `None`: no build of it passed.
    async fn site_of(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Option<SiteFile>, Failure> {
        let builds = self.store.builds_of(project, commit.as_str()).await?;
        let Some(site) = current(&builds).and_then(|build| build.site.as_deref()) else {
            return Ok(None);
        };
        Ok(Some(self.store.bucket.kept(SITES, site).await?))
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use serde_json::{Value, json};

    use super::*;

    /// The text of each file of a project, by path.
    type Files = BTreeMap<String, String>;

    fn video(id: &str) -> Value {
        json!({
            "localId": id, "linkId": format!("link-of-{id}"), "title": id, "music": false, "thumbnail": "thumbnail.ts",
            "chapters": [format!("{id}/one.ts"), format!("{id}/two.ts")],
        })
    }

    /// A project with the videos `a` and `b` in its first playlist, and `d` in the second one.
    fn project() -> Files {
        let of = |chapter| ["a", "b", "c", "d"].map(|id| format!("{id}/{chapter}.ts"));
        let chapters = ["one", "two", "three"].into_iter().flat_map(of);
        let mut files: Files = chapters.map(|path| (path, "old".to_owned())).collect();
        let json = json!({
            "language": "en", "theme": "theme.ts", "title": "Finance",
            "playlists": [
                { "id": "first", "title": "First", "videos": [video("a"), video("b")] },
                { "id": "second", "title": "Second", "videos": [video("d")] },
            ],
        });
        files.insert("aula.json".to_owned(), json.to_string());
        files
    }

    /// The site of the build of `files`. Each video reaches its chapters, the kit and the two files of the packages. A
    /// chapter with the text `lamp` reaches `lamp.ts` too.
    fn site(files: &Files) -> SiteFile {
        let json = read(files.get("aula.json").map(String::as_str)).unwrap();
        let videos = json.videos().map(|(_, video, _)| {
            let mut reached = vec!["kit.ts", "package.json", "package-lock.json"];
            for chapter in &video.chapters {
                reached.push(chapter);
                reached.extend((files[chapter] == "lamp").then_some("lamp.ts"));
            }
            json!({
                "id": video.local_id, "linkId": video.link_id, "title": "t", "seconds": 1, "narrator": "nova", "voices": [],
                "picture": "p", "chapters": [], "text": "t", "play": "p", "files": reached,
            })
        });
        let videos: Vec<_> = videos.collect();
        let site = json!({ "project": "1", "aula": "1.9.0", "playlists": [], "videos": videos });
        serde_json::from_value(site).unwrap()
    }

    /// What git says of the merge `merge` of the two.
    fn merged(draft: &Files, version: &Files, merge: &Files) -> Merged {
        let side = |files: &Files| {
            let paths = files.keys().chain(merge.keys());
            let different = paths.filter(|&path| files.get(path) != merge.get(path));
            MergedSide {
                aula_json: files.get("aula.json").cloned(),
                different: different.cloned().collect(),
            }
        };
        Merged {
            tree: "tree".to_owned(),
            aula_json: merge.get("aula.json").cloned(),
            draft: side(draft),
            version: side(version),
        }
    }

    /// One change of a side.
    enum Change {
        /// The file has this text.
        File(&'static str, &'static str),
        /// `aula.json` changes.
        Json(fn(&mut Value)),
    }

    impl Change {
        fn make(&self, files: &mut Files) {
            match self {
                Self::File(path, text) => {
                    files.insert((*path).to_owned(), (*text).to_owned());
                }
                Self::Json(change) => {
                    let mut json = serde_json::from_str(&files["aula.json"]).unwrap();
                    change(&mut json);
                    files.insert("aula.json".to_owned(), json.to_string());
                }
            }
        }
    }

    fn videos(json: &mut Value, playlist: usize) -> &mut Vec<Value> {
        json["playlists"][playlist]["videos"].as_array_mut().unwrap()
    }

    /// The table of `docs/adr/81-a-merge-keeps-each-video-as-it-was.md`. `crates/aula-cloud-git/tests/git.rs` has its
    /// two rows with no merge: the draft has the version, and git has a conflict.
    #[test]
    fn a_merge_keeps_each_video_or_not() {
        use Change::{File, Json};
        const A: Change = File("a/one.ts", "new");
        const B: Change = File("b/one.ts", "new");
        const ADDS_C: Change = Json(|json| videos(json, 0).push(video("c")));
        const MOVES_A: Change = Json(|json| {
            let a = videos(json, 0).remove(0);
            videos(json, 1).push(a);
        });
        const THEME_OF_SECOND: Change =
            Json(|json| json["playlists"][1]["theme"] = json!("other.ts"));
        let rows = [
            ("a chapter of another video", A, B, true),
            ("a file of the kit", A, File("kit.ts", "new"), false),
            ("another chapter of the video", A, File("a/two.ts", "new"), false),
            ("the same change of the video", A, A, true),
            (
                "a file that the draft starts to use",
                File("a/one.ts", "lamp"),
                File("lamp.ts", "new"),
                false,
            ),
            ("a new video in the draft", ADDS_C, B, true),
            (
                "the theme of a project with a new video",
                ADDS_C,
                Json(|json| json["theme"] = json!("other.ts")),
                false,
            ),
            (
                "the language of a project with a new video",
                ADDS_C,
                Json(|json| json["language"] = json!("es")),
                false,
            ),
            (
                "the theme of the playlist of a new video",
                ADDS_C,
                Json(|json| json["playlists"][0]["theme"] = json!("other.ts")),
                false,
            ),
            ("the theme of the new playlist of a video", MOVES_A, THEME_OF_SECOND, false),
            ("a video that moved", MOVES_A, B, true),
            ("a file that no video reaches", A, File("notes/a.md", "new"), true),
            ("package.json", A, File("package.json", "new"), false),
            ("the lock file", A, File("package-lock.json", "new"), false),
            (
                "a new chapter in each of two videos",
                Json(|json| {
                    videos(json, 0)[0]["chapters"] = json!(["a/one.ts", "a/two.ts", "a/three.ts"])
                }),
                Json(|json| {
                    videos(json, 0)[1]["chapters"] = json!(["b/three.ts", "b/one.ts", "b/two.ts"])
                }),
                true,
            ),
            ("the other draft that the draft started from", B, A, true),
            ("a removed video", A, Json(|json| drop(videos(json, 0).remove(1))), false),
            ("the removed video", A, Json(|json| drop(videos(json, 0).remove(0))), false),
            ("a new localId", A, Json(|json| videos(json, 0)[1]["localId"] = json!("e")), true),
            ("a new linkId", A, Json(|json| videos(json, 0)[1]["linkId"] = json!("e")), false),
            (
                "the same new video in two playlists",
                ADDS_C,
                Json(|json| videos(json, 1).push(video("c"))),
                false,
            ),
        ];
        for (what, by_draft, by_main, keeps) in rows {
            let [mut draft, mut version, mut merge] = [project(), project(), project()];
            by_draft.make(&mut draft);
            by_main.make(&mut version);
            by_draft.make(&mut merge);
            by_main.make(&mut merge);
            let merged = merged(&draft, &version, &merge);
            assert_eq!(keeps_each_video(&site(&draft), &site(&version), &merged), keeps, "{what}");
        }

        // A video with no list of files.
        let files = project();
        let mut unknown = site(&files);
        unknown.videos[1].files = None;
        let merged = merged(&files, &files, &files);
        assert!(keeps_each_video(&site(&files), &site(&files), &merged));
        assert!(!keeps_each_video(&unknown, &site(&files), &merged));
        assert!(!keeps_each_video(&site(&files), &unknown, &merged));
    }
}
