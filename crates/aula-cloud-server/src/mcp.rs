//! The MCP server, `/mcp`: how an agent uses the app. It learns that from `mcp/*.txt` only: the
//! instructions, and the description of each tool. No tool publishes: a person does, in the web app.
//!
//! Each call stands alone: there is no session, and `oauth.rs` gives the person of its token.

use std::fmt::Write as _;
use std::io;
use std::sync::Arc;

use aula_git_server::{DraftState, RepositoryId};
use aula_site::catalog;
use axum::http::request::Parts;
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Implementation,
    ListToolsResult, PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool,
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
use crate::pages::drafts::draft_href;
use crate::pages::view::reading;
use crate::records::name_of;
use crate::server::Server;

const REPOSITORY_RULE: &str =
    "An ID has 1 to 63 letters, digits, - and _, and starts with a letter or a digit";

/// The service of `/mcp`.
pub fn service(server: Arc<Server>) -> StreamableHttpService<Tools, NeverSessionManager> {
    let config = StreamableHttpServerConfig::default()
        .with_legacy_session_mode(false)
        .with_allowed_hosts([server.settings.app.host.clone()]);
    let tools = Tools { server };
    StreamableHttpService::new(move || Ok(tools.clone()), Arc::default(), config)
}

/// The tools of an install.
#[derive(Clone)]
pub struct Tools {
    server: Arc<Server>,
}

/// The text of a tool, or why it refuses the call. The agent reads the two.
type Answer = Result<Result<String, String>, Failure>;

#[derive(Deserialize)]
struct RemoteInput {
    repository: String,
    name: Option<String>,
}

#[derive(Deserialize)]
struct RetryInput {
    build: String,
}

impl ServerHandler for Tools {
    fn get_info(&self) -> ServerConfig {
        let settings = &self.server.settings;
        let instructions = include_str!("mcp/instructions.txt")
            .trim_end()
            .replace("{app}", &settings.app.url)
            .replace("{language}", &settings.language);
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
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
                "List the narrator ids, providers, names, descriptions and languages available on this install.",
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
        ]))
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
        let answer = match &*call.name {
            "voices" => self.voices(),
            "list" => self.list().await,
            "remote" => match read(input) {
                Ok(input) => self.remote(person, input).await,
                Err(reason) => Ok(Err(reason)),
            },
            // The builds, and with them this tool, are not in this server yet (#2535).
            "retry" => Ok(Err(read(input).map_or_else(
                |reason| reason,
                |RetryInput { build }| format!("retry refused: there is no build {}", build.trim()),
            ))),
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
            Ok(message) => CallToolResult::success(text(message)),
            Err(reason) => CallToolResult::error(text(reason)),
        }
        .into())
    }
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
    /// The voices of the language of the install. All are local: the cloud voices need a provider
    /// (#2563).
    fn voices(&self) -> Answer {
        #[derive(Serialize)]
        struct Offered<'a> {
            id: &'a str,
            name: &'a str,
            description: &'a str,
            languages: [&'a str; 1],
            provider: &'a str,
        }
        let language = &self.server.settings.language;
        let voices: Vec<_> = catalog::local_voices(language)
            .map(|voice| Offered {
                id: voice.id,
                name: voice.name,
                description: voice.description,
                languages: [language],
                provider: "local",
            })
            .collect();
        Ok(Ok(serde_json::to_string(&voices)?))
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
            let drafts = server.draft_names(id.as_str()).await?;
            let Some((versions, heads)) = reading(|| {
                let Some(repository) = server.repositories.read(id)? else { return Ok(None) };
                let refs = repository.refs()?;
                let versions = repository.versions(&refs)?;
                let heads: Vec<_> = refs
                    .branches()
                    .map(|(branch, commit)| {
                        let state = match branch {
                            "main" => DraftState::Open,
                            draft => refs.state(&versions, draft, commit),
                        };
                        (branch.to_owned(), commit.clone(), state)
                    })
                    .collect();
                io::Result::Ok(Some((versions, heads)))
            })?
            else {
                continue;
            };
            let latest = versions.first().map_or_else(
                || "no version yet".to_owned(),
                |latest| format!("version {}, \"{}\"", latest.number, latest.title),
            );
            lines.push(format!("{} ({id}): {latest}", name_of(&names, id.as_str())));
            for (branch, commit, _) in
                heads.iter().filter(|(_, _, state)| *state == DraftState::Open)
            {
                // The builds are not in this server yet (#2535).
                if branch == "main" {
                    lines.push(format!("  main @{commit}: not built"));
                    continue;
                }
                let name = name_of(&drafts, branch);
                let page = draft_href(id.as_str(), branch);
                lines.push(format!("  {name} ({branch}) @{commit}: not built"));
                lines.push(format!("    draft page: {}{page}", server.settings.app.url));
            }
            let ended = heads.iter().filter(|(_, _, state)| *state != DraftState::Open).count();
            if ended > 0 {
                let drafts = if ended == 1 { "draft" } else { "drafts" };
                lines.push(format!("  {ended} {drafts} published or closed"));
            }
        }
        Ok(Ok(lines.join("\n")))
    }

    /// The git URL and the clone command of a repository. The first call makes it.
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
        if let Some(name) = name {
            let id = id.as_str();
            sqlx::query!(
                "INSERT INTO repository_names (repository, name) VALUES (?, ?)
                   ON CONFLICT (repository) DO UPDATE SET name = excluded.name",
                id,
                name,
            )
            .execute(&server.database)
            .await?;
        }
        let token = server.git_token(&id, &person.user).await?;
        let app = &server.settings.app.url;
        let url = format!("{app}/git/{id}.git");
        let header = format!("http.{app}/git/.extraHeader");
        let mut text = format!(
            "Git URL: {url}\n\
             Clone it with the write token in the Authorization header for the app's /git/ paths only (the token works for one hour):\n\
             git clone -c {header}={} -c user.name={} -c user.email={} {url}\n",
            double_quote(&format!("Authorization: Bearer {token}")),
            double_quote(&person.name),
            double_quote(&person.user),
        );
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

/// A name as one line.
fn clean_name(text: &str) -> String {
    text.split(['\r', '\n'])
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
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
