//! What a commit changes: the diff of the videos of two builds, with the titles, the headings and the links.
//!
//! A video changed when its text file is another one. The page reads what a video says only then.

use aula_cloud_contract::{
    Base, BeforeAfter, Changes, ChapterChange, HeadChange, ParagraphChange, ParagraphText,
    VideoChange,
};
use aula_cloud_s2s_contract::{BaseOf, CommitId};
use aula_cloud_store::projects::Project;
use aula_cloud_store::records::VersionRow;
use aula_cloud_store::stored::{SiteFile, changes_line};
use aula_contract::{ChangeSpan, ChangeState, SiteVideo, SnapshotChapter};
use aula_diagnostic::plural;
use aula_site::snapshot::{VideoDiff, video_diff, whole_video};

use super::view::{View, video_at};
use crate::answer::Failure;
use crate::server::Server;
use crate::sites::Said;

const NO_HASH: BeforeAfter = BeforeAfter { before: None, after: None };

/// What a draft changes: the published version, and the base of the draft. They are often the same version, and the
/// server then reads it one time.
pub struct Before {
    published: Option<SiteFile>,
    /// The base, when it is not the published version.
    older: Option<Option<SiteFile>>,
}

impl Before {
    pub fn published(&self) -> Option<&SiteFile> {
        self.published.as_ref()
    }

    pub fn base(&self) -> Option<&SiteFile> {
        self.older.as_ref().unwrap_or(&self.published).as_ref()
    }
}

impl Server {
    /// What the videos of `head` change from `base`. `None` when the build of one of the two did not pass. `link`
    /// gives the page of a video of `head`, and `href` that of its diff. On the page of a version, `head` is of the
    /// commit of the draft that it published.
    pub async fn changes(
        &self,
        project: &Project,
        base: &Base,
        head: Option<&SiteFile>,
        link: impl Fn(&str) -> Option<String>,
        href: impl Fn(&str) -> Option<String>,
    ) -> Result<Option<Changes>, Failure> {
        if head.is_none() {
            return Ok(None);
        }
        let before = match base.commit() {
            Some(base) => self.site_of(&project.id, base).await?,
            None => None,
        };
        self.changes_from(project, (base, before.as_ref()), head, link, href).await
    }

    /// `changes`, for a page that read already the site of the base.
    pub async fn changes_from<'a>(
        &self,
        project: &Project,
        (base, before): (&Base, Option<&'a SiteFile>),
        head: Option<&'a SiteFile>,
        link: impl Fn(&str) -> Option<String>,
        href: impl Fn(&str) -> Option<String>,
    ) -> Result<Option<Changes>, Failure> {
        let Some(head) = head else { return Ok(None) };
        if base.commit().is_some() && before.is_none() {
            return Ok(None);
        }
        let changes = head.changes_from(before);
        let read = |site: Option<&'a SiteFile>| {
            let videos = site.into_iter().flat_map(|site| &site.videos);
            let same = |id: &str| {
                changes.iter().any(|(one, state)| one.id == id && *state == ChangeState::Same)
            };
            videos.filter(|video| !same(&video.id)).collect::<Vec<_>>()
        };
        let before = self.said_of(&read(before)).await?;
        let after = self.said_of(&read(Some(head))).await?;
        let mut videos = Vec::new();
        for (video, state) in &changes {
            // Only the base has a removed video.
            let link = match base {
                Base::Version { number, .. } if *state == ChangeState::Removed => {
                    Some(self.version_link(project, *number, &video.id))
                }
                _ => link(&video.id),
            };
            let href = href(&video.id);
            videos.push(match (before.get(&video.id), after.get(&video.id)) {
                (None, None) => same_video(video, link, href),
                (before, after) => video_change(before, after, link, href),
            });
        }
        let changed = videos.iter().flat_map(|video| &video.chapters);
        let changed = changed.filter(|chapter| chapter.state != ChangeState::Same).count();
        let many = changed > 10;
        Ok(Some(Changes { many, line: line_of(many, &videos), videos }))
    }

    /// The site of the published version of a project and that of the base `base` of a draft. `published` is that of the
    /// published version.
    pub async fn before(
        &self,
        project: &Project,
        base: &Base,
        published: Option<SiteFile>,
    ) -> Result<Before, Failure> {
        let main = self.latest(&project.id).await?;
        let main = main.as_ref().map(|main| main.commit.as_str());
        let older = match base.commit() {
            Some(base) if Some(base) == main => None,
            Some(base) => Some(self.site_of(&project.id, base).await?),
            None => Some(None),
        };
        Ok(Before { published, older })
    }
}

impl View {
    /// `changes`, for a page of the regular mode: only code mode has the hashes.
    pub fn shown_changes(&self, mut changes: Changes) -> Changes {
        if self.member.person.code_mode {
            return changes;
        }
        for video in &mut changes.videos {
            video.head.sides = NO_HASH;
            for chapter in &mut video.chapters {
                chapter.fingerprint = NO_HASH;
            }
        }
        changes
    }
}

