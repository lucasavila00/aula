//! The contract as one TypeScript file.

use std::collections::BTreeMap;

use aula_cloud_rules::{InstallSetting, Role};
use aula_contract::typescript::using_contract;
use aula_inertia::typescript::Declaration;

use crate::routes::{declare_actions, declare_pages};
use crate::{
    AddMemberErrors, EMBED_HEADERS, InstallSettingsErrors, KnownEmails, NameErrors, RunLog, Shown,
    TextErrors, Watched, write_components,
};

/// The TypeScript file: the types, their parsers, and the declaration of the web app.
#[must_use]
pub fn typescript() -> String {
    let mut app = Declaration::new(using_contract("aula-cloud-contract"));
    app.table("components", write_components);
    app.table("pages", declare_pages);
    app.table("actions", declare_actions);
    // The view of the cards trusts the answer of `show`.
    app.file().add::<Shown>();
    app.parser::<Watched>("watchedParser", "The parser of the answer of the tool `watch`.");
    app.parser::<RunLog>("runLogParser", "The parser of the lines of the log of a build.");
    app.parser::<NameErrors>(
        "nameErrorsParser",
        "The parser of the errors of a form with a name and an address.",
    );
    app.parser::<KnownEmails>(
        "knownEmailsParser",
        "The parser of the emails that an organization can add.",
    );
    app.parser::<AddMemberErrors>(
        "addMemberErrorsParser",
        "The parser of the errors of a new member.",
    );
    app.parser::<TextErrors>(
        "textErrorsParser",
        "The parser of the errors of a form with one text.",
    );
    app.parser::<InstallSettingsErrors>(
        "installSettingsErrorsParser",
        "The parser of the errors of the form of the page Settings of the Install Admin Panel.",
    );
    let labels: BTreeMap<_, _> =
        InstallSetting::ALL.into_iter().map(|setting| (setting, setting.label())).collect();
    app.file().constant(
        "INSTALL_SETTING_LABELS",
        "The name that people read of each setting of the install.",
        &labels,
    );
    let roles = [Role::Reader, Role::Writer, Role::Admin, Role::Owner];
    let rights: BTreeMap<_, _> = roles.into_iter().map(|role| (role, role.rights())).collect();
    app.file().constant("ROLE_RIGHTS", "The rights of each role.", &rights);
    app.file().constant(
        "EMBED_HEADERS",
        "The headers of the embed page, each with its name and its value.",
        &EMBED_HEADERS,
    );
    app.text("import parse from \"../../generated/parser.js\";\n")
}
