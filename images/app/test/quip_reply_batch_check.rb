# SPDX-License-Identifier: AGPL-3.0-or-later
#
# The support bot repo's reply-batch initializer against the real Chatwoot
# mailer: is it attached, and does upstream still have every method it wraps,
# with the same arguments? Needs Rails booted but no database. Run it like
# quip_email_reply_check.rb. What the emails look like is checked by the
# rehearsal in deploy/email/README.md, not here.
# Prints "quip_reply_batch check: ok" last, or raises.

def check(label, got, want)
  raise "#{label}: got #{got.inspect}, want #{want.inspect}" unless got == want

  puts "  ok: #{label}"
end

mailer = ConversationReplyMailer
check('account id', QuipReplyBatch::ACCOUNT_ID, 1)
check('attached in front of the mailer', mailer.ancestors.index(QuipReplyBatch) < mailer.ancestors.index(mailer), true)
{ reply_with_summary: 2, reply_without_summary: 2, prepare_mail: 1, liquid_locals: 0 }.each do |name, arity|
  ours = mailer.instance_method(name)
  check("#{name} is ours", ours.owner, QuipReplyBatch)
  upstream = ours.super_method
  raise "#{name}: upstream no longer defines it" unless upstream

  check("#{name}: upstream takes the same arguments", upstream.arity, arity)
end
puts 'quip_reply_batch check: ok'
