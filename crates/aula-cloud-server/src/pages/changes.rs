//! What a commit changes: the diff of the snapshots of two builds, with the titles, the headings and
//! the links.

use aula_cloud_contract::{
    Base, BeforeAfter, Changes, ChapterChange, HeadChange, ParagraphChange, VideoChange,
};
use aula_contract::{ChangeState, SnapshotChapter};
use aula_git_server::{CommitId, Version};
use aula_site::snapshot::{SnapshotDiff, VideoDiff, diff_snapshots};

use super::view::{Project, reading, video_at};
use crate::answer::Failure;
use crate::projects::ProjectId;
use crate::records::{BuildId, current};
use crate::server::Server;
use crate::stored::Said;

/// What a draft changes: the published version, and the base of the draft. They are often the same version, and the
/// server then reads it one time.
pub struct Before {
    published: Option<Said>,
    /// What the base says, when it is not the published version.
    older: Option<Option<Said>>,
}

impl Before {
    pub fn published(&self) -> Option<&Said> {
        self.published.as_ref()
    }

    pub fn base(&self) -> Option<&Said> {
        self.older.as_ref().unwrap_or(&self.published).as_ref()
    }
}

impl Server {
    /// What the videos of `head` change from `base`. `None` when the build of one of the two did not pass. The
    /// links are of `commit`. On a page of a version, `commit` is the version, and `head` is of the commit of the
    /// draft that it published. `href` gives the page of the diff of a video.
    pub async fn changes(
        &self,
        project: &Project,
        base: &Base,
        head: Option<&Said>,
        commit: &str,
        href: impl Fn(&str) -> Option<String>,
    ) -> Result<Option<Changes>, Failure> {
        if head.is_none() {
            return Ok(None);
        }
        let before = match commit_of(base) {
            Some(base) => self.said(&project.id, base).await?,
            None => None,
        };
        Ok(self.changes_from(project, (base, before.as_ref()), head, commit, href))
    }

    /// `changes`, for a page that read already what the base says.
    pub fn changes_from(
        &self,
        project: &Project,
        (base, before): (&Base, Option<&Said>),
        head: Option<&Said>,
        commit: &str,
        href: impl Fn(&str) -> Option<String>,
    ) -> Option<Changes> {
        let head = head?;
        let base = commit_of(base);
        if base.is_some() && before.is_none() {
            return None;
        }
        let SnapshotDiff { aula, videos } =
            diff_snapshots(before.map(|before| &before.snapshot), &head.snapshot);
        let videos = videos.into_iter().map(|video| {
            let commit = if video.state == ChangeState::Removed { base } else { Some(commit) };
            let link = self.video_link(&project.address, commit, &video.id);
            let href = href(&video.id);
            video_change(video, before, head, link, href)
        });
        let videos: Vec<_> = videos.collect();
        let changed = videos.iter().flat_map(|video| &video.chapters);
        let changed = changed.filter(|chapter| chapter.state != ChangeState::Same).count();
        let many = aula.is_some() || changed > 10;
        Some(Changes { many, line: changes_line(many, &videos), videos })
    }

    /// What the published version of a project and the base `base` of a draft say. `published` is that of the
    /// published version.
    pub async fn before(
        &self,
        project: &Project,
        base: &Base,
        published: Option<Said>,
    ) -> Result<Before, Failure> {
        let main = project.refs.main().map(CommitId::as_str);
        let older = match commit_of(base) {
            Some(base) if Some(base) == main => None,
            Some(base) => Some(self.said(&project.id, base).await?),
            None => Some(None),
        };
        Ok(Before { published, older })
    }

    /// What the videos of the current build of a commit say.
    pub async fn said(&self, project: &ProjectId, commit: &str) -> Result<Option<Said>, Failure> {
        let builds = self.builds_of(project, commit).await?;
        Ok(self.said_of(current(&builds))?)
    }

    /// What the videos of the site `site` say.
    pub async fn said_in(&self, site: &str) -> Result<Option<Said>, Failure> {
        // A publish shares the site of its draft. The two results are the same.
        let build = sqlx::query_scalar!(
            r#"SELECT id AS "id: BuildId" FROM builds WHERE site = ? AND state = 'passed' LIMIT 1"#,
            site
        )
        .fetch_optional(&self.database)
        .await?;
        let result = build.map(|build| self.files.result(&build)).transpose()?.flatten();
        Ok(result.and_then(|result| result.end.said()))
    }
}

/// What the changes of `commit` are from: the base of its version, or the newest version in the history
/// of a draft.
pub fn base_of(
    project: &Project,
    versions: &[Version],
    commit: &CommitId,
) -> std::io::Result<Base> {
    let version = version_at(versions, commit);
    let base = match version {
        Some(version) => versions.iter().find(|one| Some(&one.commit) == version.base.as_ref()),
        None => reading(|| project.base(commit, versions))?,
    };
    Ok(match base {
        Some(base) => Base::Version { number: base.number, commit: base.commit.to_string() },
        None if version.is_some() || versions.is_empty() => Base::First,
        None => Base::None,
    })
}

