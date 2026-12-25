"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Download, ExternalLink, X } from "lucide-react";

import type { MarketingEventOption } from "@/lib/types/marketing";
import { generateBrandedQr } from "./generateBrandedQr";
import styles from "./MarketingDashboard.module.scss";

type QrModalProps = {
  open: boolean;
  onClose: () => void;
  memberName: string;
  referralCode: string;
  baseReferralUrl: string;
  events: MarketingEventOption[];
};

export default function QrModal({
  open,
  onClose,
  memberName,
  referralCode,
  baseReferralUrl,
  events,
}: QrModalProps) {
  const [selectedEventId, setSelectedEventId] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [copied, setCopied] = useState(false);

  const effectiveUrl = selectedEventId
    ? `${baseReferralUrl}${baseReferralUrl.includes("?") ? "&" : "?"}event=${encodeURIComponent(selectedEventId)}`
    : baseReferralUrl;

  useEffect(() => {
    if (!open) return;
    let active = true;
    generateBrandedQr(effectiveUrl, 512)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [open, effectiveUrl]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(effectiveUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleDownload = () => {
    if (!qrDataUrl) return;
    const safeName = memberName.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 32);
    const link = document.createElement("a");
    link.href = qrDataUrl;
    link.download = `FED-QR-${safeName}-${referralCode}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <div className={styles.modalOverlay} onClick={onClose}>
      <div
        className={styles.modal}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`QR Code for ${memberName}`}
      >
        <div className={styles.modalHeader}>
          <div>
            <h3 className={styles.modalTitle}>{memberName}</h3>
            <span className={styles.mono}>{referralCode}</span>
          </div>
          <button
            type="button"
            className={styles.btnGhostSmall}
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
          <label className={styles.cellMuted} htmlFor="qr-campaign-select">
            Optional: pre-select an event campaign in this QR
          </label>
          <select
            id="qr-campaign-select"
            className={styles.select}
            value={selectedEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
          >
            <option value="">General FED KIIT Lead Form</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.title}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: "flex", justifyContent: "center" }}>
          <div className={styles.qrBox}>
            {qrDataUrl ? (
              <img src={qrDataUrl} alt={`Referral QR for ${memberName}`} />
            ) : (
              <span className={styles.cellMuted}>Generating QR...</span>
            )}
          </div>
        </div>

        <div className={styles.referralLinkBox}>
          <span style={{ flex: 1 }}>{effectiveUrl}</span>
          <a
            href={effectiveUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.btnGhostSmall}
            title="Open referral form"
          >
            <ExternalLink size={13} />
          </a>
        </div>

        <div className={styles.modalFooter}>
          <button
            type="button"
            className={styles.btnSecondary}
            onClick={handleCopy}
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}
            <span>{copied ? "Copied" : "Copy Link"}</span>
          </button>
          <button
            type="button"
            className={styles.btnPrimary}
            onClick={handleDownload}
            disabled={!qrDataUrl}
          >
            <Download size={15} />
            <span>Download QR</span>
          </button>
        </div>
      </div>
    </div>
  );
}
