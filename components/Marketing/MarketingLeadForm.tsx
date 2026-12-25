"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Sparkles,
} from "lucide-react";

import type {
  MarketingEventOption,
  NativeFormConfig,
} from "@/lib/types/marketing";
import styles from "./MarketingLeadForm.module.scss";

const DEFAULT_FORM_CONFIG: NativeFormConfig = {
  title: "Join FED KIIT Events",
  description:
    "Share your details below to get updates and fast-track your event registration.",
  submitLabel: "Submit & Continue",
  showEventPicker: true,
  showCollege: true,
  showRollNumber: true,
  showYear: true,
  customFields: [],
};

type ReferralState =
  | { status: "loading" }
  | { status: "invalid"; reason: string }
  | { status: "redirecting"; redirectUrl: string; referredByFirstName: string }
  | {
      status: "valid";
      referralCode: string;
      referredByFirstName: string;
      postSubmitRedirectUrl: string | null;
      formConfig: NativeFormConfig;
      events: MarketingEventOption[];
    };

export default function MarketingLeadForm() {
  const searchParams = useSearchParams();
  const refParam = (searchParams.get("ref") ?? "").trim();
  const eventParam = (searchParams.get("event") ?? "").trim();

  const [referral, setReferral] = useState<ReferralState>(() =>
    !refParam
      ? {
          status: "invalid",
          reason:
            "No referral code was found in this link. Please scan a valid FED KIIT QR code.",
        }
      : { status: "loading" },
  );

  // Form fields
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [college, setCollege] = useState("");
  const [rollNumber, setRollNumber] = useState("");
  const [year, setYear] = useState("");
  const [campaignId, setCampaignId] = useState(eventParam);
  const [customValues, setCustomValues] = useState<
    Record<string, string | boolean>
  >({});

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submitted, setSubmitted] = useState<{
    message: string;
    selectedEventId: string;
  } | null>(null);

  useEffect(() => {
    if (!refParam) {
      return;
    }

    let active = true;

    fetch(`/api/marketing/referral/${encodeURIComponent(refParam)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!active) return;
        if (!res.ok || !json.valid) {
          setReferral({
            status: "invalid",
            reason:
              json.message ||
              "This referral link is invalid or no longer active.",
          });
          return;
        }
        if (json.data?.mode === "GOOGLE_FORM" && json.data?.redirectUrl) {
          setReferral({
            status: "redirecting",
            redirectUrl: json.data.redirectUrl,
            referredByFirstName: json.data.referredByFirstName ?? "FED Team",
          });
          window.location.replace(json.data.redirectUrl);
          return;
        }
        setReferral({
          status: "valid",
          referralCode: json.data.referralCode,
          referredByFirstName: json.data.referredByFirstName,
          postSubmitRedirectUrl:
            json.data?.mode === "CAPTURE_AND_REDIRECT" && json.data?.redirectUrl
              ? json.data.redirectUrl
              : null,
          formConfig: json.data?.nativeFormConfig ?? DEFAULT_FORM_CONFIG,
          events: json.data.events ?? [],
        });
      })
      .catch(() => {
        if (active) {
          setReferral({
            status: "invalid",
            reason: "Unable to verify this referral link right now. Please try again.",
          });
        }
      });

    return () => {
      active = false;
    };
  }, [refParam]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (referral.status !== "valid") return;

    setSubmitting(true);
    setSubmitError("");

    const customAnswers: Record<string, string | boolean> = {};
    for (const field of referral.formConfig.customFields) {
      const val = customValues[field.id];
      if (field.type === "checkbox") {
        if (field.required && val !== true) {
          setSubmitError(`Please check "${field.label}" to continue.`);
          setSubmitting(false);
          return;
        }
        customAnswers[field.label] = Boolean(val);
      } else {
        const str = typeof val === "string" ? val.trim() : "";
        if (field.required && !str) {
          setSubmitError(`Please fill in "${field.label}".`);
          setSubmitting(false);
          return;
        }
        if (str) customAnswers[field.label] = str;
      }
    }

    try {
      const res = await fetch("/api/marketing/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          referralCode: referral.referralCode,
          name,
          email,
          phone,
          college: referral.formConfig.showCollege ? college || null : null,
          rollNumber: referral.formConfig.showRollNumber
            ? rollNumber || null
            : null,
          year: referral.formConfig.showYear ? year || null : null,
          campaignId: campaignId || null,
          customAnswers,
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Could not submit your details.");
      }

      if (referral.postSubmitRedirectUrl) {
        window.location.replace(referral.postSubmitRedirectUrl);
        return;
      }

      setSubmitted({
        message:
          json.message || "Thank you! Your details have been submitted.",
        selectedEventId: campaignId,
      });
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Something went wrong. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (referral.status === "loading") {
    return (
      <div className={styles.page}>
        <div className={styles.card} style={{ alignItems: "center", textAlign: "center" }}>
          <Loader2 size={28} color="#f97316" />
          <p className={styles.subtitle}>Verifying FED KIIT referral link...</p>
        </div>
      </div>
    );
  }

  if (referral.status === "redirecting") {
    return (
      <div className={styles.page}>
        <div className={styles.card} style={{ alignItems: "center", textAlign: "center" }}>
          <Loader2 size={28} color="#f97316" />
          <h1 className={styles.title}>
            Opening <span>FED KIIT</span> Form...
          </h1>
          <p className={styles.subtitle}>
            Invited by {referral.referredByFirstName}. Redirecting you to the
            Google Form with your referral automatically applied.
          </p>
          <a
            href={referral.redirectUrl}
            className={styles.submitBtn}
            style={{ textDecoration: "none" }}
          >
            <span>Open Form Now</span>
            <ArrowRight size={16} />
          </a>
        </div>
      </div>
    );
  }

  if (referral.status === "invalid") {
    return (
      <div className={styles.page}>
        <div className={styles.card}>
          <div className={styles.invalidIcon}>
            <AlertCircle size={26} />
          </div>
          <h1 className={styles.title}>
            Invalid <span>Referral Link</span>
          </h1>
          <p className={styles.subtitle}>{referral.reason}</p>
          <Link href="/Events" className={styles.secondaryLink}>
            <span>Explore FED KIIT Events</span>
            <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    );
  }

  if (submitted) {
    const targetHref = submitted.selectedEventId
      ? `/Events/${submitted.selectedEventId}`
      : "/Events";

    return (
      <div className={styles.page}>
        <div className={styles.card}>
          <div className={styles.successIcon}>
            <CheckCircle2 size={28} />
          </div>
          <h1 className={styles.title}>
            You&apos;re <span>Connected!</span>
          </h1>
          <p className={styles.subtitle}>{submitted.message}</p>
          <p className={styles.subtitle}>
            Ready to participate? Register for upcoming FED KIIT events using the
            same email address or phone number to complete your registration.
          </p>
          <Link href={targetHref} className={styles.submitBtn} style={{ textDecoration: "none" }}>
            <span>
              {submitted.selectedEventId
                ? "Proceed to Event Registration"
                : "Browse & Register for Events"}
            </span>
            <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    );
  }

  const fc = referral.formConfig;

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <span className={styles.badge}>
          <Sparkles size={13} />
          <span>FED KIIT Official Referral</span>
        </span>

        <div>
          <h1 className={styles.title}>{fc.title}</h1>
          <p className={styles.subtitle}>
            Invited by {referral.referredByFirstName} from the FED KIIT team.{" "}
            {fc.description}
          </p>
        </div>

        {submitError && <div className={styles.errorBox}>{submitError}</div>}

        <form className={styles.form} onSubmit={handleSubmit}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="lead-name">
              Full Name <span>*</span>
            </label>
            <input
              id="lead-name"
              type="text"
              className={styles.input}
              placeholder="Enter your full name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={2}
              maxLength={120}
            />
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="lead-email">
              Email Address <span>*</span>
            </label>
            <input
              id="lead-email"
              type="email"
              className={styles.input}
              placeholder="yourname@kiit.ac.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              maxLength={160}
            />
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="lead-phone">
              Phone / WhatsApp Number <span>*</span>
            </label>
            <input
              id="lead-phone"
              type="tel"
              className={styles.input}
              placeholder="10-digit mobile number"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required
              minLength={7}
              maxLength={25}
            />
          </div>

          {fc.showEventPicker && referral.events.length > 0 && (
            <div className={styles.field}>
              <label className={styles.label} htmlFor="lead-event">
                Interested Event (Optional)
              </label>
              <select
                id="lead-event"
                className={styles.select}
                value={campaignId}
                onChange={(e) => setCampaignId(e.target.value)}
              >
                <option value="">General / All Upcoming FED Events</option>
                {referral.events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {(fc.showCollege || fc.showRollNumber) && (
            <div className={fc.showCollege && fc.showRollNumber ? styles.rowTwo : undefined}>
              {fc.showCollege && (
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="lead-college">
                    College / School
                  </label>
                  <input
                    id="lead-college"
                    type="text"
                    className={styles.input}
                    placeholder="KIIT University"
                    value={college}
                    onChange={(e) => setCollege(e.target.value)}
                    maxLength={120}
                  />
                </div>
              )}

              {fc.showRollNumber && (
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="lead-roll">
                    Roll Number (Optional)
                  </label>
                  <input
                    id="lead-roll"
                    type="text"
                    className={styles.input}
                    placeholder="e.g. 2405XXXX"
                    value={rollNumber}
                    onChange={(e) => setRollNumber(e.target.value)}
                    maxLength={40}
                  />
                </div>
              )}
            </div>
          )}

          {fc.showYear && (
            <div className={styles.field}>
              <label className={styles.label} htmlFor="lead-year">
                Year of Study (Optional)
              </label>
              <select
                id="lead-year"
                className={styles.select}
                value={year}
                onChange={(e) => setYear(e.target.value)}
              >
                <option value="">Select year</option>
                <option value="1st Year">1st Year</option>
                <option value="2nd Year">2nd Year</option>
                <option value="3rd Year">3rd Year</option>
                <option value="4th Year">4th Year</option>
                <option value="Other">Other</option>
              </select>
            </div>
          )}

          {/* Dynamic Admin-Configured Custom Questions */}
          {fc.customFields.map((field) => {
            const val = customValues[field.id];
            if (field.type === "checkbox") {
              return (
                <label
                  key={field.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.55rem",
                    fontSize: "0.86rem",
                    color: "#e5e7eb",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(val)}
                    onChange={(e) =>
                      setCustomValues((prev) => ({
                        ...prev,
                        [field.id]: e.target.checked,
                      }))
                    }
                    style={{ accentColor: "#f97316", width: 16, height: 16 }}
                  />
                  <span>
                    {field.label} {field.required && <span style={{ color: "#f97316" }}>*</span>}
                  </span>
                </label>
              );
            }

            return (
              <div key={field.id} className={styles.field}>
                <label className={styles.label} htmlFor={`custom-${field.id}`}>
                  {field.label} {field.required && <span>*</span>}
                </label>

                {field.type === "select" ? (
                  <select
                    id={`custom-${field.id}`}
                    className={styles.select}
                    value={typeof val === "string" ? val : ""}
                    onChange={(e) =>
                      setCustomValues((prev) => ({
                        ...prev,
                        [field.id]: e.target.value,
                      }))
                    }
                    required={field.required}
                  >
                    <option value="">Select an option</option>
                    {(field.options ?? []).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                ) : field.type === "textarea" ? (
                  <textarea
                    id={`custom-${field.id}`}
                    className={styles.input}
                    style={{ minHeight: "76px", resize: "vertical" }}
                    placeholder={field.placeholder || ""}
                    value={typeof val === "string" ? val : ""}
                    onChange={(e) =>
                      setCustomValues((prev) => ({
                        ...prev,
                        [field.id]: e.target.value,
                      }))
                    }
                    required={field.required}
                    maxLength={500}
                  />
                ) : (
                  <input
                    id={`custom-${field.id}`}
                    type={field.type === "number" ? "number" : "text"}
                    className={styles.input}
                    placeholder={field.placeholder || ""}
                    value={typeof val === "string" ? val : ""}
                    onChange={(e) =>
                      setCustomValues((prev) => ({
                        ...prev,
                        [field.id]: e.target.value,
                      }))
                    }
                    required={field.required}
                    maxLength={250}
                  />
                )}
              </div>
            );
          })}

          <button
            type="submit"
            className={styles.submitBtn}
            disabled={submitting}
          >
            {submitting ? (
              <>
                <Loader2 size={16} />
                <span>Submitting...</span>
              </>
            ) : (
              <>
                <span>{fc.submitLabel}</span>
                <ArrowRight size={16} />
              </>
            )}
          </button>

          <p className={styles.hint}>
            Use the same email or phone number when registering on fedkiit.com.
          </p>
        </form>
      </div>
    </div>
  );
}