/// The version that `commit` is: its commit of `main`, or the commit of the draft that it published.
pub fn version_at<'a>(versions: &'a [Version], commit: &CommitId) -> Option<&'a Version> {
    versions.iter().find(|version| version.commit == *commit || version.source == *commit)
}

/// The commit of a base.
pub fn commit_of(base: &Base) -> Option<&str> {
    match base {
        Base::Version { commit, .. } => Some(commit),
        Base::First | Base::None => None,
    }
}

fn video_change(
    video: VideoDiff,
    base: Option<&Said>,
    head: &Said,
    link: String,
    href: Option<String>,
) -> VideoChange {
    let before = base.and_then(|base| base.video(&video.id));
    let after = head.video(&video.id);
    let chapters = video.chapters.into_iter().map(|chapter| {
        let find =
            |chapters: &[SnapshotChapter]| chapters.iter().position(|one| one.id == chapter.id);
        let old_at = before.and_then(|of| Some((of, find(&of.video.chapters)?)));
        let new_at = after.and_then(|of| Some((of, find(&of.video.chapters)?)));
        let old = old_at.map(|(of, at)| &of.video.chapters[at]);
        let new = new_at.map(|(of, at)| &of.video.chapters[at]);
        // The times of the paragraphs that come next in the base and in the new video.
        let mut in_old = old_at.into_iter().flat_map(|(of, at)| &of.starts().sentences[at]);
        let mut in_new = new_at.into_iter().flat_map(|(of, at)| &of.starts().sentences[at]);
        let mut number = 0;
        let paragraphs = chapter.paragraphs.into_iter().map(|paragraph| {
            let was = (paragraph.state != ChangeState::New).then(|| in_old.next()).flatten();
            // The video of the link does not have a removed paragraph: its time is of the base.
            let removed = paragraph.state == ChangeState::Removed;
            // `starts::check` refuses a build with no time for a sentence.
            let start = if removed { was } else { in_new.next() };
            ParagraphChange {
                state: paragraph.state,
                seconds: *start.expect("each sentence of a build has its time"),
                text: paragraph.text,
                link: (!removed).then(|| {
                    number += 1;
                    video_at(&link, &chapter.id, Some(number))
                }),
            }
        });
        ChapterChange {
            heading: new.or(old).map_or(&chapter.id, |chapter| &chapter.heading).clone(),
            state: chapter.state,
            narration: chapter.narration,
            picture: chapter.picture,
            paragraphs: paragraphs.collect(),
            fingerprint: BeforeAfter {
                before: old.map(|chapter| chapter.fingerprint.clone()),
                after: new.map(|chapter| chapter.fingerprint.clone()),
            },
            link: matches!(chapter.state, ChangeState::New | ChangeState::Changed)
                .then(|| video_at(&link, &chapter.id, None)),
            id: chapter.id,
        }
    });
    let shown = after.or(before).expect("a video of the diff is in one of its two builds");
    VideoChange {
        chapters: chapters.collect(),
        title: shown.video.title.clone(),
        state: video.state,
        whole: video.whole,
        seconds: shown.starts().end,
        head: HeadChange {
            changed: video.head,
            sides: BeforeAfter {
                before: before.map(|of| of.video.head.clone()),
                after: after.map(|of| of.video.head.clone()),
            },
        },
        link: Some(link),
        href,
        id: video.id,
    }
}

/// What a version changes, in one line: "3 videos: 1 new, 1 changed, 1 unchanged."
fn changes_line(many: bool, videos: &[VideoChange]) -> String {
    const NONE: &str = "This version changes no video.";
    let same = videos.iter().filter(|video| video.state == ChangeState::Same).count();
    if same == videos.len() && !many || videos.is_empty() {
        return NONE.to_owned();
    }
    let count = plural(videos.len(), "video", "videos");
    if many {
        let chapters: Vec<_> = videos.iter().flat_map(|video| &video.chapters).collect();
        let picture = chapters.iter().filter(|chapter| chapter.picture).count();
        let narration = chapters.iter().filter(|chapter| chapter.narration).count();
        let total = plural(chapters.len(), "chapter", "chapters");
        let head = if same == 0 {
            format!("Every video changed: {count}, {total}.")
        } else {
            format!("{count}: {total} changed.")
        };
        let picture = plural(picture, "chapter", "chapters");
        return format!("{head} The picture changed in {picture}, the narration in {narration}.");
    }
    let states = [
        (ChangeState::New, "new"),
        (ChangeState::Changed, "changed"),
        (ChangeState::Removed, "removed"),
        (ChangeState::Same, "unchanged"),
    ];
    let parts = states.into_iter().filter_map(|(state, word)| {
        let count = videos.iter().filter(|video| video.state == state).count();
        (count > 0).then(|| format!("{count} {word}"))
    });
    format!("{count}: {}.", parts.collect::<Vec<_>>().join(", "))
}

pub fn plural(count: usize, one: &str, many: &str) -> String {
    format!("{count} {}", if count == 1 { one } else { many })
}
