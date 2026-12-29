//! The merge of a new version into an open draft, when the two affect different videos.

use std::collections::BTreeSet;

use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::Failure;
use aula_cloud_store::projects::ProjectId;
use aula_cloud_store::records::{self, current};
use aula_cloud_store::stored::{SITES, SiteFile};
use aula_contract::VideoEntry;
use aula_diagnostic::causes;

use crate::GitBuild;
use crate::drafts::By;

/// The two sides of a merge, from the last version that the draft has.
struct Sides<'a> {
    /// The site of that version.
    base: &'a SiteFile,
    /// The draft: its site, and each path that it changes, adds or deletes.
    draft: (&'a SiteFile, &'a BTreeSet<String>),
    /// The same of the newest version.
    main: (&'a SiteFile, &'a BTreeSet<String>),
}

impl Sides<'_> {
    /// Whether no video is affected by both sides. A change affects a video when the video reaches a changed file, or when
    /// its entry in `aula.json` changed. A video reaches a file when one of the three sites says it: a side can delete the
    /// file, or start to use it.
    fn affect_different_videos(&self) -> bool {
        let sites = [self.base, self.draft.0, self.main.0];
        let mut videos = sites.iter().flat_map(|site| &site.videos);
        // The project can have an older aula, which does not say it.
        if videos.clone().any(|video| video.source.is_none()) {
            return false;
        }
        let affects = |id: &str, (site, paths): (&SiteFile, &BTreeSet<String>)| {
            let mut sources = sites
                .iter()
                .filter_map(|site| site.video(id))
                .filter_map(|one| one.source.as_ref());
            entry(self.base, id) != entry(site, id)
                || sources.any(|source| source.files.iter().any(|file| paths.contains(file)))
        };
        !videos.any(|video| affects(&video.id, self.draft) && affects(&video.id, self.main))
    }
}

