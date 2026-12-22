import type { ApiConfig } from "../config.js";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface MailSendResult {
  delivered: boolean;
  provider: "resend" | "console";
}

export interface Mailer {
  sendMail(msg: MailMessage): Promise<MailSendResult>;
}

export interface MailerLogger {
  info(obj: unknown, msg?: string): void;
  warn?(obj: unknown, msg?: string): void;
}

const RESEND_TIMEOUT_MS = 10_000;

export function createMailer(
  config: Pick<ApiConfig, "resendApiKey" | "mailFrom">,
  logger?: MailerLogger,
): Mailer {
  const apiKey = config.resendApiKey?.trim() ?? "";

  if (apiKey.length > 0) {
    return {
      async sendMail(msg: MailMessage): Promise<MailSendResult> {
        try {
          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: config.mailFrom,
              to: msg.to,
              subject: msg.subject,
              text: msg.text,
              ...(msg.html !== undefined ? { html: msg.html } : {}),
            }),
            signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
          });
          if (!res.ok) {
            logger?.warn?.(
              { status: res.status, to: msg.to, subject: msg.subject, provider: "resend" },
              "Resend mail delivery failed",
            );
          }
          return { delivered: res.ok, provider: "resend" };
        } catch (err) {
          logger?.warn?.(
            { err, to: msg.to, subject: msg.subject, provider: "resend" },
            "Resend mail delivery error",
          );
          return { delivered: false, provider: "resend" };
        }
      },
    };
  }

  return {
    async sendMail(msg: MailMessage): Promise<MailSendResult> {
      logger?.info(
        {
          provider: "console",
          from: config.mailFrom,
          to: msg.to,
          subject: msg.subject,
          text: msg.text,
        },
        "Mail dispatched via console fallback",
      );
      return { delivered: false, provider: "console" };
    },
  };
}
