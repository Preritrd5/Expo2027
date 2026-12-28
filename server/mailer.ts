export interface MailDispatchResult {
  sent: boolean;
  configured: boolean;
  error?: string;
}

export function isEmailDeliveryConfigured(): boolean {
  return Boolean(
    process.env.RESEND_API_KEY?.trim() || process.env.MAIL_WEBHOOK_URL?.trim(),
  );
}

export async function dispatchTransactionalEmail(payload: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<MailDispatchResult> {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const webhookUrl = process.env.MAIL_WEBHOOK_URL?.trim();
  const from = process.env.MAIL_FROM?.trim() || 'Project Expo 2027 <noreply@innovedge.edu>';

  if (!resendKey && !webhookUrl) {
    return {
      sent: false,
      configured: false,
      error: 'Email delivery service is not configured on the server.',
    };
  }

  try {
    if (resendKey) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [payload.to],
          subject: payload.subject,
          text: payload.text,
          html: payload.html,
        }),
      });
      if (!res.ok) {
        return {
          sent: false,
          configured: true,
          error: `Email provider rejected delivery (${res.status}).`,
        };
      }
      return { sent: true, configured: true };
    }

    const res = await fetch(webhookUrl!, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, ...payload }),
    });
    if (!res.ok) {
      return {
        sent: false,
        configured: true,
        error: `Mail webhook returned HTTP ${res.status}.`,
      };
    }
    return { sent: true, configured: true };
  } catch {
    return {
      sent: false,
      configured: true,
      error: 'Network failure while contacting email delivery service.',
    };
  }
}
