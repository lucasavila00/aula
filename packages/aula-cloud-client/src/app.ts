// The web app of aula-cloud, declared once (`defineApp` of aula-inertia): each page component and the parser of
// its props, each page path and the component that it shows, and each action path and the parser
// of its body. The declaration comes from the Rust types of the server (crates/aula-cloud-contract).
// Each link, each action call and each check in the browser comes from it.

import { defineApp } from "aula-inertia";

import { declaration } from "./generated/contract.ts";

export const cloudApp = defineApp(declaration);

/** The declaration of the web app: the type parameter of its links, actions and capability. */
export type CloudDecl = typeof cloudApp.decl;