/// What the changes of `commit` are from: the version before its version, or the newest version in the history of a draft.
/// `versions` are those of the project.
pub async fn base_of(
    server: &Server,
    project: &Project,
    versions: &[VersionRow],
    commit: &CommitId,
) -> Result<Base, Failure> {
    if let Some(version) = version_at(versions, commit) {
        return Ok(base_of_version(versions, version));
    }
    let repository = project.id.repository().clone();
    let base = server.git.call(BaseOf { repository, commit: commit.clone() }).await?;
    let base = base.and_then(|base| versions.iter().find(|version| version.commit == base));
    Ok(match base {
        Some(base) => as_base(base),
        None if versions.is_empty() => Base::First,
        None => Base::None,
    })
}

/// What the changes of `version` are from: the version before it. `versions` are those of the project.
pub fn base_of_version(versions: &[VersionRow], version: &VersionRow) -> Base {
    let before = versions.iter().find(|one| one.number == version.number - 1);
    before.map_or(Base::First, as_base)
}

fn as_base(version: &VersionRow) -> Base {
    Base::Version { number: version.number, commit: version.commit.to_string() }
}

/// The version that `commit` is: its commit of `main`, or the commit of the draft that it published.
pub fn version_at<'a>(versions: &'a [VersionRow], commit: &CommitId) -> Option<&'a VersionRow> {
    versions.iter().find(|version| version.commit == *commit || version.source == *commit)
}

/// A video that is the same in the base.
fn same_video(video: &SiteVideo, link: Option<String>, href: Option<String>) -> VideoChange {
    let chapters = video.chapters.iter().map(|chapter| ChapterChange {
        id: chapter.id.clone(),
        heading: chapter.heading.clone(),
        state: ChangeState::Same,
        narration: false,
        picture: false,
        paragraphs: Vec::new(),
        fingerprint: NO_HASH,
        link: None,
    });
    VideoChange {
        id: video.id.clone(),
        title: video.title.clone(),
        state: ChangeState::Same,
        whole: false,
        seconds: video.seconds,
        head: HeadChange { changed: false, sides: NO_HASH },
        link,
        href,
        chapters: chapters.collect(),
    }
}

/// A video that is new, changed or removed. `before` is the one of the base, and `after` the one of the commit.
fn video_change(
    before: Option<&Said>,
    after: Option<&Said>,
    link: Option<String>,
    href: Option<String>,
) -> VideoChange {
    let video: VideoDiff = match (before, after) {
        (Some(before), Some(after)) => video_diff(&before.video, &after.video),
        (Some(before), None) => whole_video(&before.video, ChangeState::Removed),
        (None, Some(after)) => whole_video(&after.video, ChangeState::New),
        (None, None) => unreachable!("a video of a diff is in one of the two builds"),
    };
    let chapters = video.chapters.into_iter().map(|chapter| {
        let find =
            |chapters: &[SnapshotChapter]| chapters.iter().position(|one| one.id == chapter.id);
        let old_at = before.and_then(|of| Some((of, find(&of.video.chapters)?)));
        let new_at = after.and_then(|of| Some((of, find(&of.video.chapters)?)));
        let old = old_at.map(|(of, at)| &of.video.chapters[at]);
        let new = new_at.map(|(of, at)| &of.video.chapters[at]);
        // The times of the paragraphs that come next in the base and in the new video.
        let mut in_old = old_at.into_iter().flat_map(|(of, at)| &of.starts().paragraphs[at]);
        let mut in_new = new_at.into_iter().flat_map(|(of, at)| &of.starts().paragraphs[at]);
        let mut number = 0;
        let paragraphs = chapter.paragraphs.into_iter().map(|paragraph| {
            // `starts::check` refuses a build with no time for a paragraph.
            let text = |text: Vec<ChangeSpan>, start: Option<&f64>| ParagraphText {
                seconds: *start.expect("each paragraph of a build has its time"),
                text,
            };
            let before = paragraph.before.map(|before| text(before, in_old.next()));
            let after = paragraph.after.map(|after| text(after, in_new.next()));
            // The video of the link does not have a removed paragraph.
            let link = link.as_ref().filter(|_| after.is_some()).map(|link| {
                number += 1;
                video_at(link, &chapter.id, Some(number))
            });
            ParagraphChange { state: paragraph.state, before, after, link }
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
            link: link
                .as_ref()
                .filter(|_| matches!(chapter.state, ChangeState::New | ChangeState::Changed))
                .map(|link| video_at(link, &chapter.id, None)),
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
        link,
        href,
        id: video.id,
    }
}

/// What a version changes, in one line. With `many` changed chapters, it counts the chapters too.
fn line_of(many: bool, videos: &[VideoChange]) -> String {
    let states: Vec<_> = videos.iter().map(|video| video.state).collect();
    if many {
        let same = states.iter().filter(|state| **state == ChangeState::Same).count();
        let count = plural(videos.len(), "video", "videos");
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
    changes_line(&states)
}
