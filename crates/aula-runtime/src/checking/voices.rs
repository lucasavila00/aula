//! The voices that a command must speak, and why one of them cannot. A voice that cannot speak has one reason (`Why`), and one
//! function (`error`) writes the text of each reason, so the commands say the same thing.

use std::collections::HashSet;
use std::sync::Arc;

use aula_check::steps::UnloadedVideo;
use aula_contract::{NarrationLanguage, ServerVoice};
use aula_diagnostic::{Diagnostic, Location};
use aula_voices::{family, language_of_locale, own_voices, speaks};

use crate::chapters::Failed;
use crate::command::{Command, CommandName};
use crate::speech_server::SpeechServer;

/// The family of the voices of aula. Each other voice is of a speech server.
const AULA: &str = "aula";

/// A voice that a command must speak.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Asked {
    pub id: String,
    /// What names it: an option, or a field of a theme.
    by: &'static str,
    /// The video in `aula.json`, for a voice of a theme.
    place: Option<Location>,
}

impl Asked {
    /// Whether only a speech server knows it.
    fn of_server(&self) -> bool {
        family(&self.id).is_some_and(|family| family != AULA)
    }
}

/// Why a voice cannot speak.
#[derive(Debug, PartialEq)]
enum Why {
    /// Its id is not `<family>/<speaker>`.
    WrongForm,
    /// Its family is `aula`, and aula does not have it.
    NotOfAula,
    /// It speaks `locale`, and the project is in `project`.
    Language { locale: String, project: NarrationLanguage },
    /// It is not of aula, and the command has no speech server.
    NoServer,
    /// The speech server does not have it.
    NotOnServer,
}

/// The voices of `--narrator`, each one time.
pub(super) fn of_option(command: &Command) -> Vec<Asked> {
    let mut seen = HashSet::new();
    let ids = command.narrators.iter().filter(|id| seen.insert(*id));
    ids.map(|id| Asked { id: id.clone(), by: "--narrator", place: None }).collect()
}

/// The narrator of the video `listed`, which is at `place`.
pub(super) fn narrator(listed: &UnloadedVideo, place: &Location) -> Asked {
    let id = listed.narrator.clone();
    Asked { id, by: "theme.narration.narrator", place: Some(place.clone()) }
}

/// The voices of the video `listed`, which is at `place`: each one time, and its narrator first.
pub(super) fn of_video(listed: &UnloadedVideo, place: &Location) -> Vec<Asked> {
    let mut seen = HashSet::from([&listed.narrator]);
    let more = listed.voices().iter().filter(|id| seen.insert(*id)).map(|id| Asked {
        id: id.clone(),
        by: "theme.narration.prebuiltVoices",
        place: Some(place.clone()),
    });
    std::iter::once(narrator(listed, place)).chain(more).collect()
}

/// Whether one of `asked` needs a speech server.
pub(super) fn need_server(asked: &[Asked]) -> bool {
    asked.iter().any(Asked::of_server)
}

/// The voice `id` for a project in `language`, or why it cannot speak. `server` has the voices of the speech server. With no
/// `language`, the voices give it.
fn find(
    id: &str,
    language: Option<NarrationLanguage>,
    server: Option<&[ServerVoice]>,
) -> Result<ServerVoice, Why> {
    let is_it = |one: &ServerVoice| one.voice.id == id;
    let found = match family(id).ok_or(Why::WrongForm)? {
        AULA => own_voices().find(is_it).ok_or(Why::NotOfAula)?,
        _ => {
            let server = server.ok_or(Why::NoServer)?;
            server.iter().find(|one| is_it(one)).cloned().ok_or(Why::NotOnServer)?
        }
    };
    match language {
        Some(project) if !speaks(&found.voice.locale, project) => {
            Err(Why::Language { locale: found.voice.locale, project })
        }
        _ => Ok(found),
    }
}

/// The ids of `voices` that speak `language`, or with none a language of aula.
fn ids_of(
    language: Option<NarrationLanguage>,
    voices: impl IntoIterator<Item = ServerVoice>,
) -> Vec<String> {
    let right = |ServerVoice { voice, .. }: &ServerVoice| match language {
        Some(language) => speaks(&voice.locale, language),
        None => language_of_locale(&voice.locale).is_some(),
    };
    voices.into_iter().filter(right).map(|one| one.voice.id).collect()
}

