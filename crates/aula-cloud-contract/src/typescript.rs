//! The contract as one TypeScript file.

use std::any::TypeId;
use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;

use aula_cloud_rules::{InstallSetting, Role};
use ts_rs::TS;

use crate::routes::{declare_actions, declare_pages};
use crate::{
    AddMemberErrors, EMBED_HEADERS, InstallSettingsErrors, KnownEmails, NameErrors, RunLog, Shown,
    TextErrors, Watched, write_components,
};

/// The TypeScript file: the types, their parsers, and the declaration of the web app.
#[must_use]
pub fn typescript() -> String {
    let mut file = Declaration {
        types: aula_contract::typescript::File::using_contract(),
        checked: BTreeSet::new(),
        tables: String::new(),
    };
    file.table("components", write_components);
    file.table("pages", declare_pages);
    file.table("actions", declare_actions);
    // The view of the cards trusts the answer of `show`.
    file.types.add::<Shown>();
    let watched = file.parser::<Watched>();
    let run_log = file.parser::<RunLog>();
    let name_errors = file.parser::<NameErrors>();
    let known_emails = file.parser::<KnownEmails>();
    let add_member_errors = file.parser::<AddMemberErrors>();
    let text_errors = file.parser::<TextErrors>();
    let settings_errors = file.parser::<InstallSettingsErrors>();
    let labels: BTreeMap<_, _> =
        InstallSetting::ALL.into_iter().map(|setting| (setting, setting.label())).collect();
    file.types.constant(
        "INSTALL_SETTING_LABELS",
        "The name that people read of each setting of the install.",
        &labels,
    );
    let roles = [Role::Reader, Role::Writer, Role::Admin, Role::Owner];
    let rights: BTreeMap<_, _> = roles.into_iter().map(|role| (role, role.rights())).collect();
    file.types.constant("ROLE_RIGHTS", "The rights of each role.", &rights);
    file.types.constant(
        "EMBED_HEADERS",
        "The headers of the embed page, each with its name and its value.",
        &EMBED_HEADERS,
    );
    let checked: String =
        file.checked.iter().fold(String::new(), |all, name| all + &format!("  {name}: {name};\n"));
    format!(
        "{}\n\
         const parsers = parse.buildParsers<{{\n{checked}}}>();\n\n\
         /** The parser of the answer of the tool `watch`. */\n\
         export const watchedParser = {watched};\n\n\
         /** The parser of the lines of the log of a build. */\n\
         export const runLogParser = {run_log};\n\n\
         /** The parser of the errors of a form with a name and an address. */\n\
         export const nameErrorsParser = {name_errors};\n\n\
         /** The parser of the emails that an organization can add. */\n\
         export const knownEmailsParser = {known_emails};\n\n\
         /** The parser of the errors of a new member. */\n\
         export const addMemberErrorsParser = {add_member_errors};\n\n\
         /** The parser of the errors of a form with one text. */\n\
         export const textErrorsParser = {text_errors};\n\n\
         /** The parser of the errors of the form of the page Settings of the Install Admin Panel. */\n\
         export const installSettingsErrorsParser = {settings_errors};\n\n\
         /** The declaration of the web app: the props of each component, each page and each action. */\n\
         export const declaration = {{\n{}}} as const;\n",
        file.types
            .text("aula-cloud-contract", "import parse from \"../../generated/parser.js\";\n"),
        file.tables
    )
}

/// The parts of the file.
pub struct Declaration {
    types: aula_contract::typescript::File,
    /// The names of the types that need a parser.
    checked: BTreeSet<String>,
    tables: String,
}

impl Declaration {
    fn table(&mut self, name: &str, write: fn(&mut Self)) {
        let _ = writeln!(self.tables, "  {name}: {{");
        write(self);
        self.tables.push_str("  },\n");
    }

    /// The line of a component or of an action: the parser of its props or of its body.
    pub fn line<T: TS + 'static>(&mut self, name: &str) {
        let parser = self.parser::<T>();
        let _ = writeln!(self.tables, "    {name:?}: {parser},");
    }

    /// The line of an action.
    pub fn action<B: TS + 'static>(&mut self, path: &str) {
        self.line::<B>(path);
    }

    /// The line of a page. `()` is no path parameters, or no query.
    pub fn page<P: TS + 'static, S: TS + 'static>(&mut self, path: &str, component: &str) {
        let _ = write!(self.tables, "    {path:?}: {{ component: {component:?}");
        if TypeId::of::<P>() != TypeId::of::<()>() {
            let params = self.parser::<P>();
            let _ = write!(self.tables, ", params: {params}");
        }
        if TypeId::of::<S>() != TypeId::of::<()>() {
            let search = self.parser::<S>();
            let _ = write!(self.tables, ", search: {search}");
        }
        self.tables.push_str(" },\n");
    }

    /// The parser of a type.
    fn parser<T: TS + 'static>(&mut self) -> String {
        let name = self.types.add::<T>();
        let parser = format!("parsers.{name}");
        self.checked.insert(name);
        parser
    }
}
