//! The MCP server, `/mcp`: how an agent uses the app. It learns that from `mcp/*.txt` only: the
//! instructions, and the description of each tool. No tool publishes: a person does, in the web app.
//!
//! Each call stands alone: there is no session, and `oauth.rs` gives the person of its token.

use std::cmp::Reverse;
use std::fmt::Write as _;
use std::sync::Arc;

use aula_cloud_build::Finding;
use aula_cloud_contract::{BuildState, BuildStep, ChangeState};
use aula_git_server::{DraftState, RepositoryId, Version};
use aula_site::catalog;
use axum::http::request::Parts;
use chrono::{DateTime, Utc};
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Implementation,
    ListResourcesResult, ListToolsResult, MetaObject, PaginatedRequestParams,
    ReadResourceRequestParams, ReadResourceResponse, ReadResourceResult, Resource,
    ResourceContents, ServerCapabilities, ServerConfig, Tool,
};
use rmcp::service::RequestContext;
use rmcp::transport::streamable_http_server::session::never::NeverSessionManager;
use rmcp::transport::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{ErrorData, RoleServer, ServerHandler};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use crate::answer::Failure;
use crate::oauth::Person;
use crate::pages::changes::plural;
use crate::pages::drafts::draft_href;
use crate::pages::view::{Project, is_behind, reading};
use crate::records::{Build, clean_name, current, name_of};
use crate::server::Server;
use crate::stored::{BuildResult, End};
use crate::{builds, card};

const REPOSITORY_RULE: &str =
    "An ID has 1 to 63 letters, digits, - and _, and starts with a letter or a digit";

