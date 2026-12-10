# syntax=docker/dockerfile:1
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# The live Chatwoot app image plus flux-tls-front (embedded): TLS with post-quantum key
# exchange for desk.quip.network on the app's own node, without Flux's load balancer.
#
# A thin layer on the exact image Flux runs, used by the `rails` component only, so the Flux
# update is soft: a new repotag, ports 443/80 added, two token settings. A new component would
# force a hard redeploy, and that wipes Postgres. The front runs its own nginx on 443/80 and
# forwards to Puma on 127.0.0.1:3000. `sidekiq` keeps its current image; given this one
# without the tokens, it would start no front anyway. See flux-tls-front's README, "Inside an
# existing component".
#
# Rebuild this layer whenever the app image is rebuilt: bump APP_IMAGE to the new one.
#
# Build (amd64, like every Flux image), from an empty context:
#   BUILDX_BUILDER=default docker build --platform linux/amd64 --provenance=false --sbom=false \
#     -f images/app/front.dockerfile -t <registry>:<app tag>-front <empty dir>
ARG FRONT_IMAGE=registry.gitlab.com/quip-infra/flux-tls-front:headers-a4fbc29@sha256:b1777d77d3b50e61dbdb1ab394308eb550a5f031b8b3c509e43e7faa1a50545a
ARG APP_IMAGE=registry.gitlab.com/quip.network/chatwoot.quip.network:app-v4.20.3-ce-5075b5d-amd64@sha256:5084442de50772ebbd0a1078ad0dbd11f299c2638ba157a3e43e708e4712cf94
FROM ${FRONT_IMAGE} AS front

FROM ${APP_IMAGE}
# Alpine's nginx for the front. The checks fail the build unless it is linked against
# OpenSSL 3.5 or newer (ML-KEM) and accepts `resolve` on an upstream server (1.27.3+).
# The last check: Alpine 3.23's nginx is at least 1.28.3-r10, the release with every 2026 fix in
# Alpine's security database (the 11-18 release and CVE-2026-132779).
RUN apk add --no-cache nginx openssl curl bind-tools gettext-envsubst \
 && nginx -V 2>&1 | grep -Eq '^built with OpenSSL (3\.([5-9]|[1-9][0-9])|[4-9])\.' \
 && printf 'events {}\nhttp { resolver 127.0.0.11; upstream u { zone u 64k; server 127.0.0.1:1 resolve; } }\n' > /tmp/front-check.conf \
 && nginx -t -q -c /tmp/front-check.conf && rm /tmp/front-check.conf \
 && [ "$(apk version -t "$(apk list --installed nginx | cut -d' ' -f1 | sed 's/^nginx-//')" 1.28.3-r10)" != '<' ]
COPY --from=front /usr/local/bin/certifier /usr/local/bin/certifier
COPY --from=front /usr/local/lib/front/ /usr/local/lib/front/
COPY --from=front /etc/nginx/front-templates/ /etc/nginx/front-templates/
COPY --from=front /usr/local/bin/front-embedded /usr/local/bin/front-wrap /usr/local/bin/
# CERT_DIR sits inside rails' containerData (/tmp), so the certificate survives a restart.
ENV FRONT_NAME=desk.quip.network \
    FRONT_UPSTREAM=127.0.0.1:3000 \
    FRONT_FDM_HOST=quipchatwoot.app.runonflux.io \
    CERT_DIR=/tmp/flux-tls-front \
    FDC_BASE=https://dns-controller.quip.network:8445 \
    CERTIFIER_HOSTNAME=certifier.quip.network:9443
EXPOSE 443 80
ENTRYPOINT ["/usr/local/bin/front-wrap", "/app/docker/entrypoints/rails.sh"]
CMD ["/usr/local/bin/quip-rails-start.sh"]
