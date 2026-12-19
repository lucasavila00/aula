---
"@beff/aula-cli": minor
"@beff/aula-player": minor
"@beff/aula-cloud": minor
---

aula-cloud has pages for the **Builds** and the **Deployments** of every repository, with tabs on
the front page and on each repository page. A build shows its state, the step that failed, its
errors, its videos and its deployment; a deployment shows the commit that became `main`, who
published it, how and when, its published links and its build. The Builds pages need a writer;
the Deployments pages are open to a reader. The records of the builds and the deployments are in
two new D1 tables: this release needs a new install (ADR 27).

Every page of aula-cloud and every video page has one top bar: the name of the app, the
breadcrumbs and the signed-in user. The web app and the player draw the same `TopBar` from the new
private package `aula-ui`. A host marks its pages with `<meta name="aula-host">` and answers the
description of the bar; the player downloads it once and adds the title of the video as the last
breadcrumb. A page without the element has no bar, and a framed player has none either. The
breadcrumbs of a video page go back to the repository, the branch, the build and its deployment,
and a reader sees only the pages that a reader can open.
