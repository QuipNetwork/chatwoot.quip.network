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

# A reply is stored as Markdown, and reaches the template as finished HTML.
Reply = Struct.new(:content, :attachments) { def template? = false }
def html(content)
  ConversationReplyMailer.allocate.send(:quip_message, Reply.new(content, [])).fetch('html')
end
check('bold and link', html('**Restart**, see [the guide](https://example.com/a)'),
      %(<p><strong>Restart</strong>, see <a href="https://example.com/a">the guide</a></p>\n))
check("the editor's backslashes", html("1\\. Open quip\\_app\nthen wait"), "<p>1. Open quip_app<br />\nthen wait</p>\n")
check('raw HTML and script links', html('<script>x</script> [y](javascript:z)').match?(/<script|javascript:/), false)
check('no text (attachment only)', html(nil), '')
puts 'quip_reply_batch check: ok'
