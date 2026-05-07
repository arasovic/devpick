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
  success: "Correction received.",
  rate_limited: "Too many submissions. Try again later.",
  error: "Correction could not be sent.",
} as const;

const feedbackTypes: Array<{ value: FeedbackType; label: string }> = [
  { value: "inaccuracy", label: "Wrong data" },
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
  const stripCopy = getStripCopy(pageType);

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
    <section className="border-y border-dotted border-rule py-4 dark:border-rule-dark">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <p className="type-body text-[14px] leading-6 text-mute dark:text-mute-dark">
          <strong className="font-normal text-ink dark:text-bone">{stripCopy.prompt}</strong>{" "}
          {stripCopy.detail}
        </p>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setOpen((current) => !current);
            if (!open) setStatus("idle");
          }}
          className="inline-flex w-fit items-center border border-rule-strong px-3 py-2 type-mono-strong text-[11px] uppercase tracking-[0.12em] text-ink hover:border-amber hover:text-amber dark:border-bone dark:text-bone dark:hover:border-amber dark:hover:text-amber"
        >
          Flag page
        </button>
      </div>

      {open && (
        <form onSubmit={handleSubmit} className="mt-4 max-w-[640px]">
          <fieldset>
            <legend className="sr-only">Feedback type</legend>
            <div
              className="flex flex-wrap gap-x-3 gap-y-2"
              role="radiogroup"
              aria-label="Feedback type"
            >
              {feedbackTypes.map((type) => (
                <label
                  key={type.value}
                  className={`cursor-pointer border-b type-mono text-[12px] leading-5 ${
                    feedbackType === type.value
                      ? "border-amber text-amber"
                      : "border-dotted border-rule-strong text-mute hover:text-ink dark:border-bone dark:text-mute-dark dark:hover:text-bone"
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
            className="mt-4 block type-mono-strong text-[13px] text-ink dark:text-bone"
          >
            What should we fix?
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
            rows={4}
            className="mt-2 w-full resize-y border border-rule bg-transparent p-3 type-body text-[14px] leading-6 text-ink outline-none placeholder:text-mute focus:border-amber dark:border-rule-dark dark:text-bone dark:placeholder:text-mute-dark"
            placeholder="Describe the correction."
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
              Anonymous. Do not include personal information.
            </p>
            <button
              type="submit"
              disabled={status === "submitting"}
              className="w-fit border border-rule-strong px-3 py-2 type-mono-strong text-[11px] uppercase tracking-[0.12em] text-ink hover:border-amber hover:text-amber disabled:cursor-not-allowed disabled:border-rule disabled:text-mute dark:border-bone dark:text-bone dark:hover:border-amber dark:hover:text-amber dark:disabled:border-rule-dark dark:disabled:text-mute-dark"
            >
              {status === "submitting" ? "Sending..." : "Send correction"}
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

function getStripCopy(pageType: PageType): { prompt: string; detail: string } {
  if (pageType === "category") {
    return {
      prompt: "Missing a library or seeing stale data?",
      detail: "Suggest a correction.",
    };
  }

  if (pageType === "general" || pageType === "not_found") {
    return {
      prompt: "Have a note for devpick?",
      detail: "Send anonymous feedback.",
    };
  }

  return {
    prompt: "Spot an issue?",
    detail: "Send a short anonymous correction for this page.",
  };
}
