---
"@beff/aula-cli": patch
---

aula-cloud: the state of a sign-in that is not complete moves from the database to encrypted values. The registration of an MCP client is in its client id, which is in the URL. The request of the client is in the form of the consent page, then in a cookie. The tables `oauth_clients` and `oauth_requests` are deleted. The server keeps the settings and the keys of the sign-in provider in memory for 5 minutes.
