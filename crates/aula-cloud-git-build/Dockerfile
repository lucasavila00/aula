# The image of the git + build server of aula-cloud, for Linux x64. `pnpm build:cloud-images` builds the server first, and
# gives it as the build context: this file compiles nothing.
FROM alpine:3.23@sha256:469c9ea410b9215eaee7976ba6c0639039b444be8e5d638f7abbada189971eb2
# The server runs /usr/bin/git, which starts /usr/bin/ssh for a copy on GitHub or GitLab. /usr/bin/ssh-keygen makes
# the key of a copy, and `aula export-cloud` runs /usr/bin/ffmpeg. tini is the first process: it ends the git processes that have no parent.
RUN apk add --no-cache ca-certificates ffmpeg~8.0 git~2.52 openssh-client-default~10.2 openssh-keygen~10.2 tini~0.19 \
  && adduser -D -H -u 1000 aula \
  && install -d -o aula -g aula /data /builds
COPY aula-cloud-git-build /opt/aula-cloud/
# GitHub links the package of the image to this repository.
LABEL org.opencontainers.image.source=https://github.com/lucasavila00/aula
USER 1000:1000
EXPOSE 8080
ENTRYPOINT ["/sbin/tini", "--", "/opt/aula-cloud/aula-cloud-git-build", "/etc/aula-cloud/aula-cloud-git-build.jsonc"]
