import type { FeedbackInput } from "./feedback-core";

export interface TelegramEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

export function buildTelegramMessage(input: FeedbackInput, id: number, requestId: string): string {
  const body = input.message.length > 2_500 ? `${input.message.slice(0, 2_500)}...` : input.message;

  return [
    "New devpick feedback",
    "",
    `Type: ${input.feedbackType}`,
    `Page: ${input.pageType} / ${input.pageSlug}`,
    `URL: ${input.pageUrl}`,
    `Feedback ID: ${id}`,
    `Request ID: ${requestId}`,
    "",
    body,
  ].join("\n");
}

export async function sendTelegramNotification(
  env: TelegramEnv,
  message: string
): Promise<"sent" | "skipped"> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return "skipped";
  }

  const response = await fetch(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        text: message,
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(5_000),
    }
  );

  if (!response.ok) {
    throw new Error(`Telegram send failed: ${response.status}`);
  }

  return "sent";
}
