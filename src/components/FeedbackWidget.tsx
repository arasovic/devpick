import { useId, useState } from "react";

type PageType = "comparison" | "package" | "category" | "general" | "not_found";
type FeedbackType = "inaccuracy" | "bug" | "suggestion" | "package_request" | "other";
type SubmitStatus = "idle" | "submitting" | "success" | "error" | "rate_limited";

export interface FeedbackWidgetProps {
  pageSlug: string;
  pageType: PageType;
  pageUrl: string;
  defaultType?: FeedbackType;
  initialOpen?: boolean;
}

export const feedbackStatusMessages = {
  success: "Feedback saved.",
  rate_limited: "Too many submissions. Try again later.",
  error: "Feedback could not be saved.",
} as const;

const feedbackTypes: Array<{ value: FeedbackType; label: string }> = [
  { value: "inaccuracy", label: "Inaccuracy" },
  { value: "bug", label: "Bug" },
  { value: "suggestion", label: "Suggestion" },
  { value: "package_request", label: "Package request" },
  { value: "other", label: "Other" },
];

export default function FeedbackWidget({
  pageSlug,
  pageType,
  pageUrl,
  defaultType = "inaccuracy",
  initialOpen = false,
}: FeedbackWidgetProps) {
  const messageId = useId();
  const [open, setOpen] = useState(initialOpen);
  const [feedbackType, setFeedbackType] = useState<FeedbackType>(defaultType);
  const [message, setMessage] = useState("");
  const [company, setCompany] = useState("");
  const [status, setStatus] = useState<SubmitStatus>("idle");

  const statusMessage =
    status === "success" || status === "rate_limited" || status === "error"
      ? feedbackStatusMessages[status]
      : "";

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("submitting");

    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          page_slug: pageSlug,
          page_type: pageType,
          feedback_type: feedbackType,
          page_url: pageUrl,
          message,
          company,
        }),
      });

      let errorCode: unknown = null;
      try {
        const body = await response.json();
        errorCode = body?.error;
      } catch {
        errorCode = null;
      }

      if (response.ok) {
        setMessage("");
        setCompany("");
        setStatus("success");
      } else if (response.status === 429 || errorCode === "rate_limited") {
        setStatus("rate_limited");
      } else {
        setStatus("error");
      }
    } catch {
      setStatus("error");
    }
  }

  return (
    <section className="border-t border-dotted border-rule pt-5 dark:border-rule-dark">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen((current) => !current);
          if (!open) setStatus("idle");
        }}
        className="inline-flex items-center border border-rule-strong px-3 py-2 type-mono-strong text-[11px] uppercase tracking-[0.12em] text-ink hover:border-amber hover:text-amber dark:border-bone dark:text-bone dark:hover:border-amber dark:hover:text-amber"
      >
        Report an issue
      </button>

      {open && (
        <form onSubmit={handleSubmit} className="mt-4 border border-rule p-4 dark:border-rule-dark">
          <fieldset className="space-y-2">
            <legend className="type-mono-strong text-[10.5px] uppercase tracking-[0.18em] text-amber">
              Feedback type
            </legend>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Feedback type">
              {feedbackTypes.map((type) => (
                <label
                  key={type.value}
                  className={`cursor-pointer border px-2.5 py-1.5 type-mono text-[11px] ${
                    feedbackType === type.value
                      ? "border-amber text-amber"
                      : "border-rule text-mute hover:border-rule-strong hover:text-ink dark:border-rule-dark dark:text-mute-dark dark:hover:border-bone dark:hover:text-bone"
                  }`}
                >
                  <input
                    type="radio"
                    name="feedback_type"
                    value={type.value}
                    checked={feedbackType === type.value}
                    onChange={() => setFeedbackType(type.value)}
                    className="sr-only"
                  />
                  {type.label}
                </label>
              ))}
            </div>
          </fieldset>

          <label
            htmlFor={messageId}
            className="mt-4 block type-mono-strong text-[10.5px] uppercase tracking-[0.18em] text-amber"
          >
            Message
          </label>
          <textarea
            id={messageId}
            name="message"
            minLength={10}
            maxLength={2000}
            required
            value={message}
            onChange={(event) => {
              setMessage(event.target.value);
              if (status !== "idle") setStatus("idle");
            }}
            rows={5}
            className="mt-2 w-full resize-y border border-rule bg-transparent p-3 type-body text-[14px] text-ink outline-none placeholder:text-mute focus:border-amber dark:border-rule-dark dark:text-bone dark:placeholder:text-mute-dark"
            placeholder="What should be fixed or improved?"
          />

          <label className="sr-only" aria-hidden="true">
            Company
            <input
              type="text"
              name="company"
              value={company}
              onChange={(event) => setCompany(event.target.value)}
              tabIndex={-1}
              autoComplete="off"
            />
          </label>

          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="type-body text-[12px] text-mute dark:text-mute-dark">
              Do not include personal information. Feedback is stored anonymously.
            </p>
            <button
              type="submit"
              disabled={status === "submitting"}
              className="border border-amber px-3 py-2 type-mono-strong text-[11px] uppercase tracking-[0.12em] text-amber disabled:cursor-not-allowed disabled:border-rule disabled:text-mute dark:disabled:border-rule-dark dark:disabled:text-mute-dark"
            >
              {status === "submitting" ? "Saving..." : "Send feedback"}
            </button>
          </div>

          <div aria-live="polite" className="mt-3 min-h-[20px] type-body text-[13px]">
            {statusMessage && (
              <p
                className={
                  status === "success"
                    ? "text-go"
                    : status === "rate_limited"
                      ? "text-amber"
                      : "text-scarlet"
                }
              >
                {statusMessage}
              </p>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