/// The entry of the video `id` in the `aula.json` of `site`.
fn entry<'a>(site: &'a SiteFile, id: &str) -> Option<&'a VideoEntry> {
    site.video(id)?.source.as_ref().map(|source| &source.entry)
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

    /// Merges the newest version into the draft `branch`, when the draft does not have it and the two affect different
    /// videos. The merge is a new head of the draft, as that of a push. The build of a draft that passes calls it again. The
    /// log has its error: the publish or the build before it is done.
    pub(crate) async fn add_version(&self, project: &ProjectId, branch: &str) {
        if let Err(failure) = self.try_add_version(project, branch).await {
            let why = causes(&*failure);
            let of = project.key();
            eprintln!("aula-cloud error: the newest version in the draft {branch} of {of}: {why}");
        }
    }

    async fn try_add_version(&self, project: &ProjectId, branch: &str) -> Result<(), Failure> {
        if self.store.unarchived_now(project).await?.is_none() {
            return Ok(());
        }
        let draft = records::draft(&self.store.database, project, branch).await?;
        let Some(draft) = draft.filter(records::DraftRow::is_open) else { return Ok(()) };
        let head = &draft.newest.commit;
        let versions = self.git.versions(project).await?;
        let base = self.git.read(project, |git| git.base(head, &versions))?;
        let (Some(base), Some(newest)) = (base, versions.first()) else { return Ok(()) };
        if base.number == newest.number {
            return Ok(());
        }
        let Some(of_draft) = self.site_of(project, head).await? else { return Ok(()) };
        let Some(of_main) = self.site_of(project, &newest.commit).await? else { return Ok(()) };
        let Some(of_base) = self.site_of(project, &base.commit).await? else { return Ok(()) };
        let changed = |to| self.git.read(project, |git| git.changed_paths(&base.commit, to));
        let (by_draft, by_main) = (changed(head)?, changed(&newest.commit)?);
        let sides =
            Sides { base: &of_base, draft: (&of_draft, &by_draft), main: (&of_main, &by_main) };
        if sides.affect_different_videos()
            && self.git.add_version(project, branch, head, base, newest).await?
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
    use serde_json::{Value, json};

    use super::*;

    /// The video `id` with the file `<id>/chapter.ts` as its chapter, which reaches `files` too.
    fn video(id: &str, files: &[&str]) -> Value {
        let chapter = format!("{id}/chapter.ts");
        let files = [files, &[&*chapter, "package.json", "package-lock.json"]].concat();
        json!({
            "id": id, "linkId": id, "title": id, "seconds": 1, "narrator": "nova", "voices": [], "picture": "p",
            "chapters": [], "text": "t", "play": "p",
            "source": {
                "entry": {
                    "linkId": id, "title": id, "language": "en", "warningsAreErrors": false, "themes": ["theme.ts"],
                    "thumbnail": "thumbnail.ts", "chapters": [chapter],
                },
                "files": files,
            },
        })
    }

    fn site(videos: &[Value]) -> SiteFile {
        let site = json!({ "project": "1", "aula": "1.9.0", "playlists": [], "videos": videos });
        serde_json::from_value(site).unwrap()
    }

    /// Each row of the table of the rule: `docs/adr/31-cloud-git-owns-the-work.md`.
    #[test]
    fn a_draft_and_main_affect_different_videos_or_the_same_one() {
        let kit = &["kit.ts"];
        let both = || [video("a", kit), video("b", kit)];
        let base = site(&both());
        let titled = |id: &str| {
            let mut video = video(id, kit);
            video["source"]["entry"]["title"] = json!("Another title");
            video
        };
        let with_lamp = [video("a", &["kit.ts", "lamp.ts"]), video("b", kit)];
        let mut unknown = both();
        unknown[1].as_object_mut().unwrap().remove("source");
        // The videos and the paths of the draft, then those of `main`.
        type Side<'a> = (&'a [Value], &'a [&'a str]);
        let of_a: Side<'_> = (&both(), &["a/chapter.ts"]);
        let of_b: Side<'_> = (&both(), &["b/chapter.ts"]);
        let rows: &[(&str, Side<'_>, Side<'_>, bool)] = &[
            ("another video", of_a, of_b, true),
            ("a file of the kit that the video reaches", of_a, (&both(), &["kit.ts"]), false),
            ("the same video", of_a, of_a, false),
            (
                "a file that the draft starts to use",
                (&with_lamp, &["a/chapter.ts"]),
                (&both(), &["lamp.ts"]),
                false,
            ),
            (
                "a new video",
                (
                    &[video("a", kit), video("b", kit), video("c", kit)],
                    &["aula.json", "c/chapter.ts"],
                ),
                of_b,
                true,
            ),
            ("a file that no video reaches", of_a, (&both(), &["notes/a.md"]), true),
            ("package.json", of_a, (&both(), &["package.json"]), false),
            ("the lock file", of_a, (&both(), &["package-lock.json"]), false),
            (
                "the entries of two videos",
                (&[titled("a"), video("b", kit)], &["aula.json"]),
                (&[video("a", kit), titled("b")], &["aula.json"]),
                true,
            ),
            (
                "the entry of the video",
                of_a,
                (&[titled("a"), video("b", kit)], &["aula.json"]),
                false,
            ),
            ("a video that main removes", of_a, (&[video("b", kit)], &["aula.json"]), false),
            ("a video with no list", of_a, (&unknown, &["b/chapter.ts"]), false),
        ];
        let paths = |paths: &[&str]| paths.iter().map(|&path| path.to_owned()).collect();
        for (what, draft, main, merges) in rows {
            let (of_draft, of_main) = (site(draft.0), site(main.0));
            let (by_draft, by_main) = (paths(draft.1), paths(main.1));
            let sides =
                Sides { base: &base, draft: (&of_draft, &by_draft), main: (&of_main, &by_main) };
            assert_eq!(sides.affect_different_videos(), *merges, "{what}");
        }
        // The last version that the draft has is the only one that says it.
        let (old, now) = (site(&with_lamp), site(&both()));
        let (by_draft, by_main) = (paths(&["lamp.ts"]), paths(&["a/chapter.ts"]));
        let sides = Sides { base: &old, draft: (&now, &by_draft), main: (&now, &by_main) };
        assert!(!sides.affect_different_videos());
    }
}
