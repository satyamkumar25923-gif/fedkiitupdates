"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  FileSpreadsheet,
  MessageSquare,
  PhoneCall,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";

import {
  CONVERSION_STATUS_LABELS,
  FOLLOW_UP_STATUSES,
  type EligibleOcMember,
  type FollowUpStatus,
  type GroupedMarketingLeads,
  type MarketingAnalyticsSummary,
  type MarketingEventOption,
  type MarketingLeadRow,
  type MarketingMemberSummary,
} from "@/lib/types/marketing";
import QrModal from "./QrModal";
import GoogleFormSettingsPanel from "./GoogleFormSettingsPanel";
import styles from "./MarketingDashboard.module.scss";

type AdminTab = "spreadsheet" | "pending" | "members" | "analytics" | "settings";

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatRole(access: string): string {
  return access
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function MarketingAdminDashboard() {
  const [activeTab, setActiveTab] = useState<AdminTab>("spreadsheet");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [toastMsg, setToastMsg] = useState("");

  // Data
  const [groups, setGroups] = useState<GroupedMarketingLeads[]>([]);
  const [analytics, setAnalytics] = useState<MarketingAnalyticsSummary | null>(null);
  const [events, setEvents] = useState<MarketingEventOption[]>([]);
  const [filteredLeadCount, setFilteredLeadCount] = useState(0);
  const [eligibleMembers, setEligibleMembers] = useState<EligibleOcMember[]>([]);
  const [marketingMembers, setMarketingMembers] = useState<MarketingMemberSummary[]>([]);

  // Filters
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [memberFilter, setMemberFilter] = useState("");
  const [campaignFilter, setCampaignFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [followUpFilter, setFollowUpFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [groupSort, setGroupSort] = useState<"name" | "leads" | "converted" | "rate">("name");
  const [ocSearch, setOcSearch] = useState("");

  // UI state
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [busyLeadId, setBusyLeadId] = useState<string | null>(null);

  // Modals
  const [qrTarget, setQrTarget] = useState<{
    name: string;
    referralCode: string;
    referralUrl: string;
  } | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<MarketingMemberSummary | null>(null);
  const [removeTarget, setRemoveTarget] = useState<MarketingMemberSummary | null>(null);
  const [deleteLeadTarget, setDeleteLeadTarget] = useState<MarketingLeadRow | null>(null);
  const [notesTarget, setNotesTarget] = useState<MarketingLeadRow | null>(null);
  const [notesDraft, setNotesDraft] = useState("");
  const [notesStatusDraft, setNotesStatusDraft] = useState<FollowUpStatus>("NOT_CONTACTED");

  // Debounce search input to prevent firing requests on every keystroke
  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(id);
  }, [search]);

  // Close open modals with Escape
  useEffect(() => {
    if (!notesTarget && !revokeTarget && !removeTarget && !deleteLeadTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setNotesTarget(null);
      setRevokeTarget(null);
      setRemoveTarget(null);
      setDeleteLeadTarget(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [notesTarget, revokeTarget, removeTarget, deleteLeadTarget]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? "" : prev)), 3200);
  }, []);

  const buildLeadsQuery = useCallback(
    (forcePending = false) => {
      const sp = new URLSearchParams();
      if (debouncedSearch.trim()) sp.set("search", debouncedSearch.trim());
      if (memberFilter) sp.set("memberId", memberFilter);
      if (campaignFilter) sp.set("campaignId", campaignFilter);
      const effectiveStatus = forcePending ? "PENDING" : statusFilter;
      if (effectiveStatus) sp.set("conversionStatus", effectiveStatus);
      if (followUpFilter) sp.set("followUpStatus", followUpFilter);
      if (dateFrom) sp.set("dateFrom", dateFrom);
      if (dateTo) sp.set("dateTo", dateTo);
      sp.set("groupSort", groupSort);
      return sp.toString();
    },
    [
      debouncedSearch,
      memberFilter,
      campaignFilter,
      statusFilter,
      followUpFilter,
      dateFrom,
      dateTo,
      groupSort,
    ],
  );

  const fetchMembers = useCallback(async (signal?: AbortSignal) => {
    try {
      const membersRes = await fetch("/api/marketing/admin/members", {
        cache: "no-store",
        signal,
      });
      if (membersRes.status === 401 || membersRes.status === 403) return;
      const membersJson = await membersRes.json();
      if (!membersRes.ok || !membersJson.success) {
        throw new Error(membersJson.message || "Failed to load marketing members");
      }
      setEligibleMembers(membersJson.data.eligibleMembers ?? []);
      setMarketingMembers(membersJson.data.marketingMembers ?? []);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      setError(err instanceof Error ? err.message : "Failed to load members");
    }
  }, []);

  const fetchLeads = useCallback(
    async (silent = false, signal?: AbortSignal) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      setError("");

      try {
        const qs = buildLeadsQuery(activeTab === "pending");
        const leadsRes = await fetch(`/api/marketing/admin/leads?${qs}`, {
          cache: "no-store",
          signal,
        });

        if (leadsRes.status === 401 || leadsRes.status === 403) {
          setError("You do not have admin permission to view Marketing Management.");
          return;
        }

        const leadsJson = await leadsRes.json();
        if (!leadsRes.ok || !leadsJson.success) {
          throw new Error(leadsJson.message || "Failed to load marketing leads");
        }

        setGroups(leadsJson.data.groups ?? []);
        setAnalytics(leadsJson.data.analytics ?? null);
        setEvents(leadsJson.data.events ?? []);
        setFilteredLeadCount(leadsJson.data.filteredLeadCount ?? 0);
        setLastUpdated(new Date());
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Failed to load data");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [buildLeadsQuery, activeTab],
  );

  const fetchAllData = useCallback(
    async (silent = false) => {
      await Promise.all([fetchLeads(silent), fetchMembers()]);
    },
    [fetchLeads, fetchMembers],
  );

  // Initial members load
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetchMembers(controller.signal);
    }, 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [fetchMembers]);

  // Refetch only leads when search/filter/tab changes (with AbortController)
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetchLeads(false, controller.signal);
    }, 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [fetchLeads]);

  // Periodic polling paused when tab is hidden
  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void fetchLeads(true);
    }, 30_000);
    return () => clearInterval(id);
  }, [autoRefresh, fetchLeads]);

  const handleAssignMember = async (userId: string) => {
    setBusyMemberId(userId);
    setError("");
    try {
      const res = await fetch("/api/marketing/admin/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Could not assign marketing role");
      }
      showToast(json.message || "Marketing role assigned");
      await fetchAllData(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to assign role");
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleRevokeConfirmed = async () => {
    if (!revokeTarget) return;
    setBusyMemberId(revokeTarget.userId);
    setError("");
    try {
      const res = await fetch(
        `/api/marketing/admin/members/${encodeURIComponent(revokeTarget.userId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "revoke" }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Could not revoke marketing role");
      }
      showToast(json.message || "Marketing role revoked");
      setRevokeTarget(null);
      await fetchAllData(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to revoke role");
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleRemoveConfirmed = async () => {
    if (!removeTarget) return;
    setBusyMemberId(removeTarget.userId);
    setError("");
    try {
      const res = await fetch(
        `/api/marketing/admin/members/${encodeURIComponent(removeTarget.userId)}`,
        {
          method: "DELETE",
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Could not remove marketing member");
      }
      showToast(json.message || "Marketing member removed");
      setRemoveTarget(null);
      await fetchAllData(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove member");
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleInlineFollowUpChange = async (
    leadId: string,
    followUpStatus: FollowUpStatus,
  ) => {
    setBusyLeadId(leadId);
    try {
      const res = await fetch(
        `/api/marketing/admin/leads/${encodeURIComponent(leadId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ followUpStatus }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Failed to update follow-up status");
      }
      setGroups((prev) =>
        prev.map((g) => ({
          ...g,
          leads: g.leads.map((l) =>
            l.id === leadId
              ? {
                ...l,
                followUpStatus: json.data.followUpStatus,
                lastFollowedUpAt: json.data.lastFollowedUpAt,
              }
              : l,
          ),
        })),
      );
      showToast("Follow-up status updated");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update follow-up");
    } finally {
      setBusyLeadId(null);
    }
  };

  const handleSaveNotes = async () => {
    if (!notesTarget) return;
    setBusyLeadId(notesTarget.id);
    try {
      const res = await fetch(
        `/api/marketing/admin/leads/${encodeURIComponent(notesTarget.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            followUpStatus: notesStatusDraft,
            followUpNotes: notesDraft,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Failed to save notes");
      }
      setGroups((prev) =>
        prev.map((g) => ({
          ...g,
          leads: g.leads.map((l) =>
            l.id === notesTarget.id
              ? {
                ...l,
                followUpStatus: json.data.followUpStatus,
                followUpNotes: json.data.followUpNotes,
                lastFollowedUpAt: json.data.lastFollowedUpAt,
              }
              : l,
          ),
        })),
      );
      setNotesTarget(null);
      showToast("Follow-up notes saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save notes");
    } finally {
      setBusyLeadId(null);
    }
  };

  const handleDismissReview = async (leadId: string) => {
    setBusyLeadId(leadId);
    try {
      const res = await fetch(
        `/api/marketing/admin/leads/${encodeURIComponent(leadId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dismissReview: true }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Failed to clear review flag");
      }
      showToast("Review flag cleared — lead returned to Pending");
      await fetchLeads(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update lead");
    } finally {
      setBusyLeadId(null);
    }
  };

  const handleDeleteLeadConfirmed = async () => {
    if (!deleteLeadTarget) return;
    setBusyLeadId(deleteLeadTarget.id);
    try {
      const res = await fetch(
        `/api/marketing/admin/leads/${encodeURIComponent(deleteLeadTarget.id)}`,
        { method: "DELETE" },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Failed to delete lead");
      }
      showToast(json.message || "Lead deleted");
      setDeleteLeadTarget(null);
      await fetchAllData(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete lead");
    } finally {
      setBusyLeadId(null);
    }
  };

  const handleExportExcel = async () => {
    try {
      const qs = buildLeadsQuery(activeTab === "pending");
      const res = await fetch(`/api/marketing/admin/leads/export?${qs}`);
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `FED-KIIT-Marketing-Leads-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not export spreadsheet");
    }
  };

  const toggleGroup = (memberId: string) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [memberId]: !(prev[memberId] ?? true),
    }));
  };

  const setAllCollapsed = (collapsed: boolean) => {
    const next: Record<string, boolean> = {};
    for (const g of groups) next[g.marketingMemberId] = collapsed;
    setCollapsedGroups(next);
  };

  const filteredOcMembers = useMemo(() => {
    const q = ocSearch.trim().toLowerCase();
    if (!q) return eligibleMembers;
    return eligibleMembers.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.access.toLowerCase().includes(q),
    );
  }, [eligibleMembers, ocSearch]);

  const clearFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setMemberFilter("");
    setCampaignFilter("");
    setStatusFilter("");
    setFollowUpFilter("");
    setDateFrom("");
    setDateTo("");
    setGroupSort("name");
  };

  return (
    <div className={styles.container}>
      {/* Header */}
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          <h1 className={styles.title}>
            <span>Marketing</span> Management
          </h1>
          <p className={styles.subtitle}>
            Manage OC marketers, referral QR codes, leads, and event conversions.
          </p>
        </div>

        <div className={styles.headerActions}>
          {lastUpdated && (
            <span className={styles.cellMuted}>
              Updated{" "}
              {lastUpdated.toLocaleTimeString("en-IN", {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })}
            </span>
          )}
          <label
            className={styles.btnSecondary}
            style={{ userSelect: "none", gap: "0.45rem" }}
          >
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              style={{ accentColor: "#f97316" }}
            />
            <span>Live Refresh (30s)</span>
          </label>
          <button
            type="button"
            className={styles.btnSecondary}
            onClick={() => void fetchAllData(true)}
            disabled={refreshing}
          >
            <RefreshCw size={14} />
            <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
          </button>
          <button
            type="button"
            className={styles.btnPrimary}
            onClick={() => void handleExportExcel()}
          >
            <Download size={14} />
            <span>Export Excel</span>
          </button>
        </div>
      </div>

      {/* Feedback banners */}
      {error && (
        <div className={styles.errorBanner}>
          <span>{error}</span>
          <button
            type="button"
            className={styles.btnGhostSmall}
            onClick={() => setError("")}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {toastMsg && (
        <div className={styles.successBanner}>
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Top KPI Bar */}
      {analytics && (
        <div className={styles.kpiGrid}>
          <div className={styles.kpiCard}>
            <div className={styles.kpiLabel}>
              <span>Active members</span>
            </div>
            <div className={styles.kpiValue}>
              {analytics.activeMarketingMembers}
            </div>
            <div className={styles.kpiSub}>
              {analytics.totalMarketingMembers} total assigned
            </div>
          </div>

          <div className={styles.kpiCard}>
            <div className={styles.kpiLabel}>
              <span>Total leads</span>
            </div>
            <div className={styles.kpiValue}>{analytics.totalLeads}</div>
            <div className={styles.kpiSub}>From QR referral links</div>
          </div>

          <div className={styles.kpiCard}>
            <div className={styles.kpiLabel}>
              <span>Converted</span>
            </div>
            <div className={`${styles.kpiValue} ${styles.kpiSuccess}`}>
              {analytics.convertedLeads}
            </div>
            <div className={styles.kpiSub}>Registered automatically</div>
          </div>

          <div className={styles.kpiCard}>
            <div className={styles.kpiLabel}>
              <span>Pending</span>
            </div>
            <div className={`${styles.kpiValue} ${styles.kpiWarning}`}>
              {analytics.pendingLeads}
            </div>
            <div className={styles.kpiSub}>
              {analytics.reviewLeads > 0
                ? `${analytics.reviewLeads} flagged for review`
                : "Awaiting registration"}
            </div>
          </div>

          <div className={styles.kpiCard}>
            <div className={styles.kpiLabel}>
              <span>Conversion rate</span>
            </div>
            <div className={`${styles.kpiValue} ${styles.kpiOrange}`}>
              {analytics.overallConversionRate}%
            </div>
            <div className={styles.kpiSub}>Converted / total</div>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className={styles.tabs}>
        <button
          type="button"
          className={`${styles.tabBtn} ${activeTab === "spreadsheet" ? styles.tabBtnActive : ""
            }`}
          onClick={() => setActiveTab("spreadsheet")}
        >
          <FileSpreadsheet size={15} />
          <span>Leads Spreadsheet</span>
          {analytics && (
            <span className={styles.tabCount}>{analytics.totalLeads}</span>
          )}
        </button>

        <button
          type="button"
          className={`${styles.tabBtn} ${activeTab === "pending" ? styles.tabBtnActive : ""
            }`}
          onClick={() => setActiveTab("pending")}
        >
          <PhoneCall size={15} />
          <span>Pending Follow-ups</span>
          {analytics && (
            <span className={styles.tabCount}>{analytics.pendingLeads}</span>
          )}
        </button>

        <button
          type="button"
          className={`${styles.tabBtn} ${activeTab === "members" ? styles.tabBtnActive : ""
            }`}
          onClick={() => setActiveTab("members")}
        >
          <UserCheck size={15} />
          <span>Members &amp; QR</span>
          {analytics && (
            <span className={styles.tabCount}>
              {analytics.activeMarketingMembers}
            </span>
          )}
        </button>

        <button
          type="button"
          className={`${styles.tabBtn} ${activeTab === "analytics" ? styles.tabBtnActive : ""
            }`}
          onClick={() => setActiveTab("analytics")}
        >
          <BarChart3 size={15} />
          <span>Analytics</span>
        </button>

        <button
          type="button"
          className={`${styles.tabBtn} ${activeTab === "settings" ? styles.tabBtnActive : ""
            }`}
          onClick={() => setActiveTab("settings")}
        >
          <Settings size={15} />
          <span>Form &amp; QR Settings</span>
        </button>
      </div>

      {/* TAB 1 & TAB 2: Centralized Grouped Leads Spreadsheet / Pending Follow-ups */}
      {(activeTab === "spreadsheet" || activeTab === "pending") && (
        <>
          <div className={styles.filterBar}>
            <div className={styles.filterRow}>
              <div className={styles.searchWrap}>
                <Search size={15} className={styles.searchIcon} />
                <input
                  type="text"
                  className={`${styles.input} ${styles.searchInput}`}
                  placeholder="Search leads by name, email, phone, roll no, or member..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              <select
                className={styles.select}
                value={memberFilter}
                onChange={(e) => setMemberFilter(e.target.value)}
                aria-label="Filter by marketing member"
              >
                <option value="">All Marketing Members</option>
                {marketingMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.referralCode})
                  </option>
                ))}
              </select>

              <select
                className={styles.select}
                value={campaignFilter}
                onChange={(e) => setCampaignFilter(e.target.value)}
                aria-label="Filter by event or campaign"
              >
                <option value="">All Events / Campaigns</option>
                <option value="GENERAL">General (No Event Selected)</option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title}
                  </option>
                ))}
              </select>

              {activeTab === "spreadsheet" && (
                <select
                  className={styles.select}
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  aria-label="Filter by conversion status"
                >
                  <option value="">All Conversion Statuses</option>
                  <option value="PENDING">Pending</option>
                  <option value="CONVERTED">Converted</option>
                  <option value="REVIEW_REQUIRED">Review Required</option>
                </select>
              )}

              <select
                className={styles.select}
                value={followUpFilter}
                onChange={(e) => setFollowUpFilter(e.target.value)}
                aria-label="Filter by follow-up status"
              >
                <option value="">All Follow-up Statuses</option>
                {FOLLOW_UP_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.filterRow} style={{ justifyContent: "space-between" }}>
              <div className={styles.quickPills}>
                {activeTab === "spreadsheet" && (
                  <>
                    <button
                      type="button"
                      className={`${styles.pill} ${statusFilter === "" ? styles.pillActive : ""}`}
                      onClick={() => setStatusFilter("")}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      className={`${styles.pill} ${statusFilter === "PENDING" ? styles.pillActive : ""}`}
                      onClick={() => setStatusFilter("PENDING")}
                    >
                      Pending Only
                    </button>
                    <button
                      type="button"
                      className={`${styles.pill} ${statusFilter === "CONVERTED" ? styles.pillActive : ""}`}
                      onClick={() => setStatusFilter("CONVERTED")}
                    >
                      Converted Only
                    </button>
                    <button
                      type="button"
                      className={`${styles.pill} ${statusFilter === "REVIEW_REQUIRED" ? styles.pillActive : ""}`}
                      onClick={() => setStatusFilter("REVIEW_REQUIRED")}
                    >
                      Needs Review
                    </button>
                  </>
                )}

                <input
                  type="date"
                  className={styles.input}
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  title="From date"
                />
                <span className={styles.cellMuted}>to</span>
                <input
                  type="date"
                  className={styles.input}
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  title="To date"
                />

                <select
                  className={styles.select}
                  value={groupSort}
                  onChange={(e) =>
                    setGroupSort(
                      e.target.value as "name" | "leads" | "converted" | "rate",
                    )
                  }
                  aria-label="Sort member groups"
                >
                  <option value="name">Sort Groups: A–Z</option>
                  <option value="leads">Sort Groups: Most Leads</option>
                  <option value="converted">Sort Groups: Most Converted</option>
                  <option value="rate">Sort Groups: Highest Rate</option>
                </select>
              </div>

              <div className={styles.quickPills}>
                <span className={styles.cellMuted}>
                  Showing {filteredLeadCount} lead{filteredLeadCount === 1 ? "" : "s"} in{" "}
                  {groups.length} group{groups.length === 1 ? "" : "s"}
                </span>
                <button
                  type="button"
                  className={styles.btnGhostSmall}
                  onClick={() => setAllCollapsed(false)}
                >
                  Expand All
                </button>
                <button
                  type="button"
                  className={styles.btnGhostSmall}
                  onClick={() => setAllCollapsed(true)}
                >
                  Collapse All
                </button>
                <button
                  type="button"
                  className={styles.btnGhostSmall}
                  onClick={clearFilters}
                >
                  Reset
                </button>
              </div>
            </div>
          </div>

          {loading ? (
            <div className={styles.stateBox}>Loading marketing leads...</div>
          ) : groups.length === 0 ? (
            <div className={styles.stateBox}>
              <FileSpreadsheet size={28} />
              <strong>No marketing leads match your filters</strong>
              <span>
                Assign OC members in the &ldquo;OC Members &amp; QR Codes&rdquo; tab and
                share their QR codes to start capturing leads automatically.
              </span>
            </div>
          ) : (
            <div className={styles.groupsStack}>
              {groups.map((group) => {
                const isCollapsed = collapsedGroups[group.marketingMemberId] ?? true;
                return (
                  <section
                    key={group.marketingMemberId}
                    className={styles.memberGroup}
                  >
                    <button
                      type="button"
                      className={styles.memberGroupHeader}
                      onClick={() => toggleGroup(group.marketingMemberId)}
                    >
                      <div className={styles.memberGroupLeft}>
                        {isCollapsed ? (
                          <ChevronRight size={18} />
                        ) : (
                          <ChevronDown size={18} />
                        )}
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                            <span className={styles.memberGroupName}>
                              {group.memberName}
                            </span>
                            <span className={styles.mono}>{group.referralCode}</span>
                            <span
                              className={`${styles.badge} ${group.isActive ? styles.badgeActive : styles.badgeRevoked
                                }`}
                            >
                              {group.isActive ? "Active" : "Revoked"}
                            </span>
                          </div>
                          <div className={styles.memberGroupMeta}>
                            {group.memberEmail} &middot; {formatRole(group.memberAccess)}
                          </div>
                        </div>
                      </div>

                      <div className={styles.memberGroupStats}>
                        <span className={styles.statChip}>
                          Total: {group.totalLeads}
                        </span>
                        <span
                          className={`${styles.statChip} ${styles.statChipConverted}`}
                        >
                          Converted: {group.convertedLeads}
                        </span>
                        <span
                          className={`${styles.statChip} ${styles.statChipPending}`}
                        >
                          Pending: {group.pendingLeads}
                        </span>
                        <span
                          className={`${styles.statChip} ${styles.statChipRate}`}
                        >
                          Rate: {group.conversionRate}%
                        </span>
                      </div>
                    </button>

                    {!isCollapsed && (
                      <div className={styles.tableWrap}>
                        {group.leads.length === 0 ? (
                          <div
                            style={{
                              padding: "1.1rem",
                              textAlign: "center",
                              color: "#9ca3af",
                              fontSize: "0.84rem",
                            }}
                          >
                            No leads recorded for {group.memberName} yet.
                          </div>
                        ) : (
                          <table className={styles.table}>
                            <thead>
                              <tr>
                                <th>Lead Name</th>
                                <th>Contact</th>
                                <th>Event / Campaign</th>
                                <th>Created</th>
                                <th>Conversion Status</th>
                                <th>Registration Date</th>
                                <th>Follow-up Status</th>
                                <th>Notes</th>
                              </tr>
                            </thead>
                            <tbody>
                              {group.leads.map((lead) => (
                                <tr key={lead.id}>
                                  <td>
                                    <div className={styles.cellPrimary}>
                                      {lead.name}
                                    </div>
                                    <div className={styles.cellMuted}>
                                      {[lead.college, lead.rollNumber, lead.year]
                                        .filter(Boolean)
                                        .join(" • ") || "—"}
                                      {lead.submissionCount > 1 && (
                                        <span>
                                          {" "}
                                          ({lead.submissionCount} submissions)
                                        </span>
                                      )}
                                    </div>
                                    {lead.customAnswers &&
                                      Object.keys(lead.customAnswers).length > 0 && (
                                        <div
                                          className={styles.cellMuted}
                                          style={{ marginTop: "0.2rem", color: "#cbd5e1" }}
                                        >
                                          {Object.entries(lead.customAnswers)
                                            .map(([k, v]) => `${k}: ${v}`)
                                            .join(" • ")}
                                        </div>
                                      )}
                                  </td>
                                  <td>
                                    <div>
                                      <a
                                        href={`mailto:${lead.email}`}
                                        className={styles.linkContact}
                                      >
                                        {lead.email}
                                      </a>
                                    </div>
                                    <div className={styles.cellMuted}>
                                      <a
                                        href={`tel:${lead.phone}`}
                                        className={styles.linkContact}
                                      >
                                        {lead.phone}
                                      </a>
                                    </div>
                                  </td>
                                  <td>
                                    <div>
                                      {lead.matchedEventName ||
                                        lead.campaignName ||
                                        "General"}
                                    </div>
                                    {lead.conversions.length > 1 && (
                                      <div className={styles.cellMuted}>
                                        +{lead.conversions.length - 1} more event
                                        {lead.conversions.length - 1 === 1 ? "" : "s"}
                                      </div>
                                    )}
                                  </td>
                                  <td>{formatDateTime(lead.createdAt)}</td>
                                  <td>
                                    {lead.conversionStatus === "CONVERTED" && (
                                      <div>
                                        <span
                                          className={`${styles.badge} ${styles.badgeConverted}`}
                                        >
                                          <CheckCircle2 size={12} />
                                          {CONVERSION_STATUS_LABELS.CONVERTED}
                                        </span>
                                        {lead.matchedBy && (
                                          <div className={styles.cellMuted}>
                                            Auto via{" "}
                                            {lead.matchedBy
                                              .toLowerCase()
                                              .replace(/_/g, " ")}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                    {lead.conversionStatus === "PENDING" && (
                                      <span
                                        className={`${styles.badge} ${styles.badgePending}`}
                                      >
                                        <Clock size={12} />
                                        {CONVERSION_STATUS_LABELS.PENDING}
                                      </span>
                                    )}
                                    {lead.conversionStatus === "REVIEW_REQUIRED" && (
                                      <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                                        <span
                                          className={`${styles.badge} ${styles.badgeReview}`}
                                          title={lead.reviewNote ?? undefined}
                                        >
                                          <AlertTriangle size={12} />
                                          {CONVERSION_STATUS_LABELS.REVIEW_REQUIRED}
                                        </span>
                                        <button
                                          type="button"
                                          className={styles.btnGhostSmall}
                                          onClick={() => void handleDismissReview(lead.id)}
                                          disabled={busyLeadId === lead.id}
                                        >
                                          Mark Pending
                                        </button>
                                      </div>
                                    )}
                                  </td>
                                  <td>
                                    {lead.convertedAt
                                      ? formatDateTime(lead.convertedAt)
                                      : "—"}
                                  </td>
                                  <td>
                                    <select
                                      className={styles.inlineSelect}
                                      value={lead.followUpStatus}
                                      disabled={busyLeadId === lead.id}
                                      onChange={(e) =>
                                        void handleInlineFollowUpChange(
                                          lead.id,
                                          e.target.value as FollowUpStatus,
                                        )
                                      }
                                      aria-label={`Follow-up status for ${lead.name}`}
                                    >
                                      {FOLLOW_UP_STATUSES.map((s) => (
                                        <option key={s.value} value={s.value}>
                                          {s.label}
                                        </option>
                                      ))}
                                    </select>
                                    {lead.lastFollowedUpAt && (
                                      <div className={styles.cellMuted}>
                                        {formatDate(lead.lastFollowedUpAt)}
                                      </div>
                                    )}
                                  </td>
                                  <td>
                                    <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                                      <button
                                        type="button"
                                        className={styles.btnGhostSmall}
                                        onClick={() => {
                                          setNotesTarget(lead);
                                          setNotesDraft(lead.followUpNotes ?? "");
                                          setNotesStatusDraft(lead.followUpStatus);
                                        }}
                                      >
                                        <MessageSquare size={12} />
                                        <span>
                                          {lead.followUpNotes ? "View / Edit" : "Add Note"}
                                        </span>
                                      </button>
                                      <button
                                        type="button"
                                        className={styles.btnDanger}
                                        disabled={busyLeadId === lead.id}
                                        onClick={() => setDeleteLeadTarget(lead)}
                                        title="Delete lead"
                                        aria-label={`Delete lead ${lead.name}`}
                                      >
                                        <Trash2 size={12} />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* TAB 3: OC Member Role Assignment & QR Codes */}
      {activeTab === "members" && (
        <div className={styles.groupsStack}>
          {/* Top: Assigned Marketing Members (Full-Width, No Clipping) */}
          <div className={styles.card}>
            <div className={styles.cardTitle}>
              <span>Assigned Marketing Members</span>
              <span className={styles.cellMuted}>
                {marketingMembers.filter((m) => m.isActive).length} active /{" "}
                {marketingMembers.length} total
              </span>
            </div>

            {marketingMembers.length === 0 ? (
              <div className={styles.stateBox}>
                <Users size={26} />
                <strong>No marketing members assigned yet</strong>
                <span>
                  Select any OC member below to assign the Marketing role and
                  generate their unique QR code.
                </span>
              </div>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Referral Code</th>
                      <th>Assigned</th>
                      <th>Status</th>
                      <th>Leads</th>
                      <th>Conv.</th>
                      <th>Rate</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {marketingMembers.map((m) => (
                      <tr key={m.id}>
                        <td>
                          <div className={styles.cellPrimary}>{m.name}</div>
                          <div className={styles.cellMuted}>{m.email}</div>
                        </td>
                        <td>
                          <span className={styles.mono}>{m.referralCode}</span>
                        </td>
                        <td>{formatDate(m.assignedAt)}</td>
                        <td>
                          <span
                            className={`${styles.badge} ${m.isActive ? styles.badgeActive : styles.badgeRevoked
                              }`}
                          >
                            {m.isActive ? "Active" : "Revoked"}
                          </span>
                        </td>
                        <td>{m.totalLeads}</td>
                        <td className={styles.kpiSuccess}>{m.convertedLeads}</td>
                        <td className={styles.kpiOrange}>{m.conversionRate}%</td>
                        <td>
                          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className={styles.btnSecondary}
                              onClick={() =>
                                setQrTarget({
                                  name: m.name,
                                  referralCode: m.referralCode,
                                  referralUrl: m.referralUrl,
                                })
                              }
                            >
                              <QrCode size={14} />
                              <span>QR</span>
                            </button>

                            {m.isActive ? (
                              <button
                                type="button"
                                className={styles.btnSecondary}
                                disabled={busyMemberId === m.userId}
                                onClick={() => setRevokeTarget(m)}
                              >
                                <UserMinus size={14} />
                                <span>Revoke</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                className={styles.btnPrimary}
                                disabled={busyMemberId === m.userId}
                                onClick={() => void handleAssignMember(m.userId)}
                              >
                                <UserPlus size={14} />
                                <span>Reactivate</span>
                              </button>
                            )}

                            <button
                              type="button"
                              className={styles.btnDanger}
                              disabled={busyMemberId === m.userId}
                              onClick={() => setRemoveTarget(m)}
                              title={
                                m.totalLeads > 0
                                  ? "Revoke access (keeps historical leads)"
                                  : "Remove marketer completely"
                              }
                            >
                              <Trash2 size={14} />
                              <span>Remove</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Bottom: Eligible OC Members Picker (Full-Width Grid) */}
          <div className={styles.card}>
            <div className={styles.cardTitle}>
              <span>Assign Marketing Role to OC Member</span>
              <span className={styles.cellMuted}>
                {filteredOcMembers.length} OC members
              </span>
            </div>

            <div className={styles.searchWrap}>
              <Search size={15} className={styles.searchIcon} />
              <input
                type="text"
                className={`${styles.input} ${styles.searchInput}`}
                placeholder="Search OC members by name or email..."
                value={ocSearch}
                onChange={(e) => setOcSearch(e.target.value)}
              />
            </div>

            <div className={styles.ocMemberList}>
              {filteredOcMembers.length === 0 ? (
                <div className={styles.stateBox} style={{ padding: "1.5rem" }}>
                  No matching OC members found.
                </div>
              ) : (
                filteredOcMembers.map((member) => {
                  const assignedRecord = marketingMembers.find(
                    (mm) => mm.userId === member.id,
                  );
                  return (
                    <div key={member.id} className={styles.ocMemberRow}>
                      <div className={styles.ocMemberInfo}>
                        <span className={styles.cellPrimary}>{member.name}</span>
                        <span className={styles.cellMuted}>{member.email}</span>
                        <span className={styles.cellMuted}>
                          {formatRole(member.access)}
                          {member.referralCode && (
                            <>
                              {" "}
                              &middot;{" "}
                              <span className={styles.mono}>
                                {member.referralCode}
                              </span>
                            </>
                          )}
                        </span>
                      </div>

                      {member.isMarketingActive ? (
                        <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                          <span className={`${styles.badge} ${styles.badgeActive}`}>
                            Active
                          </span>
                          {assignedRecord && (
                            <button
                              type="button"
                              className={styles.btnDanger}
                              disabled={busyMemberId === member.id}
                              onClick={() => setRemoveTarget(assignedRecord)}
                              title="Remove marketer"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      ) : (
                        <button
                          type="button"
                          className={styles.btnPrimary}
                          disabled={busyMemberId === member.id}
                          onClick={() => void handleAssignMember(member.id)}
                        >
                          <UserPlus size={14} />
                          <span>
                            {busyMemberId === member.id
                              ? "Saving..."
                              : member.hasHistoricalMarketingProfile
                                ? "Reactivate"
                                : "Assign"}
                          </span>
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Analytics */}
      {activeTab === "analytics" && analytics && (
        <div className={styles.twoCol}>
          <div className={styles.card}>
            <div className={styles.cardTitle}>
              <span>Member-wise Performance</span>
            </div>
            {analytics.memberPerformance.length === 0 ? (
              <div className={styles.stateBox}>No marketing members yet.</div>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Total</th>
                      <th>Converted</th>
                      <th>Pending</th>
                      <th>Conversion %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.memberPerformance.map((m) => (
                      <tr key={m.id}>
                        <td>
                          <div className={styles.cellPrimary}>{m.name}</div>
                          <div className={styles.cellMuted}>
                            {m.referralCode} &middot; {m.isActive ? "Active" : "Revoked"}
                          </div>
                        </td>
                        <td>{m.totalLeads}</td>
                        <td className={styles.kpiSuccess}>{m.convertedLeads}</td>
                        <td className={styles.kpiWarning}>{m.pendingLeads}</td>
                        <td>
                          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                            <span className={styles.kpiOrange}>
                              {m.conversionRate}%
                            </span>
                            <div className={styles.progressTrack}>
                              <div
                                className={styles.progressFill}
                                style={{ width: `${Math.min(100, m.conversionRate)}%` }}
                              />
                            </div>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className={styles.card}>
            <div className={styles.cardTitle}>
              <span>Event / Campaign Performance</span>
            </div>
            {analytics.eventPerformance.length === 0 ? (
              <div className={styles.stateBox}>No leads captured yet.</div>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Event / Campaign</th>
                      <th>Leads</th>
                      <th>Converted</th>
                      <th>Pending</th>
                      <th>Conversion %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.eventPerformance.map((ev) => (
                      <tr key={ev.eventId}>
                        <td className={styles.cellPrimary}>{ev.eventName}</td>
                        <td>{ev.totalLeads}</td>
                        <td className={styles.kpiSuccess}>{ev.convertedLeads}</td>
                        <td className={styles.kpiWarning}>{ev.pendingLeads}</td>
                        <td>
                          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                            <span className={styles.kpiOrange}>
                              {ev.conversionRate}%
                            </span>
                            <div className={styles.progressTrack}>
                              <div
                                className={styles.progressFill}
                                style={{ width: `${Math.min(100, ev.conversionRate)}%` }}
                              />
                            </div>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: Google Form Settings (Dynamic Link + Webhook Sync) */}
      {activeTab === "settings" && (
        <GoogleFormSettingsPanel events={events} onSaved={showToast} />
      )}

      {/* QR Code Modal */}
      <QrModal
        open={Boolean(qrTarget)}
        onClose={() => setQrTarget(null)}
        memberName={qrTarget?.name ?? ""}
        referralCode={qrTarget?.referralCode ?? ""}
        baseReferralUrl={qrTarget?.referralUrl ?? ""}
        events={events}
      />

      {/* Revoke Confirmation Modal */}
      {revokeTarget && (
        <div
          className={styles.modalOverlay}
          onClick={() => setRevokeTarget(null)}
        >
          <div
            className={styles.modal}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Marketing Role Revocation"
          >
            <div className={styles.modalHeader}>
              <h3 className={styles.modalTitle} style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <ShieldAlert size={18} color="#f87171" />
                <span>Revoke Marketing Role?</span>
              </h3>
              <button
                type="button"
                className={styles.btnGhostSmall}
                onClick={() => setRevokeTarget(null)}
              >
                <X size={15} />
              </button>
            </div>
            <p className={styles.subtitle} style={{ lineHeight: 1.55 }}>
              Revoking <strong style={{ color: "#fff" }}>{revokeTarget.name}</strong>{" "}
              will immediately block their access to the Marketing Dashboard and
              deactivate their QR code (<span className={styles.mono}>{revokeTarget.referralCode}</span>).
              <br />
              <br />
              All previously collected leads ({revokeTarget.totalLeads}), conversion
              records, and referral history will be preserved. You can reactivate
              them anytime with the same referral identity.
            </p>
            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => setRevokeTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.btnDanger}
                disabled={busyMemberId === revokeTarget.userId}
                onClick={() => void handleRevokeConfirmed()}
              >
                {busyMemberId === revokeTarget.userId
                  ? "Revoking..."
                  : "Confirm Revoke"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Remove Marketer Confirmation Modal */}
      {removeTarget && (
        <div
          className={styles.modalOverlay}
          onClick={() => setRemoveTarget(null)}
        >
          <div
            className={styles.modal}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Remove Marketer"
          >
            <div className={styles.modalHeader}>
              <h3 className={styles.modalTitle} style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <Trash2 size={18} color="#f87171" />
                <span>Remove Marketer?</span>
              </h3>
              <button
                type="button"
                className={styles.btnGhostSmall}
                onClick={() => setRemoveTarget(null)}
              >
                <X size={15} />
              </button>
            </div>
            <p className={styles.subtitle} style={{ lineHeight: 1.55 }}>
              {removeTarget.totalLeads > 0 ? (
                <>
                  <strong style={{ color: "#fff" }}>{removeTarget.name}</strong>{" "}
                  already has <strong style={{ color: "#fff" }}>{removeTarget.totalLeads}</strong>{" "}
                  attributed lead{removeTarget.totalLeads === 1 ? "" : "s"}. Removing
                  them will immediately revoke their Marketing Dashboard access and
                  deactivate their QR code while preserving their historical leads in
                  the spreadsheet.
                </>
              ) : (
                <>
                  <strong style={{ color: "#fff" }}>{removeTarget.name}</strong> has
                  no leads yet. Removing them will delete their marketing assignment
                  and referral code (<span className={styles.mono}>{removeTarget.referralCode}</span>)
                  completely.
                </>
              )}
            </p>
            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => setRemoveTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.btnDanger}
                disabled={busyMemberId === removeTarget.userId}
                onClick={() => void handleRemoveConfirmed()}
              >
                {busyMemberId === removeTarget.userId
                  ? "Removing..."
                  : "Confirm Remove"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Lead Confirmation Modal */}
      {deleteLeadTarget && (
        <div
          className={styles.modalOverlay}
          onClick={() => setDeleteLeadTarget(null)}
        >
          <div
            className={styles.modal}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Delete Lead"
          >
            <div className={styles.modalHeader}>
              <h3
                className={styles.modalTitle}
                style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}
              >
                <Trash2 size={18} color="#f87171" />
                <span>Delete Lead?</span>
              </h3>
              <button
                type="button"
                className={styles.btnGhostSmall}
                onClick={() => setDeleteLeadTarget(null)}
              >
                <X size={15} />
              </button>
            </div>
            <p className={styles.subtitle} style={{ lineHeight: 1.55 }}>
              Permanently delete{" "}
              <strong style={{ color: "#fff" }}>{deleteLeadTarget.name}</strong>{" "}
              ({deleteLeadTarget.email})? This cannot be undone.
            </p>
            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => setDeleteLeadTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.btnDanger}
                disabled={busyLeadId === deleteLeadTarget.id}
                onClick={() => void handleDeleteLeadConfirmed()}
              >
                {busyLeadId === deleteLeadTarget.id
                  ? "Deleting..."
                  : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Follow-up Notes Modal */}
      {notesTarget && (
        <div
          className={styles.modalOverlay}
          onClick={() => setNotesTarget(null)}
        >
          <div
            className={styles.modal}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={`Follow-up notes for ${notesTarget.name}`}
          >
            <div className={styles.modalHeader}>
              <div>
                <h3 className={styles.modalTitle}>{notesTarget.name}</h3>
                <span className={styles.cellMuted}>
                  {notesTarget.email} &middot; {notesTarget.phone}
                </span>
              </div>
              <button
                type="button"
                className={styles.btnGhostSmall}
                onClick={() => setNotesTarget(null)}
              >
                <X size={15} />
              </button>
            </div>

            {notesTarget.reviewNote && (
              <div className={styles.errorBanner} style={{ fontSize: "0.78rem" }}>
                <span>{notesTarget.reviewNote}</span>
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
              <label className={styles.cellMuted} htmlFor="modal-followup-status">
                Follow-up Status (independent of automatic Conversion Status)
              </label>
              <select
                id="modal-followup-status"
                className={styles.select}
                value={notesStatusDraft}
                onChange={(e) =>
                  setNotesStatusDraft(e.target.value as FollowUpStatus)
                }
              >
                {FOLLOW_UP_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
              <label className={styles.cellMuted} htmlFor="modal-followup-notes">
                Follow-up Call / Outreach Notes
              </label>
              <textarea
                id="modal-followup-notes"
                className={styles.textarea}
                placeholder="e.g. Called on Monday, interested in hackathon, will register by evening..."
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                maxLength={1000}
              />
            </div>

            {notesTarget.lastFollowedUpAt && (
              <span className={styles.cellMuted}>
                Last updated: {formatDateTime(notesTarget.lastFollowedUpAt)}
              </span>
            )}

            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => setNotesTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.btnPrimary}
                disabled={busyLeadId === notesTarget.id}
                onClick={() => void handleSaveNotes()}
              >
                {busyLeadId === notesTarget.id ? "Saving..." : "Save Follow-up"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
