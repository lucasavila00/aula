//! The MCP server, `/mcp`: how an agent uses the app. It learns that from `mcp/*.txt` only: the
//! instructions, and the description of each tool. No tool publishes: a person does, in the web app.
//!
//! Each call stands alone: there is no session, and `oauth.rs` gives the person of its token.

use std::collections::BTreeSet;
use std::fmt::Write as _;
use std::sync::Arc;

use aula_cloud_contract::{Comment, MCP, OpenIssue, PageOf, WarningCount};
use aula_cloud_rules::drafts::NO_DRAFT;
use aula_cloud_rules::s2s::{AskSpeech, SpeechRefusal};
use aula_cloud_rules::{DownloadCaptions, Right, RunState, one_line};
use aula_cloud_store::activity::Actor;
use aula_cloud_store::downloads::DownloadOptions;
use aula_cloud_store::projects::{Address, Project};
use aula_cloud_store::records::{self, current, open_comments};
use aula_cloud_store::runs::Run;
use aula_cloud_store::stored::RunReport;
use aula_cloud_store::tasks::{Asked, TaskId, TaskInput};
use aula_contract::{Dollars, Finding, NarrationLanguage, ServerVoice};
use aula_diagnostic::plural;
use axum::http::request::Parts;
use chrono::Utc;
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Implementation,
    ListResourcesResult, ListToolsResult, MetaObject, PaginatedRequestParams,
    ReadResourceRequestParams, ReadResourceResponse, ReadResourceResult, Resource,
    ResourceContents, ServerCapabilities, ServerConfig, Tool, ToolAnnotations,
};
use rmcp::service::RequestContext;
use rmcp::transport::streamable_http_server::session::never::NeverSessionManager;
use rmcp::transport::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{ErrorData, RoleServer, ServerHandler};
use schemars::JsonSchema;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use crate::answer::Failure;
use crate::comments::{CommentOn, Write};
use crate::downloads::size_text;
use crate::git::{header_setting, remote};
use crate::grants::{DOWNLOAD, SPEECH, download_url, narration_url};
use crate::issues::{Named, NewIssue, Sentence, WrittenText, paragraph, voice_of};
use crate::log::plain;
use crate::pages::video::{VideoAt, VideoOf};
use crate::pages::view::root;
use crate::paging::page;
use crate::projects::{no_address, no_project};
use crate::revisions::ready;
use crate::roles::{Allowed, Member};
use crate::runs::{ReadRun, why};
use crate::server::Server;
use crate::sign_in::Person;
use crate::{builds, card, limits};

mod projects;
mod results;

use projects::issues_text;
use results::no_retry;

pub type Service = StreamableHttpService<Tools, NeverSessionManager>;

/// The MCP server.
pub fn service(server: Arc<Server>) -> Service {
    let app = &server.config.app_url.root;
    // `rmcp` lets an origin with no port match each port.
    let port = app.port_or_known_default().unwrap_or_default();
    let config = StreamableHttpServerConfig::default()
        .with_legacy_session_mode(false)
        .with_max_request_body_bytes(MCP.most())
        .with_allowed_hosts([server.config.app_url.host.clone()])
        // A page of another site cannot call the tools: the MCP specification asks for this check.
        .with_allowed_origins([format!(
            "{}://{}:{port}",
            app.scheme(),
            app.host_str().unwrap_or_default()
        )]);
    let tools = Tools { server };
    StreamableHttpService::new(move || Ok(tools.clone()), Arc::default(), config)
}

/// The view of the cards of `show`: the host of the chat reads it and gives it their data.
/// The `narrator` of the tools that take or give a time (ADR 57).
const NARRATOR: &str = "The id of the voice that the person hears in the player, for example aula/george: each voice says a sentence at another time. With no narrator, it is the first narrator of the video.";
const CARD_URI: &str = "ui://aula-cloud/videos.html";
const CARD_TYPE: &str = "text/html;profile=mcp-app";

/// The tools of an install.
#[derive(Clone)]
pub struct Tools {
    server: Arc<Server>,
}

/// The text of a tool, or why it refuses the call. The agent reads the two.
type Answer<T = String> = Result<Result<T, String>, Failure>;

/// A sentence that an agent named.
struct SaidAt {
    sentence: Sentence,
    /// The title of its video.
    title: String,
    /// Its voice, its time and its words, for the answer.
    text: String,
}