/// The error of `asked`, which cannot speak in `command` because of `why`. The others are as for `find`.
fn error(
    asked: &Asked,
    why: &Why,
    language: Option<NarrationLanguage>,
    server: Option<&[ServerVoice]>,
    command: CommandName,
) -> Diagnostic {
    let Asked { id, by, place } = asked;
    let own = ids_of(language, own_voices()).join(" or ");
    let another = {
        let of_server = server.unwrap_or_default().iter().filter(|one| {
            // The list of aula-cloud has the voices of aula too.
            family(&one.voice.id) != Some(AULA)
        });
        let ids = ids_of(language, own_voices().chain(of_server.cloned())).join(", ");
        let more = if server.is_none() { ", or a voice of a speech server" } else { "" };
        match language {
            Some(language) => format!("give a voice that speaks {}: {ids}{more}", language.tag()),
            None => format!("give one of these voices: {ids}{more}"),
        }
    };
    let add_server = |other: &str| {
        format!(
            "add --speech-server <url>, the URL of the speech server that has {id}, or give {other}
For a voice of aula-cloud, its MCP tool make_narration_url gives this URL"
        )
    };
    let (code, message, fix) = match why {
        Why::WrongForm => (
            "voice-unknown",
            format!("\"{id}\" is not the id of a voice: an id is <family>/<speaker>"),
            another,
        ),
        Why::NotOfAula => ("voice-unknown", format!("aula has no voice \"{id}\""), another),
        Why::Language { locale, project } => (
            "voice-language",
            format!("\"{id}\" speaks {locale}, and the project is in {}", project.tag()),
            another,
        ),
        Why::NoServer => {
            let (has, fix) = match command {
                CommandName::BuildCloud => (
                    "this aula-cloud install has no speech server",
                    format!(
                        "give {own}, or ask the person who runs the install to add the server of the voice to speechServers"
                    ),
                ),
                CommandName::Build => (
                    "the command has no --speech-server",
                    add_server(&format!("{own} in theme.narration")),
                ),
                _ => {
                    ("the command has no --speech-server", add_server(&format!("--narrator {own}")))
                }
            };
            ("voice-not-live", format!("\"{id}\" is not a voice of aula, and {has}"), fix)
        }
        Why::NotOnServer => {
            let server = match command {
                CommandName::BuildCloud => "this aula-cloud install",
                _ => "the server of --speech-server",
            };
            ("voice-not-on-server", format!("{server} does not have the voice \"{id}\""), another)
        }
    };
    let error = Diagnostic::error(format!("{by}: {message}")).code(code).hint(fix);
    match place {
        Some(place) => error.at(place.clone()),
        None => error,
    }
}

/// The errors of `asked` that need no speech server: only the server knows a voice that is not of aula.
pub(super) fn problems(asked: &[Asked], language: NarrationLanguage) -> Vec<Diagnostic> {
    let language = Some(language);
    let wrong = asked.iter().filter_map(|one| match find(&one.id, language, None) {
        Ok(_) | Err(Why::NoServer) => None,
        Err(why) => Some(error(one, &why, language, None, CommandName::Check)),
    });
    wrong.collect()
}

/// The errors of the voices of the video `listed`, which is at `place`: its narrator is not one of its prebuilt voices, and
/// `problems`.
pub(super) fn problems_of_video(
    listed: &UnloadedVideo,
    language: NarrationLanguage,
    place: &Location,
) -> Vec<Diagnostic> {
    let mut found = Vec::new();
    if !listed.voices().contains(&listed.narrator) {
        let message =
            format!("theme.narration.prebuiltVoices must include \"{}\"", listed.narrator);
        let problem = Diagnostic::error(message).code("narrator-not-prebuilt").at(place.clone());
        found.push(problem.hint("include the initial narrator or omit prebuiltVoices"));
    }
    found.extend(problems(&of_video(listed, place), language));
    found
}

/// The voices `asked`, each one time: those of aula first. An error for each one that cannot speak a project in `language`; with
/// no `language`, the voices give it. The command asks `server` for its list only when a voice needs it.
pub(super) async fn voices_of(
    asked: &[Asked],
    language: Option<NarrationLanguage>,
    server: Option<&Arc<SpeechServer>>,
    command: CommandName,
) -> Result<Vec<ServerVoice>, Failed> {
    let listed = match server {
        Some(server) if need_server(asked) => Some(server.voices().await?),
        _ => None,
    };
    let listed = listed.as_deref();
    let mut wrong = Vec::new();
    let mut ids = HashSet::new();
    for one in asked {
        match find(&one.id, language, listed) {
            Ok(_) => _ = ids.insert(&*one.id),
            Err(why) => wrong.push(error(one, &why, language, listed, command)),
        }
    }
    if !wrong.is_empty() {
        return Err(Failed::Problems(wrong));
    }
    let others = listed.unwrap_or_default().iter().cloned();
    // `find` takes a voice of aula from aula, and not from the list of the server.
    Ok(own_voices().chain(others).filter(|one| ids.remove(&*one.voice.id)).collect())
}
