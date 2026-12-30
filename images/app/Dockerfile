# SPDX-License-Identifier: AGPL-3.0-or-later
#
# Chatwoot CE for the quipchatwoot Flux app: the rails and sidekiq components
# both run this image (sidekiq overrides the command in the Flux spec).
#
# Everything non-secret is baked here so it does not spend Flux
# environmentParameters slots (hard cap: 20 per component). Secrets come from
# the spec at runtime and must never appear in a layer:
#   SECRET_KEY_BASE, ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY,
#   ACTIVE_RECORD_ENCRYPTION_DETERMINISTIC_KEY,
#   ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT, POSTGRES_PASSWORD,
#   REDIS_PASSWORD, SMTP_PASSWORD, STORAGE_ACCESS_KEY_ID,
#   STORAGE_SECRET_ACCESS_KEY
FROM chatwoot/chatwoot:v4.20.3-ce@sha256:eda5a2836db540b421d9f6ab16b89d6d7efe60e8ebf9e8c7331cc13190a29013

# ⚠ This container holds the Storj uploads key and the Proton SMTP token, so
# its trust store must not accept the forged eMudhra chain (QUI-1923). The
# base ships ca-certificates-bundle 20241121, so upgrade it and let the assert
# refuse the build if either root survives.
COPY --from=trust-store assert-fixed-bundle.sh /tmp/assert-fixed-bundle.sh
RUN apk add --no-cache --upgrade ca-certificates-bundle \
    && sh /tmp/assert-fixed-bundle.sh /etc/ssl/certs/ca-certificates.crt \
    && rm /tmp/assert-fixed-bundle.sh

# Hostnames are Flux's inter-component names, flux<component>_<app>.
ENV NODE_ENV=production \
    RAILS_ENV=production \
    INSTALLATION_ENV=docker \
    FRONTEND_URL=https://desk.quip.network \
    ENABLE_ACCOUNT_SIGNUP=false \
    FORCE_SSL=false \
    QUIP_ASSUME_SSL=true \
    QUIP_TRUSTED_PROXY_HOSTS=fdm-lb-1-1.runonflux.io,fdm-lb-1-2.runonflux.io,fdm-lb-1-3.runonflux.io,fdm-lb-1-4.runonflux.io,fdm-lb-2-1.runonflux.io,fdm-lb-2-2.runonflux.io \
    DISABLE_TELEMETRY=true \
    DISABLE_GRAVATAR=true \
    ENABLE_PUSH_RELAY_SERVER=false \
    POSTGRES_HOST=fluxpostgres_quipchatwoot \
    POSTGRES_PORT=5432 \
    POSTGRES_USERNAME=chatwoot \
    POSTGRES_DATABASE=chatwoot \
    REDIS_URL=redis://fluxredis_quipchatwoot:6379 \
    MAILER_SENDER_EMAIL="Quip Support <no-reply-chatwoot@quip.network>" \
    SMTP_ADDRESS=smtp.protonmail.ch \
    SMTP_PORT=587 \
    SMTP_DOMAIN=quip.network \
    SMTP_USERNAME=no-reply-chatwoot@quip.network \
    SMTP_AUTHENTICATION=login \
    SMTP_ENABLE_STARTTLS_AUTO=true \
    SMTP_OPENSSL_VERIFY_MODE=peer \
    ACTIVE_STORAGE_SERVICE=s3_compatible \
    STORAGE_BUCKET_NAME=chatwoot-uploads \
    STORAGE_REGION=us-east-1 \
    STORAGE_ENDPOINT=https://gateway.storjshare.io \
    STORAGE_FORCE_PATH_STYLE=true \
    VIPS_BLOCK_UNTRUSTED=1 \
    RAILS_LOG_TO_STDOUT=true \
    LOG_LEVEL=info \
    QUIP_MEMORY_WARN_PERCENT=80 \
    QUIP_HANDBOOK_UPSTREAM=https://quip-support-bot.fly.dev \
    QUIP_SUPPORT_ACCOUNT_ID=1

COPY quip_memory_watch.rb /app/config/quip_memory_watch.rb
COPY quip_handbook_proxy.rb /app/config/quip_handbook_proxy.rb
COPY quip_email_reply.rb /app/config/quip_email_reply.rb
COPY zz_quip.rb /app/config/initializers/zz_quip.rb
# Brent's file from quip-support-bot desk/email/ (branch chatwoot, 3c00a46),
# changed to render replies as Markdown. The email templates in the database need it: deploy/email/README.md.
COPY quip_reply_batch.rb /app/config/initializers/quip_reply_batch.rb
COPY quip-rails-start.sh /usr/local/bin/quip-rails-start.sh
RUN chmod +x /usr/local/bin/quip-rails-start.sh

# Upstream's entrypoint clears stale pids and waits for postgres over TCP.
ENTRYPOINT ["/app/docker/entrypoints/rails.sh"]
CMD ["/usr/local/bin/quip-rails-start.sh"]
EXPOSE 3000
