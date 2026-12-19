---
"@beff/aula-cloud": patch
---

The MCP tool `remote` gives a plain git URL and a `git clone -c http.<APP_URL>/git/.extraHeader="Authorization: Bearer <token>" <URL>` command. The write token is in the `Authorization` header for the app's `/git/` paths only and not in the URL, so tools that read the URL of the remote (for example `npm init`) do not copy the token into a file. When Artifacts refuses the token (401), git prints a message that names the repository and the `git config` command that sets the new token from `remote`.
