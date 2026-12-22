# Chatwoot v4.20.1. See README.md before installing this initializer.
module QuipReplyBatch
  ACCOUNT_ID = Integer(ENV.fetch('QUIP_SUPPORT_ACCOUNT_ID'))

  def reply_with_summary(conversation, last_queued_id)
    @quip_first_id = Integer(last_queued_id) if conversation.account_id == ACCOUNT_ID
    super
  end

  def reply_without_summary(conversation, last_queued_id)
    @quip_first_id = Integer(last_queued_id) if conversation.account_id == ACCOUNT_ID
    super
  end

  private

  # The summary can include history and later incoming mail. Filter the mailer's
  # snapshot before the helper takes @messages.last for Message-ID and Liquid.
  def prepare_mail(cc_bcc_enabled)
    if @quip_first_id
      @messages = @messages.select do |m|
        m.id >= @quip_first_id && !m.private? && !m.forwarded? &&
          (m.outgoing? || (m.template? && m.input_csat?))
      end
      return if @messages.empty?

      @quip_messages = @messages.map { |m| quip_message(m) }
      # AutomationRules::ActionService sends the receipt as outgoing with no user.
      agent = @messages.reverse_each.find { |m| m.outgoing? && m.sender.is_a?(User) }
      @quip_signer = agent&.sender&.available_name.to_s.strip
    end
    super
  end

  def liquid_locals
    return super unless @quip_messages

    super.merge(quip_messages: @quip_messages, quip_signer: @quip_signer)
  end

  # Only plain strings and arrays go to Liquid. 'html' is ready to print; the templates escape the rest.
  def quip_message(message)
    survey = message.template? && message.input_csat?
    {
      # Replies are stored as Markdown (the editor also backslash-escapes plain text). This is
      # the renderer Chatwoot's own emails use: it drops raw HTML and unsafe link schemes.
      'html' => survey ? '' : ChatwootMarkdownRenderer.new(message.content.to_s.strip).render_message(hardbreaks: true).to_s,
      'survey_url' => survey ? @conversation.csat_survey_link : nil,
      'attachments' => message.attachments.map do |attachment|
        url = attachment.file_url
        if url.empty?
          external = attachment.external_url.to_s
          raise 'No secure URL for outgoing attachment' unless external.start_with?('https://')

          { 'url' => external, 'name' => 'View attachment' }
        else
          { 'url' => url, 'name' => attachment.file.filename.to_s }
        end
      end
    }
  end
end

Rails.application.config.to_prepare do
  ConversationReplyMailer.prepend(QuipReplyBatch) unless ConversationReplyMailer < QuipReplyBatch
end
