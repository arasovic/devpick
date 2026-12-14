import { useId, useState } from "react";

type PageType = "comparison" | "package" | "category" | "general" | "not_found";
type FeedbackType = "inaccuracy" | "bug" | "suggestion" | "package_request" | "other";
type SubmitStatus = "idle" | "submitting" | "success" | "error" | "rate_limited";
type HeadingLevel = "h2" | "h3";

interface FeedbackWidgetProps {
  pageSlug?: string;
  pageType: PageType;
  defaultType?: FeedbackType;
  initialOpen?: boolean;
  headingLevel?: HeadingLevel;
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
  { value: "package_request", label: "Pkg request" },
  { value: "other", label: "Other" },
];

interface CorrectionCopy {
  heading: string;
  mobileHeading: string;
  description: string;
  mobileDescription: string;
}

function getCorrectionCopy(pageType: PageType): CorrectionCopy {
  if (pageType === "category") {
    return {
      heading: "Missing a package or seeing stale data?",
      mobileHeading: "Missing a package?",
      description:
        "Tell us which package or which figure. Confirmed fixes ship in the next nightly build.",
      mobileDescription: "Tell us which package or figure.",
    };
  }
  if (pageType === "general" || pageType === "not_found") {
    return {
      heading: "Have a note for devpick?",
      mobileHeading: "Have a note?",
      description: "Anonymous. No email back. We read every one.",
      mobileDescription: "Anonymous. We read every one.",
    };
  }
  return {
    heading: "Spot wrong data on this page?",
    mobileHeading: "Spot wrong data here?",
    description:
      "A short note helps us fix it. We read every one; confirmed fixes ship in the next nightly build.",
    mobileDescription: "A short note helps us fix it.",
  };
}

const headingClassName = "type-display text-[20px] md:text-[26px] leading-[1.05] mt-2 mb-3";

function currentPageSlug(pathname: string): string {
  return (pathname.replace(/^\//, "") || "404").slice(0, 500);
}

export default function FeedbackWidget({
  pageSlug,
  pageType,
  defaultType = "inaccuracy",
  initialOpen = false,
  headingLevel = "h2",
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
  const copy = getCorrectionCopy(pageType);

  async function handleSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("submitting");
    const { origin, pathname } = window.location;

    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          page_slug: pageSlug ?? currentPageSlug(pathname),
          page_type: pageType,
          feedback_type: feedbackType,
          page_url: `${origin}${pathname}`.slice(0, 2048),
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

  const headingContent = (
    <>
      <span className="md:hidden">{copy.mobileHeading}</span>
      <span className="hidden md:inline">{copy.heading}</span>
    </>
  );

  const heading =
    headingLevel === "h3" ? (
      <h3 className={headingClassName}>{headingContent}</h3>
    ) : (
      <h2 className={headingClassName}>{headingContent}</h2>
    );

  const trustPanel = (
    <aside className="hidden md:block md:border-l md:border-dotted md:border-rule md:pl-6 dark:md:border-rule-dark space-y-5">
      <div>
        <p className="type-mono-strong text-[10px] uppercase tracking-[0.14em] text-amber mb-2">
          ANONYMOUS
        </p>
        <p className="type-mono text-[11.5px] leading-5 text-mute dark:text-mute-dark">
          No email. No account. No tracking after submit.
        </p>
      </div>
      <div>
        <p className="type-mono-strong text-[10px] uppercase tracking-[0.14em] text-amber mb-2">
          HOW WE RESPOND
        </p>
        <p className="type-mono text-[11.5px] leading-5 text-mute dark:text-mute-dark">
          Confirmed fixes ship in the next nightly build. We don't email back.
        </p>
      </div>
      <div>
        <p className="type-mono-strong text-[10px] uppercase tracking-[0.14em] text-amber mb-2">
          PRIVACY
        </p>
        <p className="type-mono text-[11.5px] leading-5 text-mute dark:text-mute-dark">
          Do not include personal info.
        </p>
      </div>
    </aside>
  );

  const mobileSummary = (
    <p className="md:hidden type-mono text-[10.5px] leading-5 text-mute dark:text-mute-dark mt-4 uppercase tracking-[0.1em]">
      {open
        ? "Anonymous · No account · No email back · No personal info"
        : "Anonymous · No account · No email back"}
    </p>
  );

  return (
    <section className="border-t border-dotted border-rule pt-6 dark:border-rule-dark">
      <div className="grid grid-cols-1 md:grid-cols-[1fr_280px] gap-x-10 gap-y-8">
        <div>
          <p className="type-mono-strong text-[10px] uppercase tracking-[0.14em] text-amber mb-2">
            CORRECTIONS
          </p>
          {heading}
          <p className="type-body text-[14px] md:text-[14.5px] leading-[1.6] text-mute dark:text-mute-dark mb-5 max-w-[460px]">
            <span className="md:hidden">{copy.mobileDescription}</span>
            <span className="hidden md:inline">{copy.description}</span>
          </p>

          {!open ? (
            <button
              type="button"
              onClick={() => {
                setOpen(true);
                setStatus("idle");
              }}
              className="w-full md:w-auto border border-rule-strong px-4 py-2.5 type-mono-strong text-[11px] uppercase tracking-[0.12em] text-ink hover:border-amber hover:text-amber dark:border-bone dark:text-bone dark:hover:border-amber dark:hover:text-amber"
            >
              Add a correction →
            </button>
          ) : (
            <form onSubmit={handleSubmit}>
              <fieldset className="mb-5">
                <legend className="sr-only">Correction type</legend>
                <p className="type-mono text-[10px] uppercase tracking-[0.14em] text-mute dark:text-mute-dark mb-3">
                  TYPE
                </p>
                <div
                  className="flex flex-wrap gap-x-3 gap-y-2"
                  role="radiogroup"
                  aria-label="Correction type"
                >
                  {feedbackTypes.map((type) => (
                    <label
                      key={type.value}
                      className={`cursor-pointer type-mono text-[12.5px] leading-5 border-b has-focus-visible:outline has-focus-visible:outline-offset-2 has-focus-visible:outline-amber ${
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
                className="block type-mono-strong text-[13px] text-ink dark:text-bone mb-2"
              >
                What should we fix?
              </label>
              <textarea
                id={messageId}
                name="message"
                minLength={10}
                maxLength={2000}
                required
                autoFocus
                value={message}
                onChange={(event) => {
                  setMessage(event.target.value);
                  if (status !== "idle") setStatus("idle");
                }}
                rows={5}
                className="w-full resize-y border border-rule bg-transparent p-3 type-body text-[14px] md:text-[14.5px] leading-[1.6] text-ink outline-none placeholder:text-mute focus:border-amber dark:border-rule-dark dark:text-bone dark:placeholder:text-mute-dark"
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

              <div className="flex items-center justify-end mt-4">
                <button
                  type="submit"
                  disabled={status === "submitting"}
                  className="w-full md:w-auto border border-rule-strong px-4 py-2.5 type-mono-strong text-[11px] uppercase tracking-[0.12em] text-ink hover:border-amber hover:text-amber disabled:cursor-not-allowed disabled:border-rule disabled:text-mute dark:border-bone dark:text-bone dark:hover:border-amber dark:hover:text-amber dark:disabled:border-rule-dark dark:disabled:text-mute-dark"
                >
                  {status === "submitting" ? "Sending..." : "Send correction →"}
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

          {mobileSummary}
        </div>

        {trustPanel}
      </div>
    </section>
  );
}
