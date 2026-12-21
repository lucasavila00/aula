# ADR 27: Until aula v1, an install of aula-cloud is disposable

Change stored formats in place. If a release breaks an install, reset the install and deploy again. This includes the Worker, D1, R2 and the repositories in Cloudflare Artifacts.

During pre-v1 development the cost of maintaining migrations exceeds the value of the test data. This policy applies to the install. The shared [asset host](38-asset-host.md) is independent.
