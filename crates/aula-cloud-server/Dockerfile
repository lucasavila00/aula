# The image of aula-cloud, for Linux x64. `pnpm build:cloud-image` builds the server and the web app
# first, and gives them as the build context: this file compiles nothing.
FROM alpine:3.23@sha256:469c9ea410b9215eaee7976ba6c0639039b444be8e5d638f7abbada189971eb2
# The server runs /usr/bin/git. tini is the first process: it ends the git processes that have no parent.
RUN apk add --no-cache ca-certificates git~2.52 tini~0.19 \
  && adduser -D -H -u 1000 aula \
  && install -d -o aula -g aula /data /builds
COPY aula-cloud-server app.json /opt/aula-cloud/
COPY app /opt/aula-cloud/app
COPY licenses /opt/aula-cloud/licenses
# GitHub links the package of the image to this repository.
LABEL org.opencontainers.image.source=https://github.com/lucasavila00/aula
USER 1000:1000
EXPOSE 8787
ENTRYPOINT ["/sbin/tini", "--", "/opt/aula-cloud/aula-cloud-server", "/etc/aula-cloud/aula-cloud.jsonc"]
