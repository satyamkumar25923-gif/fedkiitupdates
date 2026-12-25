"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Code2,
  Copy,
  ExternalLink,
  KeyRound,
  Plus,
  RefreshCw,
  Save,
  Settings,
  Sliders,
  Trash2,
} from "lucide-react";

import type {
  CustomFieldType,
  CustomFormField,
  MarketingConfigData,
  MarketingEventOption,
  MarketingLeadMode,
  NativeFormConfig,
} from "@/lib/types/marketing";
import styles from "./MarketingDashboard.module.scss";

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

type Props = {
  events: MarketingEventOption[];
  onSaved?: (msg: string) => void;
};

export default function GoogleFormSettingsPanel({ events, onSaved }: Props) {
  const [config, setConfig] = useState<MarketingConfigData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [error, setError] = useState("");
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Editable form state
  const [mode, setMode] = useState<MarketingLeadMode>("NATIVE");
  const [googleFormUrl, setGoogleFormUrl] = useState("");
  const [refEntryId, setRefEntryId] = useState("");
  const [activeCampaignId, setActiveCampaignId] = useState("");
  const [nativeForm, setNativeForm] = useState<NativeFormConfig>(DEFAULT_FORM_CONFIG);
  const [savingForm, setSavingForm] = useState(false);

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://www.fedkiit.com";
  const webhookUrl = `${origin}/api/marketing/webhook/google-form`;

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/marketing/admin/config", {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Could not load Google Form settings");
      }
      const d = json.data as MarketingConfigData;
      setConfig(d);
      setMode(d.mode);
      setGoogleFormUrl(d.googleFormUrl);
      setRefEntryId(d.googleFormRefEntryId);
      setActiveCampaignId(d.activeCampaignId);
      if (d.nativeFormConfig) {
        setNativeForm(d.nativeFormConfig);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadConfig();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadConfig]);

  // Auto-extract entry.XXXXX if admin pastes a Google Forms "Get pre-filled link"
  const handleFormUrlChange = (val: string) => {
    setGoogleFormUrl(val);
    try {
      const parsed = new URL(val.trim());
      for (const [key] of parsed.searchParams.entries()) {
        if (/^entry\.\d+$/.test(key)) {
          setRefEntryId(key);
          break;
        }
      }
    } catch {
      // Not a complete URL yet
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/marketing/admin/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          googleFormUrl,
          googleFormRefEntryId: refEntryId,
          activeCampaignId: activeCampaignId || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Could not save settings");
      }
      const d = json.data as MarketingConfigData;
      setConfig(d);
      setMode(d.mode);
      setGoogleFormUrl(d.googleFormUrl);
      setRefEntryId(d.googleFormRefEntryId);
      setActiveCampaignId(d.activeCampaignId);
      if (d.nativeFormConfig) {
        setNativeForm(d.nativeFormConfig);
      }
      onSaved?.(json.message || "Google Form settings saved!");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveNativeForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingForm(true);
    setError("");
    try {
      const cleanedFields: CustomFormField[] = nativeForm.customFields
        .filter((f) => f.label.trim().length > 0)
        .map((f, idx) => ({
          ...f,
          id: f.id || `field_${idx + 1}`,
          label: f.label.trim(),
          placeholder: f.placeholder?.trim() || "",
          options:
            f.type === "select"
              ? (f.options ?? []).map((o) => o.trim()).filter(Boolean)
              : undefined,
        }));

      const res = await fetch("/api/marketing/admin/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nativeFormConfig: {
            ...nativeForm,
            customFields: cleanedFields,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Could not save form customization");
      }
      const d = json.data as MarketingConfigData;
      setConfig(d);
      if (d.nativeFormConfig) setNativeForm(d.nativeFormConfig);
      onSaved?.("Built-in Lead Form customization saved!");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSavingForm(false);
    }
  };

  const addCustomField = () => {
    setNativeForm((prev) => ({
      ...prev,
      customFields: [
        ...prev.customFields,
        {
          id: `field_${Date.now().toString(36)}`,
          label: "",
          type: "text",
          placeholder: "",
          required: false,
          options: [],
        },
      ],
    }));
  };

  const updateCustomField = (
    idx: number,
    patch: Partial<CustomFormField>,
  ) => {
    setNativeForm((prev) => ({
      ...prev,
      customFields: prev.customFields.map((f, i) =>
        i === idx ? { ...f, ...patch } : f,
      ),
    }));
  };

  const moveCustomField = (idx: number, dir: -1 | 1) => {
    setNativeForm((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.customFields.length) return prev;
      const next = [...prev.customFields];
      const temp = next[idx]!;
      next[idx] = next[target]!;
      next[target] = temp;
      return { ...prev, customFields: next };
    });
  };

  const removeCustomField = (idx: number) => {
    setNativeForm((prev) => ({
      ...prev,
      customFields: prev.customFields.filter((_, i) => i !== idx),
    }));
  };

  const handleRotateSecret = async () => {
    if (
      !window.confirm(
        "Rotate webhook secret? Any existing Google Apps Script will need the new secret.",
      )
    ) {
      return;
    }
    setRotating(true);
    setError("");
    try {
      const res = await fetch("/api/marketing/admin/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rotateWebhookSecret: true }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Could not rotate secret");
      }
      setConfig(json.data as MarketingConfigData);
      onSaved?.("Webhook secret rotated. Paste the updated script into Google Forms.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rotate secret");
    } finally {
      setRotating(false);
    }
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(key);
      setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const previewRedirectUrl = useMemo(() => {
    if (!googleFormUrl.trim()) return "";
    try {
      const u = new URL(googleFormUrl.trim());
      const clean = new URL(`${u.origin}${u.pathname}`);
      if (refEntryId.trim() && /^entry\.\d+$/.test(refEntryId.trim())) {
        clean.searchParams.set("usp", "pp_url");
        clean.searchParams.set(refEntryId.trim(), "FED-SAMPLE");
      }
      return clean.toString();
    } catch {
      return "";
    }
  }, [googleFormUrl, refEntryId]);

  const settingsDirty = useMemo(() => {
    if (!config) return false;
    return (
      mode !== config.mode ||
      googleFormUrl !== config.googleFormUrl ||
      refEntryId !== config.googleFormRefEntryId ||
      activeCampaignId !== config.activeCampaignId
    );
  }, [config, mode, googleFormUrl, refEntryId, activeCampaignId]);

  const formDirty = useMemo(() => {
    if (!config?.nativeFormConfig) return false;
    return (
      JSON.stringify(nativeForm) !== JSON.stringify(config.nativeFormConfig)
    );
  }, [config, nativeForm]);

  const appsScriptCode = useMemo(() => {
    const secret = config?.webhookSecret || "YOUR_WEBHOOK_SECRET";
    return `// FED KIIT Marketing Lead Sync — Google Forms Apps Script
// 1. Open your Google Form -> click the 3 dots (⋮) -> "Script editor"
// 2. Paste this script and click Save
// 3. Click Triggers (clock icon on left) -> "+ Add Trigger"
//    Function: onFormSubmit | Event source: From form | Event type: On form submit

const WEBHOOK_URL = "${webhookUrl}";
const WEBHOOK_SECRET = "${secret}";

function onFormSubmit(e) {
  const responses = e.response.getItemResponses();
  const payload = {
    referralCode: "",
    name: "",
    email: e.response.getRespondentEmail() || "",
    phone: "",
    college: "",
    rollNumber: "",
    year: ""
  };

  responses.forEach(function (item) {
    const title = (item.getItem().getTitle() || "").toLowerCase();
    const val = String(item.getResponse() || "").trim();
    if (!val) return;

    if (title.includes("referral") || title.includes("ref code")) {
      payload.referralCode = val;
    } else if (title.includes("email") || title.includes("mail")) {
      payload.email = val;
    } else if (title.includes("phone") || title.includes("mobile") || title.includes("whatsapp") || title.includes("contact")) {
      payload.phone = val;
    } else if (title.includes("roll")) {
      payload.rollNumber = val;
    } else if (title.includes("college") || title.includes("school") || title.includes("institute")) {
      payload.college = val;
    } else if (title.includes("year") || title.includes("semester")) {
      payload.year = val;
    } else if (
      title.includes("name") &&
      !title.includes("team") &&
      !title.includes("event") &&
      !title.includes("hostel") &&
      !payload.name
    ) {
      payload.name = val;
    }
  });

  if (!payload.referralCode || !payload.email || !payload.name || !payload.phone) {
    Logger.log("Skipping row — missing referralCode, name, email, or phone: " + JSON.stringify(payload));
    return;
  }

  const options = {
    method: "post",
    contentType: "application/json",
    headers: { "x-marketing-webhook-secret": WEBHOOK_SECRET },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };

  const res = UrlFetchApp.fetch(WEBHOOK_URL, options);
  Logger.log("FED KIIT Webhook (" + res.getResponseCode() + "): " + res.getContentText());
}`;
  }, [webhookUrl, config?.webhookSecret]);

  if (loading) {
    return <div className={styles.stateBox}>Loading Google Form settings...</div>;
  }

  const showGoogleFormUrl =
    mode === "GOOGLE_FORM" || mode === "CAPTURE_AND_REDIRECT";
  const showRefEntryAndWebhook = mode === "GOOGLE_FORM";
  const showNativeFormBuilder =
    mode === "NATIVE" || mode === "CAPTURE_AND_REDIRECT";

  return (
    <div className={styles.groupsStack}>
      <div className={showRefEntryAndWebhook ? styles.twoCol : undefined}>
        {/* QR Destination & Active Event Card */}
        <form className={styles.card} onSubmit={handleSave}>
          <div className={styles.cardTitle}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
              <Settings size={17} color="#f97316" />
              <span>QR Destination &amp; Active Event</span>
            </span>
          </div>

          <p className={styles.subtitle} style={{ lineHeight: 1.5 }}>
            All member QR codes point to <span className={styles.mono}>/lead?ref=CODE</span>.
            Changing the mode or event below updates{" "}
            <strong style={{ color: "#fff" }}>
              every existing QR code automatically without reprinting.
            </strong>
          </p>

          {error && <div className={styles.errorBanner}>{error}</div>}

          <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
            <label className={styles.cellMuted} htmlFor="cfg-mode">
              QR Scan Destination Mode
            </label>
            <select
              id="cfg-mode"
              className={styles.select}
              value={mode}
              onChange={(e) => setMode(e.target.value as MarketingLeadMode)}
            >
              <option value="NATIVE">Built-in FED KIIT Lead Form Only (/lead)</option>
              <option value="CAPTURE_AND_REDIRECT">
                Capture Lead on FED KIIT → Auto-Redirect to Google Form (No Entry ID needed)
              </option>
              <option value="GOOGLE_FORM">
                Direct Redirect to Google Form (Requires Entry ID + Apps Script)
              </option>
            </select>
          </div>

          {showGoogleFormUrl && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
              <label className={styles.cellMuted} htmlFor="cfg-gform-url">
                {showRefEntryAndWebhook
                  ? 'Google Form URL (or paste a "Get pre-filled link" to auto-detect Entry ID)'
                  : "Google Form URL"}
              </label>
              <input
                id="cfg-gform-url"
                type="url"
                className={styles.input}
                placeholder="https://docs.google.com/forms/d/e/1FAIpQL.../viewform"
                value={googleFormUrl}
                onChange={(e) => handleFormUrlChange(e.target.value)}
              />
            </div>
          )}

          {showRefEntryAndWebhook && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
              <label className={styles.cellMuted} htmlFor="cfg-entry-id">
                Referral Code Field Entry ID (from Google Form pre-filled link)
              </label>
              <input
                id="cfg-entry-id"
                type="text"
                className={styles.input}
                placeholder="entry.123456789"
                value={refEntryId}
                onChange={(e) => setRefEntryId(e.target.value)}
              />
              <span className={styles.cellMuted}>
                In Google Forms: add a short-answer question titled &ldquo;Referral Code&rdquo; →
                click ⋮ → <em>Get pre-filled link</em> → type TEST in Referral Code → copy link and
                paste it above. We auto-fill <span className={styles.mono}>entry.XXXXX</span>!
              </span>
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
            <label className={styles.cellMuted} htmlFor="cfg-campaign">
              Active Event / Campaign (auto-tags incoming leads)
            </label>
            <select
              id="cfg-campaign"
              className={styles.select}
              value={activeCampaignId}
              onChange={(e) => setActiveCampaignId(e.target.value)}
            >
              <option value="">General / No specific event</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title}
                </option>
              ))}
            </select>
          </div>

          {showGoogleFormUrl && previewRedirectUrl && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
              <span className={styles.cellMuted}>Sample Redirect Preview:</span>
              <div className={styles.referralLinkBox}>
                <span style={{ flex: 1 }}>{previewRedirectUrl}</span>
                <a
                  href={previewRedirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.btnGhostSmall}
                  title="Test redirect in new tab"
                >
                  <ExternalLink size={13} />
                </a>
              </div>
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: "0.6rem" }}>
            {settingsDirty && (
              <span style={{ fontSize: "0.78rem", color: "#fbbf24" }}>
                Unsaved changes
              </span>
            )}
            <button
              type="submit"
              className={styles.btnPrimary}
              disabled={saving}
            >
              <Save size={15} />
              <span>{saving ? "Saving..." : "Save Settings"}</span>
            </button>
          </div>
        </form>

        {/* Webhook & Ready-to-Copy Google Apps Script — ONLY shown for Direct Google Form mode */}
        {showRefEntryAndWebhook && (
          <div className={styles.card}>
            <div className={styles.cardTitle}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
                <Code2 size={17} color="#f97316" />
                <span>Auto-Save Google Form Responses to Admin Spreadsheet</span>
              </span>
            </div>

            <p className={styles.subtitle} style={{ lineHeight: 1.5 }}>
              Paste this Apps Script once per Google Form so every submission automatically
              saves to MongoDB, appears grouped by Marketing Member in the{" "}
              <strong style={{ color: "#fff" }}>Leads Spreadsheet</strong>, and auto-converts
              when they register on FED KIIT.
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
              <span className={styles.cellMuted}>Webhook Endpoint URL</span>
              <div className={styles.referralLinkBox}>
                <span className={styles.mono} style={{ flex: 1 }}>
                  {webhookUrl}
                </span>
                <button
                  type="button"
                  className={styles.btnGhostSmall}
                  onClick={() => void copyText("url", webhookUrl)}
                >
                  {copiedField === "url" ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copiedField === "url" ? "Copied" : "Copy"}</span>
                </button>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
              <span className={styles.cellMuted}>
                Webhook Secret Header (<span className={styles.mono}>x-marketing-webhook-secret</span>)
              </span>
              <div className={styles.referralLinkBox}>
                <KeyRound size={14} color="#fb923c" />
                <span className={styles.mono} style={{ flex: 1 }}>
                  {config?.webhookSecret || "—"}
                </span>
                <button
                  type="button"
                  className={styles.btnGhostSmall}
                  onClick={() => void copyText("secret", config?.webhookSecret ?? "")}
                >
                  {copiedField === "secret" ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copiedField === "secret" ? "Copied" : "Copy"}</span>
                </button>
                <button
                  type="button"
                  className={styles.btnGhostSmall}
                  disabled={rotating}
                  onClick={() => void handleRotateSecret()}
                >
                  <RefreshCw size={13} />
                  <span>{rotating ? "..." : "Rotate"}</span>
                </button>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span className={styles.cellMuted}>
                  Ready-to-Paste Google Apps Script (pre-filled with your URL &amp; Secret)
                </span>
                <button
                  type="button"
                  className={styles.btnPrimary}
                  onClick={() => void copyText("script", appsScriptCode)}
                >
                  {copiedField === "script" ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedField === "script" ? "Script Copied!" : "Copy Apps Script"}</span>
                </button>
              </div>

              <pre
                style={{
                  background: "#0c0c10",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: "10px",
                  padding: "0.85rem",
                  fontSize: "0.74rem",
                  lineHeight: 1.5,
                  color: "#d1d5db",
                  overflowX: "auto",
                  maxHeight: "260px",
                  overflowY: "auto",
                  margin: 0,
                }}
              >
                <code>{appsScriptCode}</code>
              </pre>
            </div>
          </div>
        )}
      </div>

      {/* Built-in Lead Form Customizer — ONLY shown when Built-in Form is used */}
      {showNativeFormBuilder && (
        <form className={styles.card} onSubmit={handleSaveNativeForm}>
          <div className={styles.cardTitle}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
              <Sliders size={17} color="#f97316" />
              <span>Customize Built-in Lead Form (/lead)</span>
            </span>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={addCustomField}
              disabled={nativeForm.customFields.length >= 25}
            >
              <Plus size={14} />
              <span>Add Custom Question</span>
            </button>
          </div>

          <p className={styles.subtitle}>
            Customize the title, optional fields, and custom questions shown when students
            scan any marketer&apos;s QR code. Name, Email, and Phone are always collected for
            automatic conversion matching. Custom answers appear automatically in the
            Admin Spreadsheet and Excel Export.
          </p>

          <div className={styles.twoCol}>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
              <label className={styles.cellMuted} htmlFor="nf-title">
                Form Heading
              </label>
              <input
                id="nf-title"
                type="text"
                className={styles.input}
                value={nativeForm.title}
                onChange={(e) =>
                  setNativeForm((p) => ({ ...p, title: e.target.value }))
                }
                maxLength={120}
                required
              />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
              <label className={styles.cellMuted} htmlFor="nf-submit">
                Submit Button Text
              </label>
              <input
                id="nf-submit"
                type="text"
                className={styles.input}
                value={nativeForm.submitLabel}
                onChange={(e) =>
                  setNativeForm((p) => ({ ...p, submitLabel: e.target.value }))
                }
                maxLength={60}
                required
              />
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
            <label className={styles.cellMuted} htmlFor="nf-desc">
              Form Description / Instructions
            </label>
            <textarea
              id="nf-desc"
              className={styles.textarea}
              style={{ minHeight: "64px" }}
              value={nativeForm.description}
              onChange={(e) =>
                setNativeForm((p) => ({ ...p, description: e.target.value }))
              }
              maxLength={400}
            />
          </div>

          {/* Toggle built-in optional fields */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.85rem" }}>
            {(
              [
                ["showEventPicker", "Show Event Selector"],
                ["showCollege", "Show College / School"],
                ["showRollNumber", "Show Roll Number"],
                ["showYear", "Show Year of Study"],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className={styles.btnSecondary}
                style={{ userSelect: "none", gap: "0.45rem" }}
              >
                <input
                  type="checkbox"
                  checked={nativeForm[key]}
                  onChange={(e) =>
                    setNativeForm((p) => ({ ...p, [key]: e.target.checked }))
                  }
                  style={{ accentColor: "#f97316" }}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          {/* Custom Questions List */}
          {nativeForm.customFields.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
              <span className={styles.cellMuted}>
                Custom Questions ({nativeForm.customFields.length})
              </span>
              {nativeForm.customFields.map((field, idx) => (
                <div
                  key={field.id}
                  style={{
                    background: "#16161c",
                    border: "1px solid rgba(255,255,255,0.08)",
                    borderRadius: "10px",
                    padding: "0.75rem",
                    display: "flex",
                    flexDirection: "column",
                    gap: "0.55rem",
                  }}
                >
                  <div className={styles.filterRow}>
                    <input
                      type="text"
                      className={styles.input}
                      style={{ flex: "2 1 200px" }}
                      placeholder="Question label (e.g. Branch, Hostel, T-Shirt Size)"
                      value={field.label}
                      onChange={(e) =>
                        updateCustomField(idx, { label: e.target.value })
                      }
                      required
                    />
                    <select
                      className={styles.select}
                      value={field.type}
                      onChange={(e) =>
                        updateCustomField(idx, {
                          type: e.target.value as CustomFieldType,
                        })
                      }
                    >
                      <option value="text">Short Text</option>
                      <option value="textarea">Paragraph</option>
                      <option value="number">Number</option>
                      <option value="select">Dropdown</option>
                      <option value="checkbox">Checkbox (Yes/No)</option>
                    </select>

                    <label
                      className={styles.btnGhostSmall}
                      style={{ userSelect: "none" }}
                    >
                      <input
                        type="checkbox"
                        checked={field.required}
                        onChange={(e) =>
                          updateCustomField(idx, { required: e.target.checked })
                        }
                        style={{ accentColor: "#f97316" }}
                      />
                      <span>Required</span>
                    </label>

                    <button
                      type="button"
                      className={styles.btnGhostSmall}
                      onClick={() => moveCustomField(idx, -1)}
                      disabled={idx === 0}
                      title="Move up"
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      className={styles.btnGhostSmall}
                      onClick={() => moveCustomField(idx, 1)}
                      disabled={idx === nativeForm.customFields.length - 1}
                      title="Move down"
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      className={styles.btnDanger}
                      onClick={() => removeCustomField(idx)}
                      title="Delete question"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>

                  {field.type === "select" ? (
                    <input
                      type="text"
                      className={styles.input}
                      placeholder="Dropdown options separated by commas (e.g. CSE, IT, ECE, Mechanical)"
                      value={(field.options ?? []).join(", ")}
                      onChange={(e) =>
                        updateCustomField(idx, {
                          options: e.target.value.split(","),
                        })
                      }
                    />
                  ) : field.type !== "checkbox" ? (
                    <input
                      type="text"
                      className={styles.input}
                      placeholder="Optional placeholder hint (e.g. Enter your branch)"
                      value={field.placeholder ?? ""}
                      onChange={(e) =>
                        updateCustomField(idx, { placeholder: e.target.value })
                      }
                    />
                  ) : null}
                </div>
              ))}
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: "0.6rem" }}>
            {formDirty && (
              <span style={{ fontSize: "0.78rem", color: "#fbbf24" }}>
                Unsaved changes
              </span>
            )}
            <button
              type="submit"
              className={styles.btnPrimary}
              disabled={savingForm}
            >
              <Save size={15} />
              <span>{savingForm ? "Saving Form..." : "Save Form Customization"}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
