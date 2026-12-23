---
"@beff/aula-cli": patch
---

The server of aula-cloud saves the refresh token of the sign-in provider (for example Keycloak) for the web app too, in the new table `sign_ins`, and asks the provider one time each hour if the person still has access. The table `sessions` is deleted. The cookie of the web app, the tokens of an MCP client, the git tokens and the video links each point to a row of `sign_ins`, and one function, `renew`, checks them all. A person stays signed in until the person signs out, the provider refuses, or nobody uses the sign-in for 90 days. When the provider is down, the person sees "try again" and stays signed in. A person who is removed at the provider loses the access in one hour at most.
