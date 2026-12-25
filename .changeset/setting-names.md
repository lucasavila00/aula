---
"@beff/aula-cli": patch
---

aula-cloud: the name of each setting says what its value is: a URL ends with `Url`, a folder with `Folder` and a name with `Name`. A server does not start with an old name.

| Old name | New name |
| --- | --- |
| `app` | `appUrl` |
| `language` | `videoLanguage` |
| `database` | `databaseUrl` |
| `s3.endpoint` | `s3.endpointUrl` |
| `s3.bucket` | `s3.bucketName` |
| `issuer` | `oidcIssuerUrl` |
| `clientId` | `oidcClientId` |
| `gitBuild` | `gitBuildUrl` |
| `limits.tokensPerPersonPerHour` | `limits.gitTokensPerPersonPerHour` |
| `limits.toolCallsPerPersonPerHour` | `limits.mcpToolCallsPerPersonPerHour` |
| `data` | `dataFolder` |
| `builds` | `buildsFolder` |
| `speech` | `speechServerUrl` |
