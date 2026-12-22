// The web app of aula-cloud, declared once (aula-inertia): each page component and the parser of
// its props, each page path and the component that it shows, and each action path and the parser
// of its body. The server has the same pages and actions, and the browser renders it (`resolve`). Each
// link, each action call, each handler type and each run-time check comes from it.

import { defineApp } from "aula-inertia";

import { Parsers } from "./parsers.ts";

export const cloudApp = defineApp({
  components: {
    Authorize: Parsers.AuthorizeProps,
    Videos: Parsers.VideosProps,
    Repository: Parsers.RepositoryProps,
    Code: Parsers.CodeProps,
    Branches: Parsers.BranchesProps,
    Branch: Parsers.BranchProps,
    Commits: Parsers.CommitsProps,
    Commit: Parsers.CommitProps,
    Builds: Parsers.BuildsProps,
    RepositoryBuilds: Parsers.RepositoryBuildsProps,
    Deployments: Parsers.DeploymentsProps,
    RepositoryDeployments: Parsers.RepositoryDeploymentsProps,
    Build: Parsers.BuildProps,
    History: Parsers.HistoryProps,
    Version: Parsers.VersionProps,
    Video: Parsers.VideoProps,
    VideoDiff: Parsers.VideoDiffProps,
    Error: Parsers.ErrorProps,
  },
  pages: {
    "/": { component: "Videos" },
    "/projects/{repository}": { component: "Repository" },
    "/projects/{repository}/drafts": { component: "Branches" },
    "/projects/{repository}/drafts/{...branch}": { component: "Branch", search: Parsers.ViewSearch },
    "/projects/{repository}/changes/{video}/{...branch}": { component: "VideoDiff" },
    "/projects/{repository}/commits/{...branch}": { component: "Commits", search: Parsers.CommitsSearch },
    "/projects/{repository}/commit/{commit}": { component: "Commit" },
    "/projects/{repository}/history": { component: "History" },
    "/projects/{repository}/history/{version}": {
      component: "Version",
      params: Parsers.VersionParams,
      search: Parsers.ViewSearch,
    },
    "/projects/{repository}/history/{version}/changes/{video}": {
      component: "VideoDiff",
      params: Parsers.VersionVideoParams,
    },
    "/projects/{repository}/tree": { component: "Code", search: Parsers.CodeSearch },
    "/projects/{repository}/tree/{...path}": { component: "Code", search: Parsers.CodeSearch },
    "/projects/{repository}/blob/{...path}": { component: "Code" },
    "/projects/{repository}/builds": { component: "RepositoryBuilds", search: Parsers.BuildsSearch },
    "/projects/{repository}/deployments": { component: "RepositoryDeployments", search: Parsers.BuildsSearch },
    "/builds": { component: "Builds", search: Parsers.BuildsSearch },
    "/deployments": { component: "Deployments", search: Parsers.BuildsSearch },
    "/projects/{repository}/builds/{commit}/{n}": { component: "Build", params: Parsers.BuildParams },
    "/r/{...link}": { component: "Video", search: Parsers.VideoSearch },
  },
  actions: {
    "/actions/project/create": Parsers.CreateProject,
    "/actions/project/rename": Parsers.RenameProject,
    "/actions/project/archive": Parsers.ArchiveProject,
    "/actions/draft/rename": Parsers.RenameDraft,
    "/actions/draft/publish": Parsers.PublishDraft,
    "/actions/draft/close": Parsers.CloseDraft,
    "/actions/build/retry": Parsers.RetryBuild,
    "/actions/code-mode": Parsers.SetCodeMode,
    "/actions/sign-out": Parsers.SignOut,
  },
});

/** The declaration of the web app: the type parameter of its links, actions and capability. */
export type CloudDecl = typeof cloudApp.decl;
