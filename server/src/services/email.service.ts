export interface EmailPayload {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface EmailProvider {
  sendMail(payload: EmailPayload): Promise<void>;
}

/**
 * Safe development/test email provider.
 * Never logs raw tokens or secrets; records only recipient and subject in non-test environments.
 */
class ConsoleEmailProvider implements EmailProvider {
  async sendMail(payload: EmailPayload): Promise<void> {
    if (process.env.NODE_ENV !== "test") {
      console.info(
        `[EmailService:Console] Queued email to=${payload.to} subject="${payload.subject}"`
      );
    }
  }
}

/**
 * Production HTTP email provider using Resend API when RESEND_API_KEY is configured.
 */
class ResendEmailProvider implements EmailProvider {
  private readonly apiKey: string;
  private readonly fromAddress: string;

  constructor(apiKey: string, fromAddress: string) {
    this.apiKey = apiKey;
    this.fromAddress = fromAddress;
  }

  async sendMail(payload: EmailPayload): Promise<void> {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: this.fromAddress,
        to: [payload.to],
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
      }),
    });

    if (!res.ok) {
      const errorText = await res.text().catch(() => "Unknown provider error");
      throw new Error(`Email delivery failed (${res.status}): ${errorText}`);
    }
  }
}

function createProvider(): EmailProvider {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const fromAddress =
    process.env.EMAIL_FROM?.trim() || "ProjectPilot <no-reply@projectpilot.local>";

  if (resendKey && process.env.NODE_ENV !== "test") {
    return new ResendEmailProvider(resendKey, fromAddress);
  }
  return new ConsoleEmailProvider();
}

export const emailService = {
  provider: createProvider(),

  async sendVerificationEmail(
    to: string,
    name: string,
    verifyUrl: string
  ): Promise<void> {
    await this.provider.sendMail({
      to,
      subject: "Verify your ProjectPilot email address",
      text: `Hi ${name},\n\nPlease verify your email address by visiting:\n${verifyUrl}\n\nThis link expires in 24 hours.`,
      html: `<p>Hi ${name},</p><p>Please verify your ProjectPilot email address:</p><p><a href="${verifyUrl}">Verify Email Address</a></p><p>This link expires in 24 hours.</p>`,
    });
  },

  async sendPasswordResetEmail(
    to: string,
    name: string,
    resetUrl: string
  ): Promise<void> {
    await this.provider.sendMail({
      to,
      subject: "Reset your ProjectPilot password",
      text: `Hi ${name},\n\nWe received a request to reset your password. Visit:\n${resetUrl}\n\nThis link expires in 1 hour. If you did not request this, you can safely ignore this email.`,
      html: `<p>Hi ${name},</p><p>We received a request to reset your password:</p><p><a href="${resetUrl}">Reset Password</a></p><p>This link expires in 1 hour. If you did not request this, ignore this email.</p>`,
    });
  },
};
