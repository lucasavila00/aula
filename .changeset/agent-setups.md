---
"@beff/aula-cli": patch
---

aula-cloud: **Connect your agent** has a tab for a member of a team of Claude, who only signs in: the owner of the team adds the connector one time. The new setting `agentSetups` of `aula-cloud-bff.jsonc` says which steps an install shows: `"claude"`, `"claudeTeam"` or the two. It is required: add `"agentSetups": ["claude"]` to keep the steps of today.