/// The input of a tool that takes nothing.
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
// `schemars` leaves out the empty list, and some clients refuse a schema with no `properties`.
#[schemars(extend("properties" = {}))]
struct NoInput {}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct ProjectInput {
    /// The address of the project with its organization, as list gives it: acme/finance.
    address: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct BranchInput {
    /// The address of the project with its organization, as list gives it: acme/finance.
    address: String,
    /// The branch of the draft, as project gives it.
    branch: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct RemoteInput {
    /// The address of the project with its organization, as list gives it: acme/finance. For a new project, the part after / is a new address: lowercase letters, digits, - and _.
    address: String,
    /// The name that people read, for a new project only, for example Finance course. With no name, the name is the address.
    name: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct ShowInput {
    /// The links of the videos, as draft or project gave them.
    #[schemars(length(min = 1, max = card::MOST))]
    links: Vec<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct WatchInput {
    /// The link of the video, as the card shows it.
    link: String,
}

/// The input of the tools that only take a run.
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct RunInput {
    /// The number of the run: draft, project, retry, export and git push give it.
    run: i64,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct DownloadInput {
    /// The number of the download: export gives it.
    id: i64,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct ErrorsInput {
    /// The number of the run: draft, project, retry, export and git push give it.
    run: i64,
    /// The nextCursor of the answer before, with the same run. With no cursor, the first page.
    cursor: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct WarningsInput {
    /// The number of the run of a build: draft, project, retry and git push give it.
    run: i64,
    /// Only the warnings of this video, by its `localId`.
    video: Option<String>,
    /// Only the warnings of this rule.
    rule: Option<String>,
    /// The nextCursor of the answer before, with the same run, video and rule. With no cursor, the first page.
    cursor: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct ExportInput {
    /// The link of the video, as project or draft gives it. The link of a published video gives the published version, and the link of a video of a draft gives its revision.
    link: String,
    /// The id of the voice: one of theme.narration.prebuiltVoices of the video. With no narrator, the first narrator of the video.
    narrator: Option<String>,
    /// The height of the picture: 1080 (default) or 720.
    height: Option<i64>,
    /// The frames of a second: 60 (default) or 30.
    fps: Option<i64>,
    /// The captions: track (default) is a track that the viewer turns on and off, picture is always in the picture, off is none.
    captions: Option<DownloadCaptions>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct IssuesInput {
    /// The address of the project with its organization, as list gives it: acme/finance.
    address: String,
    #[schemars(description = NARRATOR)]
    narrator: Option<String>,
    /// The nextCursor of the answer before. With no cursor, the first page.
    cursor: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct FixesInput {
    /// The address of the project with its organization, as list gives it: acme/finance.
    address: String,
    /// The branch of the draft, as project gives it.
    branch: String,
    /// The ids of all the issues that the draft fixes, as issues gives them. [] empties the list.
    #[schemars(with = "Vec<String>")]
    issues: BTreeSet<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct CommentsInput {
    /// The address of the project with its organization, as list gives it: acme/finance.
    address: String,
    /// The branch of the draft, as project gives it.
    branch: String,
    #[schemars(description = NARRATOR)]
    narrator: Option<String>,
    /// The nextCursor of the answer before. With no cursor, the first page.
    cursor: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct AnswerInput {
    /// The address of the project with its organization, as list gives it: acme/finance.
    address: String,
    /// The branch of the draft, as project gives it.
    branch: String,
    /// The id of the comment, as comments gives it.
    comment: String,
    /// What you changed, or your question.
    text: String,
    /// The whole id of the commit that does what the comment asks. It closes the comment. With no commit, the comment stays open.
    commit: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct WriteCommentInput {
    /// The address of the project with its organization, as list gives it: acme/finance.
    address: String,
    /// The branch of the draft, as project gives it.
    branch: String,
    /// What the person wants to say about the draft, in their words. It does not have the sentence.
    text: String,
    /// For a comment on a sentence: the link of the video of the draft, as draft or a card gives it. With no link, the comment is on the whole draft.
    link: Option<String>,
    /// With link: words of the sentence, as the narrator says them. Give sentence or seconds.
    sentence: Option<String>,
    /// With link: the time that the person sees in the player, in seconds: 1:02 is 62. Give sentence or seconds.
    seconds: Option<f64>,
    #[schemars(description = NARRATOR)]
    narrator: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct WriteIssueInput {
    /// The link of the published video, as project gives it.
    link: String,
    /// What must change in the video, in the words of the person.
    text: String,
    /// Words of the sentence, as the narrator says them. Give sentence or seconds.
    sentence: Option<String>,
    /// The time that the person sees in the player, in seconds: 1:02 is 62. Give sentence or seconds.
    seconds: Option<f64>,
    #[schemars(description = NARRATOR)]
    narrator: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct ArchiveInput {
    /// The address of the project with its organization, as list gives it: acme/finance.
    address: String,
    /// The id of the issue or of the comment, as write_issue, issues, write_comment or comments gives it.
    id: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct MakeNarrationUrlInput {
    /// The address of the organization, the part before / of a project that list gives: acme.
    org: String,
}

/// The `structuredContent` of the tool `warnings`.
#[derive(JsonSchema, Serialize)]
struct RunWarnings {
    /// The number of the run.
    run: i64,
    /// The number of the warnings of the run for each video and rule, most first. The filters do
    /// not change it.
    summary: Vec<WarningCount>,
    /// The warnings that the filters keep.
    warnings: PageOf<Finding>,
}

/// The `structuredContent` of the tool `errors`.
#[derive(JsonSchema, Serialize)]
struct RunErrors {
    /// The number of the run.
    run: i64,
    /// The step that ended the run: `npm ci`. The errors of `aula check` are of `build`.
    step: Option<String>,
    errors: PageOf<Finding>,
}

/// The `structuredContent` of the tool `issues`.
#[derive(JsonSchema, Serialize)]
struct ProjectIssues {
    /// The open issues of the project, the oldest first. `place` is in the published video.
    issues: PageOf<OpenIssue>,
}

/// The `structuredContent` of the tool `comments`.
#[derive(JsonSchema, Serialize)]
struct DraftComments {
    /// The open comments on the draft, the oldest first.
    comments: PageOf<Comment>,
}

impl ServerHandler for Tools {
    fn get_info(&self) -> ServerConfig {
        let config = &self.server.config;
        let instructions =
            include_str!("mcp/instructions.txt").trim_end().replace("{app}", &config.app_url.url);
        ServerConfig::new(ServerCapabilities::builder().enable_tools().enable_resources().build())
            .with_server_info(Implementation::new("aula-cloud", "1.0.0"))
            .with_instructions(instructions)
    }

    async fn list_tools(
        &self,
        _: Option<PaginatedRequestParams>,
        _: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        let card = json!({ "ui": { "resourceUri": CARD_URI } });
        let of_card = json!({ "ui": { "resourceUri": CARD_URI, "visibility": ["app"] } });
        Ok(ListToolsResult::with_all_items(vec![
            tool::<NoInput>(
                "voices",
                "List the voices that this install makes: the id, the name, the description, the languages and the estimated price of one minute of sound in US dollars (dollarsPerMinute) of each. 0 is free. A video names them in theme.narration.narrator and prebuiltVoices, and each one must speak the language of aula.json. dollarsLeft is what the person can still spend on new sentences: the rest of the limits of the last hour, 24 hours and 7 days (hour, day, week). When one is 0, a push, a retry of a build and a paid sentence of a narration URL are refused.",
            ),
            tool::<NoInput>("list", include_str!("mcp/list.txt")),
            tool::<ProjectInput>("project", include_str!("mcp/project.txt")),
            tool::<BranchInput>("draft", include_str!("mcp/draft.txt")),
            tool::<RemoteInput>("remote", include_str!("mcp/remote.txt")),
            tool::<RunInput>("run", include_str!("mcp/run.txt")),
            tool::<RunInput>("retry", include_str!("mcp/retry.txt")),
            tool::<RunInput>("stop", include_str!("mcp/stop.txt")),
            tool::<ErrorsInput>("errors", include_str!("mcp/errors.txt")).with_output_schema::<RunErrors>(),
            tool::<WarningsInput>("warnings", include_str!("mcp/warnings.txt")).with_output_schema::<RunWarnings>(),
            tool::<ExportInput>("export", include_str!("mcp/export.txt")),
            tool::<DownloadInput>("download", include_str!("mcp/download.txt")),
            tool::<IssuesInput>("issues", include_str!("mcp/issues.txt")).with_output_schema::<ProjectIssues>(),
            tool::<FixesInput>("fixes", include_str!("mcp/fixes.txt")),
            tool::<CommentsInput>("comments", include_str!("mcp/comments.txt")).with_output_schema::<DraftComments>(),
            tool::<AnswerInput>("answer", include_str!("mcp/answer.txt")),
            tool::<WriteCommentInput>("write_comment", include_str!("mcp/write_comment.txt")),
            tool::<WriteIssueInput>("write_issue", include_str!("mcp/write_issue.txt")),
            tool::<ArchiveInput>("archive", include_str!("mcp/archive.txt")),
            tool::<MakeNarrationUrlInput>("make_narration_url", include_str!("mcp/make_narration_url.txt")),
            tool::<ShowInput>("show", include_str!("mcp/show.txt")).with_meta(meta(card)),
            // Only a card calls it: the model never sees its token.
            tool::<WatchInput>(
                "watch",
                "Gives the URL of the files of the video of a link, with a token that works while the client is signed in, and the URL of its player; or says that the build of the link is loading or failed. Only the card of show calls it, when it opens.",
            )
            // A chat can ask the person before it lets a card call a tool that writes.
            .with_annotations(ToolAnnotations::new().read_only(true))
            .with_meta(meta(of_card)),
        ]))
    }

    async fn list_resources(
        &self,
        _: Option<PaginatedRequestParams>,
        _: RequestContext<RoleServer>,
    ) -> Result<ListResourcesResult, ErrorData> {
        let view = Resource::new(CARD_URI, "videos").with_title("The videos");
        Ok(ListResourcesResult::with_all_items(vec![view.with_mime_type(CARD_TYPE)]))
    }

    async fn read_resource(
        &self,
        request: ReadResourceRequestParams,
        _: RequestContext<RoleServer>,
    ) -> Result<ReadResourceResponse, ErrorData> {
        if request.uri != CARD_URI {
            let message = format!("Resource {} not found", request.uri);
            let data = json!({ "uri": request.uri });
            return Err(ErrorData::resource_not_found(message, Some(data)));
        }
        let Server { web_app, config, .. } = &*self.server;
        // A card loads the player and the video from the app only.
        let app = [&config.app_url.url];
        let csp = json!({ "resourceDomains": app, "connectDomains": app });
        let view = ResourceContents::text(&web_app.card, CARD_URI)
            .with_mime_type(CARD_TYPE)
            .with_meta(meta(json!({ "ui": { "csp": csp } })));
        Ok(ReadResourceResult::new(vec![view]).into())
    }

    async fn call_tool(
        &self,
        call: CallToolRequestParams,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let person = context.extensions.get::<Parts>().and_then(|parts| parts.extensions.get());
        let person: &Person =
            person.ok_or_else(|| ErrorData::internal_error("the call has no person", None))?;
        let failed = |failure: Failure| {
            eprintln!("aula-cloud error: the tool {}: {failure}", call.name);
            ErrorData::internal_error(failure.says().1.to_string(), None)
        };
        let text = |text: String| vec![ContentBlock::text(text)];
        let settings = self.server.store.settings.now();
        if let Err(reason) =
            limits::count_call(&self.server, &settings, person).await.map_err(failed)?
        {
            return Ok(CallToolResult::error(text(reason)).into());
        }
        let input = call.arguments.unwrap_or_default();
        let mut data = None;
        let answer = match &*call.name {
            "voices" => match read(input) {
                Ok(NoInput {}) => self.voices(person).await,
                Err(reason) => Ok(Err(reason)),
            },
            "list" => match read(input) {
                Ok(NoInput {}) => self.list(person).await,
                Err(reason) => Ok(Err(reason)),
            },
            "project" => match read(input) {
                Ok(input) => self.project(person, input).await,
                Err(reason) => Ok(Err(reason)),
            },
            "draft" => match read(input) {
                Ok(input) => self.draft(person, input).await,
                Err(reason) => Ok(Err(reason)),
            },
            "remote" => match read(input) {
                Ok(input) => self.remote(person, input).await,
                Err(reason) => Ok(Err(reason)),
            },
            "run" => match read(input) {
                Ok(input) => self.run(person, input).await,
                Err(reason) => Ok(Err(reason)),
            },
            "retry" => match read(input) {
                Ok(input) => self.retry(person, input).await,
                Err(reason) => Ok(Err(reason)),
            },
            "stop" => match read(input) {
                Ok(input) => self.stop(person, input).await,
                Err(reason) => Ok(Err(reason)),
            },
            "errors" => match read(input) {
                Ok(input) => keep(self.errors(person, input).await, "errors", &mut data),
                Err(reason) => Ok(Err(reason)),
            },
            "warnings" => match read(input) {
                Ok(input) => keep(self.warnings(person, input).await, "warnings", &mut data),
                Err(reason) => Ok(Err(reason)),
            },
            "export" => match read(input) {
                Ok(input) => self.export(person, input).await,
                Err(reason) => Ok(Err(reason)),
            },
            "download" => match read(input) {
                Ok(input) => self.download(person, input).await,
                Err(reason) => Ok(Err(reason)),
            },
            "issues" => match read(input) {
                Ok(input) => keep(self.issues(person, input).await, "issues", &mut data),
                Err(reason) => Ok(Err(reason)),
            },
            "fixes" => match read(input) {
                Ok(input) => self.fixes(person, input).await,
                Err(reason) => Ok(Err(reason)),
            },
            "comments" => match read(input) {
                Ok(input) => keep(self.comments(person, input).await, "comments", &mut data),
                Err(reason) => Ok(Err(reason)),
            },
            "answer" => match read(input) {
                Ok(input) => self.answer(person, input).await,
                Err(reason) => Ok(Err(reason)),
            },
            "write_comment" => match read(input) {
                Ok(input) => self.write_comment(person, input).await,
                Err(reason) => Ok(Err(reason)),
            },
            "write_issue" => match read(input) {
                Ok(input) => self.write_issue(person, input).await,
                Err(reason) => Ok(Err(reason)),
            },
            "archive" => match read(input) {
                Ok(input) => self.archive(person, input).await,
                Err(reason) => Ok(Err(reason)),
            },
            "make_narration_url" => match read(input) {
                Ok(input) => self.make_narration_url(person, input).await,
                Err(reason) => Ok(Err(reason)),
            },
            "show" => match read::<ShowInput>(input) {
                Ok(input) => {
                    keep(card::show(&self.server, person, &input.links).await, "show", &mut data)
                }
                Err(reason) => Ok(Err(reason)),
            },
            "watch" => match read::<WatchInput>(input) {
                Ok(input) => {
                    keep(card::watch(&self.server, person, &input.link).await, "watch", &mut data)
                }
                Err(reason) => Ok(Err(reason)),
            },
            other => {
                return Err(ErrorData::invalid_params(format!("Tool {other} not found"), None));
            }
        };
        Ok(match answer.map_err(failed)? {
            Ok(message) => {
                let mut result = CallToolResult::success(text(message));
                result.structured_content = data;
                result
            }
            Err(reason) => CallToolResult::error(text(reason)),
        }
        .into())
    }
}

/// The text of a tool that has data. The data goes to `data`.
fn keep(answer: Answer<card::Told>, tool: &str, data: &mut Option<Value>) -> Answer {
    Ok(match answer? {
        Ok(told) => {
            *data = Some(told.data);
            Ok(told.text)
        }
        Err(why) => Err(format!("{tool} refused:\n{why}")),
    })
}

/// The `_meta` of a tool or a resource.
fn meta(value: Value) -> MetaObject {
    let Value::Object(fields) = value else { unreachable!("each `_meta` here is an object") };
    MetaObject(fields)
}

/// A tool that takes the input `I`.
fn tool<I: JsonSchema + 'static>(name: &'static str, description: &'static str) -> Tool {
    Tool::new(name, description.trim_end(), Map::new()).with_input_schema::<I>()
}

fn read<T: DeserializeOwned>(input: Map<String, Value>) -> Result<T, String> {
    serde_json::from_value(input.into()).map_err(|error| format!("Input validation error: {error}"))
}

impl Tools {
    /// The voices of the list of the git + build server, each with the language of its projects, and what `person` can still
    /// spend. A voice in a language that aula does not have is not there: no video can name it.
    async fn voices(&self, person: &Person) -> Answer {
        #[derive(Serialize)]
        #[serde(rename_all = "camelCase")]
        struct Told<'a> {
            voices: Vec<Offered<'a>>,
            dollars_left: DollarsLeft,
        }
        #[derive(Serialize)]
        struct DollarsLeft {
            hour: Dollars,
            day: Dollars,
            week: Dollars,
        }
        #[derive(Serialize)]
        #[serde(rename_all = "camelCase")]
        struct Offered<'a> {
            id: &'a str,
            name: &'a str,
            description: &'a str,
            languages: [&'a str; 1],
            dollars_per_minute: Dollars,
        }
        let list = match self.server.git.ask_speech(AskSpeech::Voices).await? {
            Ok(list) => list.body,
            Err(SpeechRefusal { why, .. }) => {
                let own = NarrationLanguage::ALL.map(|language| {
                    format!("{} ({})", aula_voices::live_voice(language).id, language.tag())
                });
                return Ok(Err(format!(
                    "aula-cloud has no list of the voices: {why}. A video with no theme.narration needs no speech server: \
                     its voice is that of aula for the language of its project: {}",
                    own.join(", ")
                )));
            }
        };
        let voices = aula_voices::server_voices(&list)?;
        let offered =
            voices.iter().filter_map(|ServerVoice { voice, dollars_per_minute, .. }| {
                Some(Offered {
                    id: &voice.id,
                    name: &voice.name,
                    description: &voice.description,
                    languages: [aula_voices::language_of_locale(&voice.locale)?.tag()],
                    dollars_per_minute: *dollars_per_minute,
                })
            });
        let settings = self.server.store.settings.now();
        let [hour, day, week] =
            limits::speech_use(&self.server, &settings, &person.id).await?.map(|of| of.left());
        let dollars_left = DollarsLeft { hour, day, week };
        Ok(Ok(serde_json::to_string(&Told { voices: offered.collect(), dollars_left })?))
    }

    /// The person in the organization of `path`, and the address of the project there, or why `path` names no organization
    /// of the person. It never guesses the organization.
    async fn in_org<'a>(&self, person: &Person, path: &'a str) -> Answer<(Member, &'a str)> {
        let members = self.server.memberships(person).await?;
        if members.is_empty() {
            return Ok(Err(self.no_org()));
        }
        let Some((org, address)) = path.split_once('/') else {
            let mut possible = Vec::new();
            for member in &members {
                possible.push(format!("{}/{path}", member.org.address));
            }
            return Ok(Err(format!("{path} has no organization: write {}", possible.join(" or "))));
        };
        Ok(self.among(members, org).await?.map(|member| (member, address)))
    }

    /// The one of `members` that is of the organization with the address `org`, or why there is none.
    async fn among(&self, members: Vec<Member>, org: &str) -> Answer<Member> {
        let of = self.server.store.org(org).await?;
        let of = of.and_then(|of| members.iter().position(|member| member.org.id == of.id));
        let Some(at) = of else {
            let own: Vec<_> = members.iter().map(|member| member.org.address.as_str()).collect();
            return Ok(Err(format!(
                "the person is in no organization {org}. The organizations of the person: {}",
                own.join(", ")
            )));
        };
        Ok(Ok(members.into_iter().nth(at).ok_or("a member is gone")?))
    }

    /// What a tool says to a person who is in no organization.
    fn no_org(&self) -> String {
        let server = &self.server;
        let page = format!("{}{}", server.config.app_url.url, root());
        let next = if server.store.settings.now().can_create_orgs {
            "Or the person makes one in the web app"
        } else {
            "Or an install admin can turn on People can make organizations in the Install Admin Panel. The web app shows the organizations of the person"
        };
        format!(
            "The person is in no organization. An admin of an organization can add them on its page People. {next}: {page}"
        )
    }

    /// The run with the number `number` and its project, when the person can read the project.
    async fn run_of(&self, person: &Person, number: i64) -> Answer<ReadRun> {
        let members = self.server.memberships(person).await?;
        let readers: Vec<_> = members.iter().map(Member::reader).collect();
        Ok(self.server.run(number, &readers).await?.map_err(|why| why.to_string()))
    }

    /// The run with the number `number` and the proof that the person has `right` in its organization, or why not.
    async fn run_with(
        &self,
        person: &Person,
        number: i64,
        right: Right,
    ) -> Answer<(ReadRun, Allowed)> {
        let found = match self.run_of(person, number).await? {
            Ok(found) => found,
            Err(why) => return Ok(Err(why)),
        };
        let members = self.server.memberships(person).await?;
        let member = members.into_iter().find(|member| member.org.address == found.project.org);
        let member = member.ok_or("a member is gone")?;
        Ok(member.allow(right).map(|allowed| (found, allowed)).map_err(|why| why.to_string()))
    }

    /// The state of a run, and the end of its log.
    async fn run(&self, person: &Person, RunInput { run }: RunInput) -> Answer {
        let ReadRun { run, project } = match self.run_of(person, run).await? {
            Ok(found) => found,
            Err(why) => return Ok(Err(why)),
        };
        let Run { id, task, state, .. } = &run;
        let mut text = format!("run {id} of {task} in {}: {}", project.path(), state_name(*state));
        if let Some(place) = run.place {
            write!(text, ", place {place} in the queue")?;
        } else if let Some(step) = &run.step {
            write!(text, " at {step}")?;
        }
        if let Some(percent) = run.percent.filter(|_| state.is_active()) {
            write!(text, ", {percent}%")?;
        }
        if let Some(start) = run.started_at {
            let took = run.ended_at.unwrap_or_else(Utc::now) - start;
            write!(text, ", {}", duration_text(took.num_seconds()))?;
        }
        write!(text, ". {} asked for it.", run.person)?;
        if let Some(why) = why(run.stopped_by.as_deref(), run.error.as_deref()) {
            write!(text, "\n{why}")?;
        }
        if let Some(next) = run.next {
            write!(text, "\nRun {next} is the next run of {}.", task.name())?;
        } else if !state.is_active() && self.server.store.can_retry(task).await? {
            write!(text, "\nTo do it again, call retry with {id}.")?;
        }
        if *state == RunState::Passed
            && let Some(call) = self.server.result_call(&project, task).await?
        {
            write!(text, "\n{call}")?;
        }
        let (lines, _) = self.server.log(*id, 0).await?;
        let first = lines.len().saturating_sub(LINES_OF_RUN);
        write!(text, "\nThe log, the last {} of {} lines:", lines.len() - first, lines.len())?;
        for line in &lines[first..] {
            write!(text, "\n{}", plain(line))?;
        }
        Ok(Ok(text))
    }

    /// Starts a new run of the build or the download of a run. It does not wait for the new run.
    async fn retry(&self, person: &Person, RunInput { run }: RunInput) -> Answer {
        let server = &self.server;
        let refused = |why: String| Ok(Err(format!("retry refused: {why}")));
        let (found, allowed) = match self.run_with(person, run, Right::RetryRun).await? {
            Ok(found) => found,
            Err(why) => return refused(why),
        };
        let (project, task, by) = (&found.project, &found.run.task, allowed.through_agent());
        if let TaskInput::Build(_) = task.kind
            && let Some(why) =
                limits::no_build(server, &server.store.settings.now(), person).await?
        {
            return refused(why.to_string());
        }
        let next = match server.store.retry(project, task, by).await? {
            Ok(next) => next,
            Err(why) => return refused(no_retry(task, why)),
        };
        let call = server.next_call(project, task, next).await?;
        Ok(Ok(format!("{task}, run {next}. {call}")))
    }

    /// Stops a run, when it waits or runs.
    async fn stop(&self, person: &Person, RunInput { run }: RunInput) -> Answer {
        let store = &self.server.store;
        let (found, allowed) = match self.run_with(person, run, Right::StopRun).await? {
            Ok((found, allowed)) => (found.run, allowed),
            Err(why) => return Ok(Err(why)),
        };
        let name = found.task.name();
        if store.stop(&found, allowed.through_agent()).await? {
            return Ok(Ok(format!(
                "stopped: run {run} ({name}). To do it again, call retry with {run}."
            )));
        }
        // It can have its end from after the read.
        let ended = store.run(found.id).await?.unwrap_or(found);
        let why = why(ended.stopped_by.as_deref(), ended.error.as_deref());
        let why = why.map(|why| format!(", {why}")).unwrap_or_default();
        let next = ended.next.map(|next| format!(" Run {next} is the next run of {name}."));
        Ok(Ok(format!(
            "run {run} ended before: {}{why}. Nothing changed.{}",
            state_name(ended.state),
            next.unwrap_or_default(),
        )))
    }

    /// The run with the number `number`, when it is ended, and its report. `tool` reads it.
    async fn ended(&self, person: &Person, number: i64, tool: &str) -> Answer<(Run, RunReport)> {
        let run = match self.run_of(person, number).await? {
            Ok(found) => found.run,
            Err(why) => return Ok(Err(why)),
        };
        if run.state.is_active() {
            return Ok(Err(format!("run {number} has not ended: call {tool} when it ends")));
        }
        let report = self.server.report(run.report.as_deref()).await?;
        let report = report.ok_or_else(|| format!("run {number} has no report"))?;
        Ok(Ok((run, report)))
    }

    /// A page of the errors of a run, and the step that they are of.
    async fn errors(&self, person: &Person, input: ErrorsInput) -> Answer<card::Told> {
        let (run, RunReport { errors: all, .. }) =
            match self.ended(person, input.run, "errors").await? {
                Ok(ended) => ended,
                Err(why) => return Ok(Err(why)),
            };
        let cursor = input.cursor.as_deref();
        let errors = match page(cursor, FINDINGS_OF_PAGE, all.len(), |range| all[range].to_vec()) {
            Ok(errors) => errors,
            Err(reason) => return Ok(Err(reason)),
        };
        let data = serde_json::to_value(RunErrors { run: input.run, step: run.step, errors })?;
        Ok(Ok(card::Told { text: data.to_string(), data }))
    }

    /// A page of the warnings of a run, and the number of them for each video and rule.
    async fn warnings(&self, person: &Person, input: WarningsInput) -> Answer<card::Told> {
        let WarningsInput { run, video, rule, cursor } = &input;
        let (_, RunReport { warnings: all, .. }) =
            match self.ended(person, *run, "warnings").await? {
                Ok(ended) => ended,
                Err(why) => return Ok(Err(why)),
            };
        let (video, rule, cursor) = (video.as_deref(), rule.as_deref(), cursor.as_deref());
        let warnings = match builds::warnings(&all, video, rule, cursor, FINDINGS_OF_PAGE) {
            Ok(warnings) => warnings,
            Err(reason) => return Ok(Err(reason)),
        };
        let summary = builds::summary_of(&all);
        let data = serde_json::to_value(RunWarnings { run: *run, summary, warnings })?;
        Ok(Ok(card::Told { text: data.to_string(), data }))
    }

    /// Asks for the MP4 file of a video.
    async fn export(&self, person: &Person, input: ExportInput) -> Answer {
        let refused = |why: String| Ok(Err(format!("export refused: {why}")));
        let ExportInput { link, narrator, height, fps, captions } = input;
        let height = height.unwrap_or(1080);
        if ![720, 1080].contains(&height) {
            return refused(format!(
                "height is 720 or 1080, not {height}. For a larger picture, run aula export on your computer"
            ));
        }
        let fps = fps.unwrap_or(60);
        if ![30, 60].contains(&fps) {
            return refused(format!("fps is 30 or 60, not {fps}"));
        }
        let (member, VideoAt { project, of, local_id, .. }) =
            match card::linked(&self.server, person, &link).await? {
                Ok(found) => found,
                Err(reason) => return refused(reason),
            };
        let allowed = match member.allow(Right::Export) {
            Ok(allowed) => allowed,
            Err(why) => return refused(why.to_string()),
        };
        let builds = self.server.store.builds_of(&project.id, of.commit().as_str()).await?;
        let Some(passed) = self.server.passed(current(&builds)).await? else {
            return refused(format!(
                "the build of {link} did not pass: call draft, and export the video when the build passed"
            ));
        };
        let Some(found) = passed.site.video(&local_id) else {
            return refused(format!("{link} is no video: its build has no video {local_id}"));
        };
        let narrator = narrator.unwrap_or_else(|| found.narrator.clone());
        if !found.voices.contains(&narrator) {
            return refused(format!(
                "the video {:?} has no audio of the voice {narrator}. Its voices: {}. To add one, change theme.narration.prebuiltVoices and push",
                found.title,
                found.voices.join(", ")
            ));
        }
        let captions = captions.unwrap_or(DownloadCaptions::Track);
        let options = DownloadOptions { narrator, height, fps, captions };
        let by = allowed.through_agent();
        let Asked { task, run, started } =
            self.server.export(&project, &passed, found, options, by).await?;
        let id = task.id;
        let ready = match self.server.download(id).await? {
            Some(download) if !started => self.server.ready(&download).await?.is_some(),
            _ => false,
        };
        let ready = if ready { "The file is ready. " } else { "" };
        let call = self.server.next_call(&project, &task, run).await?;
        Ok(Ok(format!("{task}, run {run}. {ready}{call}")))
    }

    /// The link of the file of a download, its state while a run makes it, or why there is none.
    async fn download(&self, person: &Person, DownloadInput { id }: DownloadInput) -> Answer {
        let server = &self.server;
        let mut project = None;
        let download = server.download(TaskId::of(id)).await?;
        if let Some(download) = &download {
            for member in server.memberships(person).await? {
                let projects = server.readable_projects(&member.reader()).await?;
                project =
                    project.or_else(|| projects.into_iter().find(|one| one.id == download.project));
            }
        }
        let (Some(download), Some(project)) = (download, project) else {
            return Ok(Err(format!("there is no download {id} in the projects that you can read")));
        };
        let run = download.run;
        let again = format!("Call retry with {run}.");
        if download.state.is_active() {
            let percent = download.percent.map(|percent| format!(", {percent}%"));
            return Ok(Ok(format!(
                "download {id} is not ready: run {run} is {}{}. Call download again after 15 seconds.",
                state_name(download.state),
                percent.unwrap_or_default(),
            )));
        }
        if let Some(why) = &download.why {
            let why = why.to_string();
            let why = why.trim_end_matches('.');
            return Ok(Err(format!(
                "download {id} has no file: run {run} {}: {why}. {again}",
                state_name(download.state)
            )));
        }
        let Some((size, until)) = server.ready(&download).await? else {
            return Ok(Err(format!("download {id} expired. {again}")));
        };
        let link = download_url(server, &project, download.id, Utc::now() + DOWNLOAD)?;
        Ok(Ok(format!(
            "download {id} (\"{}\", {}, {}), {}. Give this link to the person in the chat. It downloads the file with no sign-in, and works for {} minutes. For a new link, call download again: the file is there until {} UTC.\n{link}",
            download.title,
            download.version,
            download.options.shown(),
            size_text(size),
            DOWNLOAD.num_minutes(),
            until.format("%Y-%m-%d %H:%M"),
        )))
    }

    /// A page of the open issues of a project.
    async fn issues(&self, person: &Person, input: IssuesInput) -> Answer<card::Told> {
        let project = match self.readable(person, &input.address).await? {
            Ok(project) => project,
            Err(reason) => return Ok(Err(reason)),
        };
        let published = self.server.published(&project.id).await?;
        let site = published.as_ref().map(|published| &published.site);
        let all = self.server.open_issues(&project.id, site, input.narrator.as_deref()).await?;
        let (cursor, total) = (input.cursor.as_deref(), all.len());
        let issues = page(cursor, ISSUES_OF_PAGE, total, |range| {
            all.into_iter().skip(range.start).take(range.len()).collect()
        });
        let issues = match issues {
            Ok(issues) => issues,
            Err(reason) => return Ok(Err(reason)),
        };
        let data = serde_json::to_value(ProjectIssues { issues })?;
        Ok(Ok(card::Told { text: data.to_string(), data }))
    }

    /// Makes a narration URL for the person.
    async fn make_narration_url(&self, person: &Person, input: MakeNarrationUrlInput) -> Answer {
        let members = self.server.memberships(person).await?;
        if members.is_empty() {
            return Ok(Err(self.no_org()));
        }
        let member = match self.among(members, &input.org).await? {
            Ok(member) => member,
            Err(reason) => return Ok(Err(reason)),
        };
        let allowed = match member.allow(Right::UseNarrationUrl) {
            Ok(allowed) => allowed,
            Err(why) => return Ok(Err(format!("make_narration_url refused: {why}"))),
        };
        let ends = Utc::now() + SPEECH;
        let url = narration_url(&self.server, &allowed, ends)?;
        Ok(Ok(format!("{url}\nThis narration URL works until {}.", ends.format("%H:%M UTC"))))
    }

    /// Sets the list of the issues that a draft fixes.
    async fn fixes(&self, person: &Person, input: FixesInput) -> Answer {
        let FixesInput { address, branch, issues } = &input;
        let refused = |reason: &str| Ok(Err(format!("fixes refused: {reason}")));
        let (project, allowed) = match self.with(person, address, Right::SetFixes).await? {
            Ok(found) => found,
            Err(reason) => return refused(&reason),
        };
        let draft = match self.server.set_fixes(&allowed, &project, branch, issues).await? {
            Ok(draft) => draft,
            Err(why) => return refused(&why),
        };
        let count = plural(issues.len(), "issue", "issues");
        let now = self.server.draft_now(&project, &draft).await?;
        let issues = issues_text(&self.server, &project, &draft, &now).await?;
        Ok(Ok(format!("The draft {branch} fixes {count}.{issues}")))
    }

    /// A page of the open comments on a draft.
    async fn comments(&self, person: &Person, input: CommentsInput) -> Answer<card::Told> {
        let CommentsInput { address, branch, narrator, cursor } = &input;
        let project = match self.readable(person, address).await? {
            Ok(project) => project,
            Err(reason) => return Ok(Err(reason)),
        };
        if records::draft(&self.server.store.database, &project.id, branch).await?.is_none() {
            return Ok(Err(NO_DRAFT.to_owned()));
        }
        let revisions = self.server.store.revisions(&project.id, branch).await?;
        let shown = match ready(&revisions) {
            Some((revision, build)) => {
                self.server.passed(Some(build)).await?.map(|passed| (revision.number, passed.site))
            }
            None => None,
        };
        let shown = shown.as_ref().map(|(number, site)| (*number, site));
        let mut all = self.server.comments(&project, branch, shown, narrator.as_deref()).await?;
        all.retain(|comment| comment.open);
        let comments = page(cursor.as_deref(), COMMENTS_OF_PAGE, all.len(), |range| {
            all.into_iter().skip(range.start).take(range.len()).collect()
        });
        let comments = match comments {
            Ok(comments) => comments,
            Err(reason) => return Ok(Err(reason)),
        };
        let data = serde_json::to_value(DraftComments { comments })?;
        Ok(Ok(card::Told { text: data.to_string(), data }))
    }

    /// Answers a comment on a draft. With a commit, it closes the comment.
    async fn answer(&self, person: &Person, input: AnswerInput) -> Answer {
        let AnswerInput { address, branch, comment, text, commit } = &input;
        let write = match commit {
            None => Write::Answer(comment),
            Some(commit) => Write::CloseWith { comment, commit },
        };
        // Each role answers a comment. To close one needs a right.
        let project = match commit {
            None => self.readable(person, address).await?,
            Some(_) => {
                let found = self.with(person, address, Right::CloseComment).await?;
                found.map(|(project, _)| project)
            }
        };
        let project = match project {
            Ok(project) => project,
            Err(reason) => return Ok(Err(format!("answer refused: {reason}"))),
        };
        let text = match WrittenText::parse(text) {
            Ok(text) => text,
            Err(why) => return Ok(Err(format!("answer refused: {why}"))),
        };
        let by = Actor::agent(&person.id);
        let written = self.server.write_comment(&project, branch, write, &text, by).await?;
        if let Err(why) = written {
            return Ok(Err(format!("answer refused: {why}")));
        }
        let done = match commit {
            None => format!("Answered the comment {comment}. It is open."),
            Some(commit) => format!("Closed the comment {comment} with the commit {commit}."),
        };
        Ok(Ok(format!("{done} {}", self.open_comments(&project, branch).await?)))
    }

    /// Writes a comment on a draft for the person: on a sentence of a video of a revision, or on the whole draft.
    async fn write_comment(&self, person: &Person, input: WriteCommentInput) -> Answer {
        let WriteCommentInput { address, branch, text, link, sentence, seconds, narrator } = &input;
        let refused = |why: &str| Ok(Err(format!("write_comment refused: {why}")));
        let project = match self.readable(person, address).await? {
            Ok(project) => project,
            Err(reason) => return refused(&reason),
        };
        let text = match WrittenText::parse(text) {
            Ok(text) => text,
            Err(why) => return refused(&why.to_string()),
        };
        let Some(draft) = records::draft(&self.server.store.database, &project.id, branch).await?
        else {
            return refused(NO_DRAFT);
        };
        let (commit, sentence, said) = match link {
            None if sentence.is_some() || seconds.is_some() || narrator.is_some() => {
                return refused("sentence, seconds and narrator need link");
            }
            None => (draft.newest.commit, None, String::new()),
            Some(link) => {
                let (_, at) = match card::linked(&self.server, person, link).await? {
                    Ok(found) => found,
                    Err(reason) => return refused(&reason),
                };
                let of_draft = at.of.draft().is_some_and(|of| of.branch == *branch);
                if at.project.id != project.id || !of_draft {
                    return refused(&format!(
                        "{link} is not the link of a video of the draft {branch}: give a link that draft gives"
                    ));
                }
                let narrator = narrator.as_deref();
                match self.sentence(&at, link, sentence.as_deref(), *seconds, narrator).await? {
                    Ok(SaidAt { sentence, text, .. }) => {
                        (at.of.commit().clone(), Some(sentence), format!(" {text}."))
                    }
                    Err(why) => return refused(&why),
                }
            }
        };
        let write = Write::Start(&CommentOn { commit: &commit, sentence });
        let by = Actor::agent(&person.id);
        let id = match self.server.write_comment(&project, branch, write, &text, by).await? {
            Ok(id) => id,
            Err(why) => return refused(&why.to_string()),
        };
        let open = self.open_comments(&project, branch).await?;
        Ok(Ok(format!("Wrote the comment {id}.{said} {open}")))
    }

    /// The one sentence of the video `at`, with the link `link`, that an agent names with `words` of it or with its time in
    /// `seconds` with the voice `narrator`, or why there is none.
    async fn sentence(
        &self,
        at: &VideoAt,
        link: &str,
        words: Option<&str>,
        seconds: Option<f64>,
        narrator: Option<&str>,
    ) -> Answer<SaidAt> {
        let named = match (words, seconds) {
            (Some(words), None) => Named::Words(words),
            (None, Some(at)) => Named::At(at),
            _ => return Ok(Err("give sentence or seconds, one of the two".to_owned())),
        };
        let site = self.server.site_of(&at.project.id, at.of.commit().as_str()).await?;
        let Some(video) = site.as_ref().and_then(|site| site.video(&at.local_id)) else {
            return Ok(Err(format!("{link} has no video that is ready")));
        };
        let said = self.server.said(video).await?;
        let (voice, starts) = match voice_of(&said, narrator) {
            Ok(voice) => voice,
            Err(why) => return Ok(Err(why)),
        };
        let one = match paragraph(&said.video, starts, &named) {
            Ok(one) => one,
            Err(why) => return Ok(Err(why)),
        };
        let sentence = Sentence::of(&said, one.chapter, one.number);
        let sentence = sentence.ok_or("a sentence of the video is not in it")?;
        let text = format!("With the voice {voice}, the sentence is at {one}");
        Ok(Ok(SaidAt { sentence, title: said.video.title.clone(), text }))
    }

    /// Writes an issue on a paragraph of the published video for the person.
    async fn write_issue(&self, person: &Person, input: WriteIssueInput) -> Answer {
        let WriteIssueInput { link, text, sentence: words, seconds, narrator } = &input;
        let refused = |why: &str| Ok(Err(format!("write_issue refused: {why}")));
        let (_, at) = match card::linked(&self.server, person, link).await? {
            Ok(found) => found,
            Err(reason) => return refused(&reason),
        };
        if !matches!(at.of, VideoOf::Published(_)) {
            return refused(&format!(
                "{link} is the link of a video of a draft or of a version. Give the link of the published video, as project gives it. For a draft, call write_comment"
            ));
        }
        let text = match WrittenText::parse(text) {
            Ok(text) => text,
            Err(why) => return refused(&why.to_string()),
        };
        let narrator = narrator.as_deref();
        let found = self.sentence(&at, link, words.as_deref(), *seconds, narrator).await?;
        let SaidAt { sentence, title, text: said } = match found {
            Ok(found) => found,
            Err(why) => return refused(&why),
        };
        let (commit, by) = (at.of.commit(), Actor::agent(&person.id));
        let issue = NewIssue { commit, sentence, video_title: title, text: &text, by };
        let id = match self.server.write_issue(&at.project, issue).await? {
            Ok(id) => id,
            Err(why) => return refused(&why.to_string()),
        };
        Ok(Ok(format!("Wrote the issue {id}. {said}")))
    }

    /// Archives what the agent wrote.
    async fn archive(&self, person: &Person, input: ArchiveInput) -> Answer {
        let ArchiveInput { address, id } = &input;
        let done = match self.readable(person, address).await? {
            Ok(project) => self.server.undo(&project, id, &person.id).await?,
            Err(reason) => Err(reason),
        };
        Ok(match done {
            Ok(what) => Ok(format!("Archived the {what} {id}.")),
            Err(why) => Err(format!("archive refused: {why}")),
        })
    }

    /// How many comments stop the publish of a draft.
    async fn open_comments(&self, project: &Project, branch: &str) -> Result<String, Failure> {
        let open = open_comments(&self.server.store.database, &project.id, branch).await?;
        Ok(format!("The draft {branch} has {}.", plural(open, "open comment", "open comments")))
    }

    /// The project at `path`, for a tool that each role can call, or why `person` cannot read it.
    async fn readable(&self, person: &Person, path: &str) -> Answer<Project> {
        let (member, address) = match self.in_org(person, path).await? {
            Ok(found) => found,
            Err(reason) => return Ok(Err(reason)),
        };
        let project = self.server.readable(address, &member.reader()).await?;
        Ok(project.ok_or_else(|| no_project(path)))
    }

    /// The project at `path` and the proof that the person has `right` in its organization, or why not.
    async fn with(&self, person: &Person, path: &str, right: Right) -> Answer<(Project, Allowed)> {
        let (member, address) = match self.in_org(person, path).await? {
            Ok(found) => found,
            Err(reason) => return Ok(Err(reason)),
        };
        let allowed = match member.allow(right) {
            Ok(allowed) => allowed,
            Err(why) => return Ok(Err(why.to_string())),
        };
        let project = self.server.readable(address, &member.reader()).await?;
        Ok(project.map(|project| (project, allowed)).ok_or_else(|| no_project(path)))
    }

    /// The git URL and the clone command of a project, and while it has no commit, the commands that
    /// push a folder that has the source. The first call makes the project.
    async fn remote(&self, person: &Person, input: RemoteInput) -> Answer {
        let server = &self.server;
        let (member, address) = match self.in_org(person, &input.address).await? {
            Ok(found) => found,
            Err(reason) => return Ok(Err(reason)),
        };
        let allowed = match member.allow(Right::Push) {
            Ok(allowed) => allowed,
            Err(why) => return Ok(Err(format!("remote refused: {why}"))),
        };
        let address = match Address::parse(address) {
            Ok(address) => address,
            Err(why) => return Ok(Err(no_address(why))),
        };
        let org = &member.org;
        let path = format!("{}/{address}", org.address);
        let name = input.name.as_deref().map(one_line);
        if name.as_ref().is_some_and(String::is_empty) {
            let reason = "a project needs a name: give one, or leave out name";
            return Ok(Err(reason.to_owned()));
        }
        let owner = server.store.project_at(&org.id, address.as_str()).await?;
        if owner.as_ref().is_some_and(|owner| owner.archived.is_some())
            && !member.reader().reads_archived()
        {
            return Ok(Err(format!(
                "the address {path} is taken: call remote with another address"
            )));
        }
        let exists = || {
            format!(
                "the project {path} exists already: call remote with no name. A person changes the name in the web app, in the tab Settings of the project"
            )
        };
        if owner.is_some() && name.is_some() {
            return Ok(Err(exists()));
        }
        // A refused address uses no token, and a call over the limit makes no project.
        if let Err(reason) =
            limits::count_token(server, &server.store.settings.now(), person).await?
        {
            return Ok(Err(reason));
        }
        if owner.is_none() {
            let maker = match member.allow(Right::MakeProject) {
                Ok(maker) => maker,
                Err(why) => return Ok(Err(format!("remote refused: {why}"))),
            };
            // Two calls can ask for the same address at the same time: one makes the project.
            let new_name = name.as_deref().unwrap_or(address.as_str());
            let made =
                server.create_project(&org.id, &address, new_name, maker.through_agent()).await?;
            if name.is_some() && !made {
                return Ok(Err(exists()));
            }
        }
        let project = match self.readable(person, &path).await? {
            Ok(project) => project,
            Err(reason) => return Ok(Err(reason)),
        };
        let token = server.git_token(&allowed, &project).await?;
        let app = &server.config.app_url.url;
        let url = remote(app, &project);
        let empty = server.store.drafts(&project.id).await?.is_empty();
        let header = header_setting(app, &project.org.to_string());
        let authorization = double_quote(&format!("Authorization: Bearer {token}"));
        // A person has no name here: git needs one, so it gets the email.
        let email = double_quote(&person.email);
        let mut text = format!(
            "Git URL: {url}\n\
             Clone it with the write token in the Authorization header for the git paths of {} only (the token works for one hour):\n\
             git clone -c {header}={authorization} -c user.name={email} -c user.email={email} {url}\n",
            org.name
        );
        if empty {
            write!(
                text,
                "Or, when a folder has the source and no git repository (for example a folder that aula install made), run these commands in it, with the branch of the draft as <branch>:\n\
                 git init -b <branch>\n\
                 git remote add origin {url}\n\
                 git config {header} {authorization}\n\
                 git config user.name {email}\n\
                 git config user.email {email}\n\
                 git add .\n\
                 git commit -m \"<the name of the draft>\"\n\
                 git push origin <branch>\n"
            )?;
        }
        write!(
            text,
            "Work on a draft (git switch -c <person>-<what>-<MMDD>, for example lucas-video-01-edit-1219) and push it.\n\
             In aula.json of the project, set \"cloud\": \"{app}\": aula then downloads its files from this app."
        )?;
        Ok(Ok(text))
    }
}

const fn state_name(state: RunState) -> &'static str {
    match state {
        RunState::Queued => "queued",
        RunState::Running => "running",
        RunState::Passed => "passed",
        RunState::Failed => "failed",
        RunState::Stopped => "stopped",
    }
}

/// The most lines of the log that the tool `run` gives.
const LINES_OF_RUN: usize = 100;

/// The most errors of an answer of the tool `errors`, and the most warnings of one of the tool `warnings`.
const FINDINGS_OF_PAGE: usize = 50;

/// The most issues of an answer of the tool `issues`.
const ISSUES_OF_PAGE: usize = 50;

/// The most comments of an answer of the tool `comments`.
const COMMENTS_OF_PAGE: usize = 50;

/// A value for the shell, inside double quotes.
fn double_quote(value: &str) -> String {
    let mut quoted = String::from('"');
    for c in value.chars() {
        if matches!(c, '\\' | '"' | '$' | '`') {
            quoted.push('\\');
        }
        quoted.push(c);
    }
    quoted.push('"');
    quoted
}

/// A time for a person: `45 s`, or `2 min 5 s`.
fn duration_text(seconds: i64) -> String {
    match (seconds / 60, seconds % 60) {
        (0, seconds) => format!("{seconds} s"),
        (minutes, seconds) => format!("{minutes} min {seconds} s"),
    }
}
