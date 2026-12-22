# Email templates for support emails

What customers get from desk.quip.network: ticket confirmations, agent replies and follow-ups. Each email holds
only the new messages, signed by the agent who wrote last (just "Quip Support" for the confirmation). The footer
has the ticket number, a safety line and a link to support.quip.network.

Brent owns the design. The files come from the support bot repo (`quip-support-bot`, branch `chatwoot`,
`desk/email/`, commit 3c00a46). One change is ours: replies are rendered as Markdown, because that is how Chatwoot
stores them. As plain text, customers saw `**bold**` and `[text](url)`.

## The two halves

| Part | Where it lives |
| --- | --- |
| `images/app/quip_reply_batch.rb` | In the app image: picks the new messages and hands them to the templates |
| `letter-layout.liquid` | `email_templates` row `base`, type `layout` |
| `reply_with_summary.liquid`, `reply_without_summary.liquid` | Rows `conversation_reply_mailer/<file name>`, type `content` |
| Account feature `branded_email_templates` | Account 1. Without it, Chatwoot ignores the layout |

The rows are for account 1, no inbox, locale `en`. **The two reply templates need the initializer.** Without it they
send emails with no message in them. So the image goes first when installing, and the rows go first when rolling back.

Restoring the database from before the install, or starting a fresh one, loses the rows and the feature. Emails then
quietly go back to Chatwoot's own look. Install again as below. The feature has no screen in the community edition.

## What else it changes

With the feature on, the layout also wraps every other email the account sends from Chatwoot's base layout:
agent notifications, admin notifications and automation emails. Those have no customer message, so they would
show "Quip Support" as the sign-off, a "TICKET #" footer and the "Reply to this email" line. On 2026-12-02 no agent
had any email notification switched on, so nobody gets these. If someone switches one on, either accept the look
or ask Brent to wrap the sign-off and footer in `{% if contact %}…{% endif %}`. Password resets aren't affected:
they aren't tied to an account.

The sign-off name is the sending agent's display name in desk (`available_name`), not the assignee's.

## Installing or updating it (Keith)

Both `rails` and `sidekiq` must already run an image with the initializer; sidekiq sends the emails. Then, in the
Flux terminal of `quipchatwoot`, `rails` component, from `/app`:

```sh
bundle exec rails runner 'require "net/http"; require "digest"; base = "https://gitlab.com/quip.network/chatwoot.quip.network/-/raw/<commit>/deploy/email"; raise "initializer missing" unless ConversationReplyMailer < QuipReplyBatch; a = Account.find(QuipReplyBatch::ACCOUNT_ID); raise "email continuity is off" unless a.feature_enabled?(:email_continuity_on_api_channel); raise "branded templates are off" unless a.feature_enabled?(:branded_email_templates); rows = [["base", :layout, "letter-layout", "1de0f3e2fb3ccb9042b112d6a4b703f9c3af8290ceb08a9ae4658d44a321080b"], ["conversation_reply_mailer/reply_with_summary", :content, "reply_with_summary", "2205dece0e49954797a228e009efa48b20534f5d7dc45555da50f114a222f46d"], ["conversation_reply_mailer/reply_without_summary", :content, "reply_without_summary", "2205dece0e49954797a228e009efa48b20534f5d7dc45555da50f114a222f46d"]].map { |n, t, f, sha| b = Net::HTTP.get(URI("#{base}/#{f}.liquid")).force_encoding("UTF-8"); raise "sha mismatch: #{f}" unless Digest::SHA256.hexdigest(b) == sha; [n, t, b] }; EmailTemplate.transaction { rows.each { |n, t, b| EmailTemplate.find_or_initialize_by(account: a, inbox: nil, name: n, template_type: t, locale: :en).update!(body: b) } }; p EmailTemplate.where(account: a).order(:id).map { |r| [r.id, r.name, r.template_type, r.body.bytesize] }'
```

Use the commit that holds the version you mean. If a template changed, update its sha256 (the two reply files are
identical). The command writes nothing if the initializer, a feature or a hash is wrong. It prints the three rows
with their size in bytes. The change takes effect on the next email, with no restart.

To check it, send a test ticket from the form at support.quip.network, marked as a test so the team ignores it:

1. Wait about 2 minutes for the confirmation email. A reply sent sooner goes into the same email.
2. Reply from desk with a bold word and a link. The email should hold only that reply, with the formatting intact.
3. Answer that email. The answer should land in the same ticket, without the quoted text. Then resolve the ticket.

Last checked in production on 2026-12-22, on Chatwoot 4.20.3.

## Rolling back

This puts back the layout used from 2026-12-02 and removes the two reply templates. Run it **before** going back to
an image without the initializer:

```sh
bundle exec rails runner 'require "net/http"; require "digest"; b = Net::HTTP.get(URI("https://gitlab.com/quip.network/chatwoot.quip.network/-/raw/ef55abc/deploy/email/letter-layout.liquid")).force_encoding("UTF-8"); raise "sha mismatch" unless Digest::SHA256.hexdigest(b) == "766d4d45c71f6ff38a3d3887da696560fcf20ccf12d723ba19f59165aafd8df4"; a = Account.find(1); EmailTemplate.transaction { EmailTemplate.where(account: a, inbox: nil, template_type: :content, name: %w[conversation_reply_mailer/reply_with_summary conversation_reply_mailer/reply_without_summary]).destroy_all; EmailTemplate.update_account_branded_layout!(account: a, body: b) }; p EmailTemplate.where(account: a).order(:id).map { |r| [r.id, r.name, r.template_type, r.body.bytesize] }'
```

## After a Chatwoot upgrade

`scripts/build-and-push.sh app` checks that the initializer still fits the new version's mailer. Then send a test
ticket as above. If the email comes out in Chatwoot's own look, check that the feature is still on and the rows
still exist, then check `choose_layout` and the DB resolver in the new version's source.
