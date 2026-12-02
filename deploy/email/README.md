# Email layout for support emails

`letter-layout.liquid` is the layout Chatwoot wraps around the emails it sends customers: ticket confirmations,
agent replies and follow-ups. Chatwoot puts the message where the layout says `{{ content_for_layout }}`. The
layout then signs it with the sender's name over "Quip Support" (just "Quip Support" when no person sent it), and
adds a footer with the ticket number, a safety line and a link to support.quip.network.

The file comes from the support bot repo (`quip-support-bot`, branch `chatwoot`, `desk/email/`, commit
a22be7d). Brent owns the design. This copy is the one installed on desk.quip.network since 2026-12-02:
5,372 bytes, sha256 `766d4d45c71f6ff38a3d3887da696560fcf20ccf12d723ba19f59165aafd8df4`.

## Where it lives

Not in the image. It is a row in Chatwoot's database, plus a switch on the account:

| What | Value |
| --- | --- |
| `email_templates` row | id 1: account 1, no inbox, name `base`, type `layout`, locale `en` |
| Account feature | `branded_email_templates` on account 1 |

Both are needed (checked in the v4.20.1 source: `ConversationReplyMailer#choose_layout`,
`EmailTemplates::DbResolverService`). With the feature off, Chatwoot ignores the row: replies on form tickets
use its built-in layout, and replies after the customer has emailed us get no layout at all. The feature is off by
default, and the community edition has no screen to switch it, so it's set from the Rails console.

Restoring the database from a backup older than 2026-12-02, or starting a fresh one, loses both. Emails then
quietly go back to Chatwoot's own look. Install again as below.

## What else it changes

With the feature on, the layout also wraps every other email the account sends from Chatwoot's base layout:
agent notifications, admin notifications and automation emails. Those have no customer message, so they would
show "Quip Support" as the sign-off, a "TICKET #" footer and the "Reply to this email" line. On 2026-12-02 no agent
had any email notification switched on, so nobody gets these. If someone switches one on, either accept the look
or ask Brent to wrap the sign-off and footer in `{% if contact %}…{% endif %}`. Password resets aren't affected:
they aren't tied to an account.

The sign-off name is the sending agent's display name in desk (`available_name`), not the assignee's.

## Installing or updating it (Keith)

In the Flux terminal of `quipchatwoot`, rails component, from `/app`. The runner downloads the file from this
repo, refuses it unless the hash matches, switches the feature on and saves the layout:

```sh
bundle exec rails runner 'require "net/http"; require "digest"; b = Net::HTTP.get(URI("https://gitlab.com/quip.network/chatwoot.quip.network/-/raw/<commit>/deploy/email/letter-layout.liquid")).force_encoding("UTF-8"); raise "sha mismatch" unless Digest::SHA256.hexdigest(b) == "<sha256>"; a = Account.find(1); a.enable_features!(:branded_email_templates); EmailTemplate.update_account_branded_layout!(account: a, body: b); t = EmailTemplate.account_branded_layout_template_for(a); p [t.id, t.body.length, a.reload.feature_enabled?(:branded_email_templates)]'
```

Use the commit that holds the version you mean, and that file's sha256. It should print the row id, the file's
length in bytes and `true`. `enable_features!` saves with a plain `save`, which fails silently; the `true` is the
check that it worked. Chatwoot validates the body as it saves: the Liquid has to parse, and it must contain
`{{ content_for_layout }}`.

The change takes effect on the next email. No restart or spec update is needed.

To check it, reply on a test ticket (#24, "Relay Test (Keith)") and look at the email: From "Quip Support", the sign-off,
and the footer with the ticket number.

## Turning it off

```sh
bundle exec rails runner 'a = Account.find(1); a.disable_features!(:branded_email_templates); p a.reload.feature_enabled?(:branded_email_templates)'
```

The next email uses Chatwoot's own look again. The row stays and does nothing while the feature is off. To
delete it as well: `EmailTemplate.update_account_branded_layout!(account: Account.find(1), body: nil)`.

## After a Chatwoot upgrade

Send a test reply on #24 as above. If the email comes out in Chatwoot's own look, check that the feature is still
on and the row still exists. Then check `choose_layout` and the DB resolver in the new version's source: this
feature is new in 4.20.1, and could still change.