/// The service of `/mcp`.
pub fn service(server: Arc<Server>) -> StreamableHttpService<Tools, NeverSessionManager> {
    let app = &server.settings.app.root;
    // `rmcp` lets an origin with no port match each port.
    let port = app.port_or_known_default().unwrap_or_default();
    let config = StreamableHttpServerConfig::default()
        .with_legacy_session_mode(false)
        .with_allowed_hosts([server.settings.app.host.clone()])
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
const CARD_URI: &str = "ui://aula-cloud/videos.html";
const CARD_TYPE: &str = "text/html;profile=mcp-app";

/// The tools of an install.
#[derive(Clone)]
pub struct Tools {
    server: Arc<Server>,
}

/// The text of a tool, or why it refuses the call. The agent reads the two.
type Answer<T = String> = Result<Result<T, String>, Failure>;

#[derive(Deserialize)]
struct RemoteInput {
    repository: String,
    name: Option<String>,
}

#[derive(Deserialize)]
struct ShowInput {
    links: Vec<String>,
}

#[derive(Deserialize)]
struct WatchInput {
    link: String,
}

#[derive(Deserialize)]
struct RetryInput {
    build: String,
}

#[derive(Deserialize)]
struct WarningsInput {
    build: String,
    video: Option<String>,
    rule: Option<String>,
    page: Option<usize>,
}

impl ServerHandler for Tools {
    fn get_info(&self) -> ServerConfig {
        let settings = &self.server.settings;
        let instructions = include_str!("mcp/instructions.txt")
            .trim_end()
            .replace("{app}", &settings.app.url)
            .replace("{language}", &settings.language);
        ServerConfig::new(ServerCapabilities::builder().enable_tools().enable_resources().build())
            .with_server_info(Implementation::new("aula-cloud", "1.0.0"))
            .with_instructions(instructions)
    }

    async fn list_tools(
        &self,
        _: Option<PaginatedRequestParams>,
        _: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        let text = |description: &str| json!({ "type": "string", "description": description });
        let name = "The name that people read, for a new repository only, for example Finance course. With no name, the name is the id.";
        let repository = "The repository: its id, as list gives it, or a new id.";
        Ok(ListToolsResult::with_all_items(vec![
            tool(
                "voices",
                "List the voices that this install prepares: the id, the name, the description and the languages of each. A video names them in theme.narration.narrator and preNarrators.",
                json!({}),
                &[],
            ),
            tool("list", include_str!("mcp/list.txt"), json!({}), &[]),
            tool(
                "remote",
                include_str!("mcp/remote.txt"),
                json!({ "repository": text(repository), "name": text(name) }),
                &["repository"],
            ),
            tool(
                "retry",
                include_str!("mcp/retry.txt"),
                json!({ "build": text("The build id from list.") }),
                &["build"],
            ),
            tool(
                "warnings",
                include_str!("mcp/warnings.txt"),
                json!({
                    "build": text("The build id from list."),
                    "video": text("Only the warnings of this video, by its id."),
                    "rule": text("Only the warnings of this rule."),
                    "page": {
                        "type": "integer",
                        "minimum": 1,
                        "description": "The page, from 1. With no page, page 1.",
                    },
                }),
                &["build"],
            ),
            tool(
                "show",
                include_str!("mcp/show.txt"),
                json!({ "links": {
                    "type": "array",
                    "items": { "type": "string" },
                    "minItems": 1,
                    "maxItems": card::MOST,
                    "description": "The links of the videos, as list gave them.",
                } }),
                &["links"],
            )
            .with_meta(meta(json!({ "ui": { "resourceUri": CARD_URI } }))),
            // Only a card calls it: the model never sees its token.
            tool(
                "watch",
                "Gives the URL of the files of the video of a link, with a token of one hour, and the URL of its player; or says that the build of the link is loading or failed. Only the card of show calls it, on a click on Play.",
                json!({ "link": text("The link of the video, as the card shows it.") }),
                &["link"],
            )
            .with_meta(meta(json!({ "ui": { "resourceUri": CARD_URI, "visibility": ["app"] } }))),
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
        let Server { web_app, settings, .. } = &*self.server;
        // A card loads the player and the video from the media origin only.
        let media = [&settings.media.url];
        let csp = json!({ "resourceDomains": media, "connectDomains": media });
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
        let input = call.arguments.unwrap_or_default();
        let mut data = None;
        let answer = match &*call.name {
            "voices" => self.voices(),
            "list" => self.list().await,
            "remote" => match read(input) {
                Ok(input) => self.remote(person, input).await,
                Err(reason) => Ok(Err(reason)),
            },
            "retry" => match read(input) {
                Ok(input) => self.retry(person, input).await,
                Err(reason) => Ok(Err(reason)),
            },
            "warnings" => match read(input) {
                Ok(input) => self.warnings(input).await,
                Err(reason) => Ok(Err(reason)),
            },
            "show" => match read::<ShowInput>(input) {
                Ok(input) => keep(card::show(&self.server, &input.links).await, "show", &mut data),
                Err(reason) => Ok(Err(reason)),
            },
            "watch" => match read::<WatchInput>(input) {
                Ok(input) => keep(card::watch(&self.server, &input.link).await, "watch", &mut data),
                Err(reason) => Ok(Err(reason)),
            },
            other => {
                return Err(ErrorData::invalid_params(format!("Tool {other} not found"), None));
            }
        };
        let answer = answer.map_err(|failure| {
            eprintln!("aula-cloud error: the tool {}: {failure}", call.name);
            ErrorData::internal_error("aula-cloud failed: its log has the error", None)
        })?;
        let text = |text: String| vec![ContentBlock::text(text)];
        Ok(match answer {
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

/// The text of a tool of the cards. Its data goes to `data`.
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

fn tool(name: &'static str, description: &'static str, fields: Value, required: &[&str]) -> Tool {
    let schema = [("type", json!("object")), ("properties", fields), ("required", json!(required))];
    let schema: Map<_, _> =
        schema.into_iter().map(|(name, value)| (name.to_owned(), value)).collect();
    Tool::new(name, description.trim_end(), schema)
}

fn read<T: DeserializeOwned>(input: Map<String, Value>) -> Result<T, String> {
    serde_json::from_value(input.into()).map_err(|error| format!("Input validation error: {error}"))
}

impl Tools {
    /// The voices that the install prepares.
    fn voices(&self) -> Answer {
        #[derive(Serialize)]
        struct Offered<'a> {
            id: &'a str,
            name: &'a str,
            description: &'a str,
            languages: [&'a str; 1],
        }
        let language = &*self.server.settings.language;
        let voices = catalog::prepared_voices(language).map(|voice| Offered {
            id: voice.id,
            name: voice.name,
            description: voice.description,
            languages: [language],
        });
        Ok(Ok(serde_json::to_string(&voices.collect::<Vec<_>>())?))
    }

    /// Each repository with its newest version, `main` and its open drafts.
    async fn list(&self) -> Answer {
        let server = &self.server;
        let archived = server.archived().await?;
        let names = server.repository_names().await?;
        let mut ids = reading(|| server.repositories.ids())?;
        ids.retain(|id| !archived.contains(id.as_str()));
        if ids.is_empty() {
            let none = "The app keeps no repository yet. Call remote with a new repository id to make one.";
            return Ok(Ok(none.to_owned()));
        }
        let mut lines = Vec::new();
        for id in &ids {
            let name = name_of(&names, id.as_str());
            let Some(project) = server.project(id, name)? else { continue };
            let versions = project.versions()?;
            let drafts = server.draft_names(id.as_str()).await?;
            let latest = versions.first().map_or_else(
                || "no version yet".to_owned(),
                |latest| format!("version {}, \"{}\"", latest.number, latest.title),
            );
            lines.push(format!("{} ({id}): {latest}", project.name));
            let mut ended = 0;
            for (branch, commit) in project.refs.branches() {
                if branch == "main" {
                    let state = self.commit(&project, &versions, commit.as_str(), false).await?;
                    lines.push(format!("  main @{commit}: {state}"));
                    continue;
                }
                if reading(|| project.refs.state(&versions, branch, commit)) != DraftState::Open {
                    ended += 1;
                    continue;
                }
                let state = self.commit(&project, &versions, commit.as_str(), true).await?;
                lines.push(format!("  {} ({branch}) @{commit}: {state}", name_of(&drafts, branch)));
                let page = draft_href(id.as_str(), branch);
                lines.push(format!("    draft page: {}{page}", server.settings.app.url));
            }
            if ended > 0 {
                lines.push(format!("  {} published or closed", plural(ended, "draft", "drafts")));
            }
        }
        Ok(Ok(lines.join("\n")))
    }

    /// What `list` says of a commit: the links of its current build, or else the state of its newest
    /// build, then a line for each other build.
    async fn commit(
        &self,
        project: &Project,
        versions: &[Version],
        commit: &str,
        draft: bool,
    ) -> Result<String, Failure> {
        let server = &self.server;
        let builds = server.builds_of(&project.id, commit).await?;
        let Some(shown) = current(&builds).or_else(|| builds.first()) else {
            return Ok("not built".to_owned());
        };
        let id = &shown.id;
        let result = server.result(shown)?;
        let steps = result.as_ref().map(|result| step_line(&result.steps)).unwrap_or_default();
        let mut text = if shown.is_active() {
            building(shown)
        } else if let Some(BuildResult { end: End::Passed { videos, .. }, .. }) = &result {
            let of = draft.then_some(commit);
            let links = videos.iter().map(|video| server.video_link(&project.id, of, video));
            let mut text = format!("{} ({id})", links.collect::<Vec<_>>().join(" "));
            if let Some(site) = server.site(shown)?.filter(|site| is_behind(server, site)) {
                let app = &server.web_app.version;
                write!(text, "\n    aula {} (the app is on {app})", site.aula)?;
            }
            if draft
                && let Some(changes) =
                    server.changes(project, versions, commit, None, |_| None).await?
            {
                let changed = |state| state != ChangeState::Same;
                let videos = changes.videos.iter().filter(|video| changed(video.state)).count();
                let chapters = changes.videos.iter().flat_map(|video| &video.chapters);
                let chapters = chapters.filter(|chapter| changed(chapter.state)).count();
                write!(
                    text,
                    "\n    changes {}, {} · base {}",
                    plural(videos, "video", "videos"),
                    plural(chapters, "chapter", "chapters"),
                    changes.base.as_deref().unwrap_or("none"),
                )?;
            }
            text + &steps + &warnings_line(result.as_ref(), draft)
        } else {
            let state = match shown.state {
                BuildState::Refused => "the build was refused".to_owned(),
                BuildState::Stopped => format!("the build stopped: retry the build {id}"),
                _ => "the build failed".to_owned(),
            };
            let at = shown.step.as_ref().map(|step| format!(" at {step}")).unwrap_or_default();
            let errors = errors_of(shown, result.as_ref()).replace('\n', "\n    ");
            let warnings = warnings_line(result.as_ref(), draft);
            format!("{state} ({id}){at}{steps}\n    {errors}{warnings}")
        };
        for other in builds.iter().filter(|other| other.id != *id) {
            let state = if other.is_active() { building(other) } else { state_name(other) };
            let error = other.error.as_ref().filter(|error| !error.is_empty());
            let error = error.map(|error| format!(": {error}")).unwrap_or_default();
            write!(text, "\n    build {} {state}{error} ({})", other.n, other.id)?;
        }
        Ok(text)
    }

    /// Runs a new build of the commit of a build to its end.
    async fn retry(&self, person: &Person, input: RetryInput) -> Answer {
        let server = &self.server;
        let id = match builds::retry(server, input.build.trim(), person.user.clone()).await? {
            Ok(id) => id,
            Err(reason) => return Ok(Err(format!("retry refused: {reason}"))),
        };
        let build = builds::ended(server, &id).await?;
        let result = server.result(&build)?;
        let of = format!("build {} of {}@{}", build.n, build.repository, build.commit);
        if let Some(BuildResult { end: End::Passed { videos, .. }, .. }) = &result {
            let mut lines = vec![format!("{of} passed ({id})")];
            let commit = Some(&*build.commit);
            lines.extend(videos.iter().map(|id| server.video_link(&build.repository, commit, id)));
            return Ok(Ok(
                lines.join("\n") + &warnings_line(result.as_ref(), build.branch != "main")
            ));
        }
        let why = match build.state {
            BuildState::Refused => "was refused",
            BuildState::Stopped => "stopped",
            _ => "failed",
        };
        let errors = errors_of(&build, result.as_ref());
        let warnings = warnings_line(result.as_ref(), build.branch != "main");
        Ok(Err(format!("retry failed: {of} {why} ({id})\n{errors}{warnings}")
            .trim_end()
            .to_owned()))
    }

    /// A page of the warnings of a build.
    async fn warnings(&self, input: WarningsInput) -> Answer {
        let build = match builds::known(&self.server, input.build.trim()).await? {
            Ok(build) => build,
            Err(reason) => return Ok(Err(format!("warnings refused: {reason}"))),
        };
        let id = &build.id;
        if build.is_active() {
            return Ok(Ok(format!(
                "the build {id} has not ended: call list, and call warnings when it ends"
            )));
        }
        let Some(result) = self.server.result(&build)? else {
            return Ok(Ok(format!(
                "the build {id} has no result, so its warnings are not known: call retry with this build id"
            )));
        };
        if result.warnings.is_empty() {
            let errors = match result.end {
                End::Passed { .. } => "",
                _ => ", but it did not pass: list gives its errors",
            };
            return Ok(Ok(format!("the build {id} has no warnings{errors}")));
        }
        let page = warnings_page(id, &result.warnings, &input);
        Ok(page.map_err(|reason| format!("warnings refused: {reason}")))
    }

    /// The git URL and the clone command of a repository, and while it has no commit, the commands that
    /// push a folder that has the source. The first call makes the repository.
    async fn remote(&self, person: &Person, input: RemoteInput) -> Answer {
        let server = &self.server;
        let Some(id) = RepositoryId::parse(&input.repository) else {
            return Ok(Err(REPOSITORY_RULE.to_owned()));
        };
        if server.archived().await?.contains(id.as_str()) {
            return Ok(Err(format!("the repository {id} is archived")));
        }
        let name = input.name.as_deref().map(clean_name);
        if let Some(name) = &name {
            if name.is_empty() {
                let reason = "a repository needs a name: give one, or leave out name";
                return Ok(Err(reason.to_owned()));
            }
            if reading(|| server.repositories.read(&id))?.is_some() {
                return Ok(Err(format!(
                    "the repository {id} exists already: call remote with no name. A person renames it in the web app, with Rename in the menu of the project"
                )));
            }
        }
        reading(|| server.repositories.create(&id))?;
        let refs = reading(|| server.repositories.read(&id)?.map(|one| one.refs()).transpose())?;
        let empty = refs.is_none_or(|refs| refs.branches().next().is_none());
        if let Some(name) = name {
            server.name_repository(id.as_str(), &name).await?;
        }
        let token = server.git_token(&id, &person.user).await?;
        let app = &server.settings.app.url;
        let url = format!("{app}/git/{id}.git");
        let header = format!("http.{app}/git/.extraHeader");
        let authorization = double_quote(&format!("Authorization: Bearer {token}"));
        let (name, email) = (double_quote(&person.name), double_quote(&person.user));
        let mut text = format!(
            "Git URL: {url}\n\
             Clone it with the write token in the Authorization header for the app's /git/ paths only (the token works for one hour):\n\
             git clone -c {header}={authorization} -c user.name={name} -c user.email={email} {url}\n"
        );
        if empty {
            write!(
                text,
                "Or, when a folder has the source and no git repository (for example a folder that aula install made), run these commands in it, with the branch of the draft as <branch>:\n\
                 git init -b <branch>\n\
                 git remote add origin {url}\n\
                 git config {header} {authorization}\n\
                 git config user.name {name}\n\
                 git config user.email {email}\n\
                 git add .\n\
                 git commit -m \"<the name of the draft>\"\n\
                 git push origin <branch>\n"
            )?;
        }
        write!(
            text,
            "The clone command sets git user.name and user.email to the signed-in person. Each commit must have this email as its committer: a push with another committer email is refused before it changes the repository, and the refusal gives the command to amend it. The author may be another person or the agent.\n\
             Work on a draft (git switch -c <person>-<what>-<MMDD>, for example lucas-video-01-edit-1219) and push it. Push one draft at a time. A push to main is refused: when the video is ready, give the person the link of the draft page (list gives it), where they can publish it. Merge main into a draft, never rebase: a force push is refused.\n\
             When the token expires: call remote again, then run git config {header} \"Authorization: Bearer <the new token>\".\n\
             One token per clone: in a clone that already has a token, use git config (it replaces the token), not git -c (git then sends two tokens, and the app refuses the request).\n\
             In aula.json of the repository, set \"cloud\": \"{app}\": aula then downloads its files from this app."
        )?;
        Ok(Ok(text))
    }
}

/// What a build that is not ended does, and the seconds since its push.
fn building(build: &Build) -> String {
    let doing = match build.state {
        BuildState::Accepted => "not started",
        BuildState::Queued => "in the queue",
        _ => build.step.as_deref().unwrap_or("starting"),
    };
    let since = DateTime::parse_from_rfc3339(&build.created_at)
        .map_or(0, |at| Utc::now().signed_duration_since(at).num_seconds());
    format!("building: {doing}, {since} s")
}

fn state_name(build: &Build) -> String {
    let state = match build.state {
        BuildState::Passed => "passed",
        BuildState::Refused => "refused",
        BuildState::Stopped => "stopped",
        _ => "failed",
    };
    state.to_owned()
}

fn errors_of<'a>(build: &'a Build, result: Option<&'a BuildResult>) -> &'a str {
    let errors = result.and_then(|result| result.end.errors());
    errors.or(build.error.as_deref()).unwrap_or_default()
}

/// The number of the warnings of a build, below its other lines, and what to do with them.
fn warnings_line(result: Option<&BuildResult>, draft: bool) -> String {
    let count = result.map_or(0, |result| result.warnings.len());
    if count == 0 {
        return String::new();
    }
    let passed = result.is_some_and(|result| matches!(result.end, End::Passed { .. }));
    let them = if count == 1 { "it" } else { "them" };
    let (passed, then) = match (passed, draft) {
        (true, true) => ("passed with ", format!("correct {them}, and push again")),
        (true, false) => ("passed with ", format!("and correct {them} in a draft")),
        (false, _) => ("", format!("and correct {them} in the same push as the errors")),
    };
    let count = plural(count, "warning", "warnings");
    format!("\n    {passed}{count}: call warnings with this build id, {then}")
}

/// The warnings of a page of the tool `warnings`.
const WARNINGS_OF_PAGE: usize = 50;

/// The video of a warning, as the summary and the filter `video` name it.
fn video_of(warning: &Finding) -> &str {
    warning.video.as_deref().unwrap_or("the repository")
}

/// The rule of a warning, as the summary and the filter `rule` name it.
fn rule_of(warning: &Finding) -> &str {
    warning.rule.as_deref().unwrap_or("no rule")
}

/// How many warnings have each name, in the order of the first one of each.
fn counts<'a>(names: impl Iterator<Item = &'a str>) -> Vec<(&'a str, usize)> {
    let mut counts: Vec<(&str, usize)> = Vec::new();
    for name in names {
        match counts.iter_mut().find(|(known, _)| *known == name) {
            Some((_, count)) => *count += 1,
            None => counts.push((name, 1)),
        }
    }
    counts
}

/// Keeps the warnings whose `name_of` is `wanted`. When there is none, the names that exist.
fn keep_named(
    warnings: &mut Vec<&Finding>,
    kind: &str,
    wanted: Option<&str>,
    name_of: fn(&Finding) -> &str,
) -> Result<(), String> {
    let Some(wanted) = wanted else { return Ok(()) };
    let names = counts(warnings.iter().map(|warning| name_of(warning)));
    if !names.iter().any(|(name, _)| *name == wanted) {
        let names: Vec<_> = names.into_iter().map(|(name, _)| name).collect();
        return Err(format!(
            "have the {kind} \"{wanted}\". Each {kind} that they have: {}",
            names.join(", ")
        ));
    }
    warnings.retain(|warning| name_of(warning) == wanted);
    Ok(())
}

/// A page of the warnings of the build `id` that the filters keep. The first page starts with the number of
/// them for each video and rule.
fn warnings_page(id: &str, all: &[Finding], input: &WarningsInput) -> Result<String, String> {
    let (video, rule) = (input.video.as_deref(), input.rule.as_deref());
    let mut kept: Vec<&Finding> = all.iter().collect();
    if let Err(why) = keep_named(&mut kept, "video", video, video_of) {
        return Ok(format!("none of the warnings of {id} {why}"));
    }
    if let Err(why) = keep_named(&mut kept, "rule", rule, rule_of) {
        let of = video.map(|video| format!(" in the video \"{video}\"")).unwrap_or_default();
        return Ok(format!("none of the warnings of {id}{of} {why}"));
    }
    let (page, pages) = (input.page.unwrap_or(1), kept.len().div_ceil(WARNINGS_OF_PAGE));
    let Some(shown) = page.checked_sub(1).and_then(|at| kept.chunks(WARNINGS_OF_PAGE).nth(at))
    else {
        let pages = plural(pages, "page", "pages");
        return Err(format!("there is no page {page}: these warnings have {pages}"));
    };
    let mut filters = String::new();
    for (name, value) in [("video", video), ("rule", rule)] {
        filters += &value.map(|value| format!(", {name} \"{value}\"")).unwrap_or_default();
    }
    let mut lines = vec![format!("{} ({id}{filters})", plural(kept.len(), "warning", "warnings"))];
    if page == 1 {
        for (video, _) in counts(kept.iter().map(|warning| video_of(warning))) {
            let of_video = kept.iter().filter(|warning| video_of(warning) == video);
            let mut rules = counts(of_video.map(|warning| rule_of(warning)));
            rules.sort_by_key(|(_, count)| Reverse(*count));
            let rules: Vec<_> =
                rules.into_iter().map(|(rule, count)| format!("{rule} {count}")).collect();
            lines.push(format!("  {video}: {}", rules.join(", ")));
        }
    }
    let before = (page - 1) * WARNINGS_OF_PAGE;
    let (first, last) = (before + 1, before + shown.len());
    lines.push(format!("page {page} of {pages}, warnings {first} to {last}:"));
    lines.extend(shown.iter().map(|one| format!("  {}", one.to_string().replace('\n', "\n  "))));
    if page < pages {
        let next = page + 1;
        lines.push(format!("next: call warnings with page {next}, build \"{id}\"{filters}"));
    }
    Ok(lines.join("\n"))
}

/// The steps of a build on a line of their own: `npm ci 31 s · aula check 6 s (total 37 s)`.
fn step_line(steps: &[BuildStep]) -> String {
    if steps.is_empty() {
        return String::new();
    }
    let seconds = |ms: f64| format!("{:.0} s", ms / 1000.0);
    let each: Vec<_> =
        steps.iter().map(|one| format!("{} {}", one.step, seconds(one.ms))).collect();
    let total = seconds(steps.iter().map(|one| one.ms).sum());
    format!("\n    {} (total {total})", each.join(" · "))
}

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
