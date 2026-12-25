"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
  Users,
} from "lucide-react";

import {
  CONVERSION_STATUS_LABELS,
  type MemberMarketingDashboardData,
} from "@/lib/types/marketing";
import { generateBrandedQr } from "./generateBrandedQr";
import styles from "./MarketingDashboard.module.scss";

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function MarketingMemberDashboard() {
  const [data, setData] = useState<MemberMarketingDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [selectedCampaign, setSelectedCampaign] = useState("");
  const [customQr, setCustomQr] = useState("");
  const [copied, setCopied] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const fetchDashboard = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    setError("");
    try {
      const res = await fetch("/api/marketing/my-dashboard", {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.message || "You do not have active marketing access.",
        );
      }
      setData(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchDashboard(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchDashboard]);

  const effectiveUrl = useMemo(() => {
    if (!data) return "";
    if (!selectedCampaign) return data.member.referralUrl;
    const sep = data.member.referralUrl.includes("?") ? "&" : "?";
    return `${data.member.referralUrl}${sep}event=${encodeURIComponent(selectedCampaign)}`;
  }, [data, selectedCampaign]);

  useEffect(() => {
    if (!effectiveUrl || !data) return;
    let active = true;
    generateBrandedQr(effectiveUrl, 512)
      .then((url) => {
        if (active) setCustomQr(url);
      })
      .catch(() => {
        if (active) setCustomQr("");
      });
    return () => {
      active = false;
    };
  }, [effectiveUrl, data]);

  const displayQr = customQr || data?.member.qrDataUrl || "";

  const handleCopy = async () => {
    if (!effectiveUrl) return;
    try {
      await navigator.clipboard.writeText(effectiveUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadQr = () => {
    if (!displayQr || !data) return;
    const safeName = data.member.name.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 32);
    const link = document.createElement("a");
    link.href = displayQr;
    link.download = `FED-Marketing-QR-${safeName}-${data.member.referralCode}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const filteredLeads = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.leads.filter((lead) => {
      if (statusFilter && lead.conversionStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        lead.name.toLowerCase().includes(q) ||
        lead.email.toLowerCase().includes(q) ||
        lead.phone.toLowerCase().includes(q) ||
        (lead.campaignName ?? "").toLowerCase().includes(q) ||
        (lead.matchedEventName ?? "").toLowerCase().includes(q)
      );
    });
  }, [data, search, statusFilter]);

  if (loading) {
    return (
      <div className={styles.container}>
        <div className={styles.stateBox}>Loading your Marketing Dashboard...</div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className={styles.container}>
        <div className={styles.errorBanner}>
          <span>{error || "Marketing dashboard unavailable."}</span>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          <h1 className={styles.title}>
            <span>My</span> Marketing
          </h1>
          <p className={styles.subtitle}>
            Share your QR code or referral link. Event registrations convert automatically.
          </p>
        </div>

        <button
          type="button"
          className={styles.btnSecondary}
          onClick={() => void fetchDashboard(true)}
          disabled={refreshing}
        >
          <RefreshCw size={14} />
          <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
        </button>
      </div>

      {/* QR Code & Referral Link Card */}
      <div className={styles.card}>
        <div className={styles.qrHero}>
          <div className={styles.qrBox}>
            <img
              src={displayQr}
              alt={`Marketing QR code for ${data.member.name}`}
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem", width: "100%" }}>
            <div>
              <div className={styles.cellMuted}>Referral code</div>
              <div className={styles.codeHero}>{data.member.referralCode}</div>
            </div>

            {data.campaigns.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                <label className={styles.cellMuted} htmlFor="member-campaign-select">
                  Optional: Pre-select an open event for your QR / link
                </label>
                <select
                  id="member-campaign-select"
                  className={styles.select}
                  value={selectedCampaign}
                  onChange={(e) => setSelectedCampaign(e.target.value)}
                >
                  <option value="">General FED KIIT Lead Form</option>
                  {data.campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={styles.referralLinkBox}>
              <span style={{ flex: 1 }}>{effectiveUrl}</span>
              <a
                href={effectiveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.btnGhostSmall}
                title="Preview lead form"
              >
                <ExternalLink size={13} />
              </a>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem" }}>
              <button
                type="button"
                className={styles.btnPrimary}
                onClick={handleDownloadQr}
              >
                <Download size={15} />
                <span>Download QR Code</span>
              </button>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => void handleCopy()}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                <span>{copied ? "Link Copied!" : "Copy Referral Link"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Personal Stats */}
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>
            <span>Total leads</span>
          </div>
          <div className={styles.kpiValue}>{data.stats.totalLeads}</div>
          <div className={styles.kpiSub}>Submitted via your link</div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>
            <span>Converted</span>
          </div>
          <div className={`${styles.kpiValue} ${styles.kpiSuccess}`}>
            {data.stats.convertedLeads}
          </div>
          <div className={styles.kpiSub}>Registered for an event</div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>
            <span>Pending</span>
          </div>
          <div className={`${styles.kpiValue} ${styles.kpiWarning}`}>
            {data.stats.pendingLeads}
          </div>
          <div className={styles.kpiSub}>Not registered yet</div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>
            <span>Conversion rate</span>
          </div>
          <div className={`${styles.kpiValue} ${styles.kpiOrange}`}>
            {data.stats.conversionRate}%
          </div>
          <div className={styles.kpiSub}>Converted / total</div>
        </div>
      </div>

      {/* Own Leads List */}
      <div className={styles.card}>
        <div className={styles.cardTitle}>
          <span>Your Attributed Leads ({filteredLeads.length})</span>
        </div>

        <div className={styles.filterRow}>
          <div className={styles.searchWrap}>
            <Search size={15} className={styles.searchIcon} />
            <input
              type="text"
              className={`${styles.input} ${styles.searchInput}`}
              placeholder="Search your leads by name, email, or phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            className={styles.select}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="CONVERTED">Converted</option>
            <option value="REVIEW_REQUIRED">Review Required</option>
          </select>
        </div>

        {filteredLeads.length === 0 ? (
          <div className={styles.stateBox}>
            <Users size={26} />
            <strong>No leads yet</strong>
            <span>
              Share your QR code above! Every person who scans and submits the form
              will appear here automatically.
            </span>
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Lead Name</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th>Event / Campaign</th>
                  <th>Status</th>
                  <th>Converted Date</th>
                  <th>Submitted</th>
                </tr>
              </thead>
              <tbody>
                {filteredLeads.map((lead) => (
                  <tr key={lead.id}>
                    <td>
                      <div className={styles.cellPrimary}>{lead.name}</div>
                      {lead.college && (
                        <div className={styles.cellMuted}>{lead.college}</div>
                      )}
                    </td>
                    <td>{lead.email}</td>
                    <td>{lead.phone}</td>
                    <td>{lead.matchedEventName || lead.campaignName || "General"}</td>
                    <td>
                      {lead.conversionStatus === "CONVERTED" && (
                        <span className={`${styles.badge} ${styles.badgeConverted}`}>
                          <CheckCircle2 size={12} />
                          {CONVERSION_STATUS_LABELS.CONVERTED}
                        </span>
                      )}
                      {lead.conversionStatus === "PENDING" && (
                        <span className={`${styles.badge} ${styles.badgePending}`}>
                          <Clock size={12} />
                          {CONVERSION_STATUS_LABELS.PENDING}
                        </span>
                      )}
                      {lead.conversionStatus === "REVIEW_REQUIRED" && (
                        <span className={`${styles.badge} ${styles.badgeReview}`}>
                          <AlertTriangle size={12} />
                          {CONVERSION_STATUS_LABELS.REVIEW_REQUIRED}
                        </span>
                      )}
                    </td>
                    <td>{formatDateTime(lead.convertedAt)}</td>
                    <td>{formatDateTime(lead.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
