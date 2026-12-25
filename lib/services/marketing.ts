import "server-only";

import { randomBytes, timingSafeEqual } from "node:crypto";
import QRCode from "qrcode";
import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/api/errors";
import { siteUrl } from "@/lib/env";
import { isEligibleOcMember } from "@/lib/auth/marketing";
import type { EventInfo } from "@/lib/types/event";
import type {
  ConversionStatus,
  CustomFieldType,
  CustomFormField,
  EligibleOcMember,
  EventPerformanceRow,
  FollowUpStatus,
  GroupedMarketingLeads,
  LeadConversionRecord,
  MarketingAnalyticsSummary,
  MarketingConfigData,
  MarketingEventOption,
  MarketingLeadMode,
  MarketingLeadRow,
  MarketingMemberSummary,
  MemberMarketingDashboardData,
  NativeFormConfig,
} from "@/lib/types/marketing";

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const VALID_FOLLOW_UP_STATUSES = new Set<FollowUpStatus>([
  "NOT_CONTACTED",
  "CONTACTED",
  "INTERESTED",
  "NOT_INTERESTED",
  "FOLLOW_UP_REQUIRED",
]);

// ---------------------------------------------------------------------------
// Normalization & formatting helpers
// ---------------------------------------------------------------------------

export function normalizeEmail(raw: string | null | undefined): string {
  if (!raw || typeof raw !== "string") return "";
  const cleaned = raw.trim().toLowerCase();
  return EMAIL_RE.test(cleaned) ? cleaned : "";
}

/**
 * Normalizes phone numbers consistently for Indian and international formats.
 * - Strips all non-digits.
 * - Normalizes 12-digit numbers starting with "91" or 11-digit numbers
 *   starting with "0" to their 10-digit local form so "+91 98765-43210",
 *   "09876543210", and "9876543210" all match reliably.
 * - Returns "" for empty or too-short values (< 7 digits) so empty phones
 *   can never falsely match.
 */
export function normalizePhone(raw: string | null | undefined): string {
  if (!raw || typeof raw !== "string") return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return "";
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return digits.slice(1);
  }
  return digits;
}

export function extractPhonesFromSections(sections: unknown): string[] {
  const found = new Set<string>();
  if (!Array.isArray(sections)) return [];

  for (const section of sections) {
    if (!section || typeof section !== "object") continue;
    const fields = (section as { fields?: unknown }).fields;
    if (!Array.isArray(fields)) continue;

    for (const field of fields) {
      if (!field || typeof field !== "object") continue;
      const f = field as {
        name?: unknown;
        label?: unknown;
        type?: unknown;
        value?: unknown;
      };
      const key = `${String(f.name ?? "")} ${String(f.label ?? "")}`;
      const isPhoneField =
        f.type === "tel" ||
        /phone|mobile|whatsapp|contact|cell/i.test(key);
      if (!isPhoneField) continue;
      if (typeof f.value === "string" || typeof f.value === "number") {
        const normalized = normalizePhone(String(f.value));
        if (normalized) found.add(normalized);
      }
    }
  }

  return Array.from(found);
}

export function computeConversionRate(
  converted: number,
  total: number,
): number {
  if (!total || total <= 0) return 0;
  return Math.round((converted / total) * 1000) / 10;
}

/**
 * Resolves a browser- and phone-reachable origin from an incoming request.
 *
 * `new URL(request.url).origin` returns `http://0.0.0.0:3111` when Next.js
 * listens on `-H 0.0.0.0` (which `scripts/with-env.mjs` does in dev), and
 * `0.0.0.0` is unreachable from Windows browsers and mobile phones. Reading
 * `x-forwarded-host` / `host` returns the actual domain (e.g. fedkiit.com,
 * ngrok tunnel, LAN IP, or localhost:3111) instead.
 */
export function resolveRequestOrigin(request: Request): string {
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const hostHeader = request.headers.get("host")?.trim();
  const rawHost = forwardedHost || hostHeader || "";

  if (
    rawHost &&
    !rawHost.startsWith("0.0.0.0") &&
    !rawHost.startsWith("[::]") &&
    !rawHost.startsWith("::")
  ) {
    const forwardedProto = request.headers
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim();
    const isLocalHost =
      rawHost.startsWith("localhost") ||
      rawHost.startsWith("127.0.0.1") ||
      /^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(rawHost);
    const proto = forwardedProto || (isLocalHost ? "http" : "https");
    return `${proto}://${rawHost}`;
  }

  return siteUrl();
}

export function buildReferralUrl(
  referralCode: string,
  campaignId?: string | null,
  originOverride?: string,
): string {
  const base = (originOverride || siteUrl()).replace(/\/$/, "");
  const params = new URLSearchParams({ ref: referralCode });
  if (campaignId && OBJECT_ID_RE.test(campaignId)) {
    params.set("event", campaignId);
  }
  return `${base}/lead?${params.toString()}`;
}

export async function generateQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    width: 512,
    margin: 2,
    errorCorrectionLevel: "M",
    color: {
      dark: "#111111",
      light: "#ffffff",
    },
  });
}

async function generateUniqueReferralCode(): Promise<string> {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // avoids 0/O/1/I confusion
  for (let attempt = 0; attempt < 10; attempt++) {
    const bytes = randomBytes(6);
    let suffix = "";
    for (let i = 0; i < 6; i++) {
      suffix += alphabet[bytes[i]! % alphabet.length];
    }
    const candidate = `FED-${suffix}`;
    const existing = await prisma.marketingMember.findUnique({
      where: { referralCode: candidate },
      select: { id: true },
    });
    if (!existing) return candidate;
  }
  throw new ApiError(500, "Could not generate a unique referral code");
}

function parseConversions(raw: unknown): LeadConversionRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: LeadConversionRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.registrationId !== "string") continue;
    out.push({
      registrationId: obj.registrationId,
      formId: String(obj.formId ?? ""),
      eventName: String(obj.eventName ?? "FED Event"),
      matchedBy:
        obj.matchedBy === "EMAIL" ||
        obj.matchedBy === "PHONE" ||
        obj.matchedBy === "EMAIL_AND_PHONE"
          ? obj.matchedBy
          : "EMAIL",
      convertedAt: String(obj.convertedAt ?? ""),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Events helper (for campaign selection & filters)
// ---------------------------------------------------------------------------

export async function listMarketingEventOptions(
  onlyOpen = false,
): Promise<MarketingEventOption[]> {
  const forms = await prisma.form.findMany({
    select: { id: true, info: true },
  });

  const options: Array<MarketingEventOption & { sortDate: number }> = [];
  for (const f of forms) {
    const info = (f.info ?? {}) as EventInfo;
    const title = String(info.eventTitle ?? "").trim();
    if (!title) continue;
    if (onlyOpen) {
      const isFlagTrue = (v: unknown) => v === true || v === "true";
      const closed =
        isFlagTrue(info.isRegistrationClosed) || isFlagTrue(info.isEventPast);
      if (closed || info.isPublic === false) continue;
    }
    const parsedDate = info.eventDate ? Date.parse(String(info.eventDate)) : 0;
    options.push({
      id: f.id,
      title,
      sortDate: Number.isFinite(parsedDate) ? parsedDate : 0,
    });
  }

  options.sort((a, b) => b.sortDate - a.sortDate || a.title.localeCompare(b.title));
  return options.map(({ id, title }) => ({ id, title }));
}

// ---------------------------------------------------------------------------
// Admin: OC Member listing, assignment & revocation
// ---------------------------------------------------------------------------

export async function listEligibleOcMembers(
  search?: string,
): Promise<EligibleOcMember[]> {
  const users = await prisma.user.findMany({
    where: {
      access: { notIn: ["USER", "ALUMNI", "EX_MEMBER"] },
    },
    select: {
      id: true,
      name: true,
      email: true,
      access: true,
      img: true,
      marketingProfile: {
        select: {
          isActive: true,
          referralCode: true,
        },
      },
    },
    orderBy: { name: "asc" },
  });

  const q = (search ?? "").trim().toLowerCase();
  return users
    .filter((u) => {
      if (!q) return true;
      return (
        (u.name ?? "").toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.access.toLowerCase().includes(q)
      );
    })
    .map((u) => ({
      id: u.id,
      name: u.name?.trim() || u.email,
      email: u.email,
      access: u.access,
      img: u.img ?? null,
      isMarketingActive: Boolean(u.marketingProfile?.isActive),
      hasHistoricalMarketingProfile: Boolean(u.marketingProfile),
      referralCode: u.marketingProfile?.referralCode ?? null,
    }));
}

export async function listMarketingMembersWithStats(
  originOverride?: string,
): Promise<MarketingMemberSummary[]> {
  const [members, leads] = await Promise.all([
    prisma.marketingMember.findMany({
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            access: true,
            img: true,
          },
        },
      },
      orderBy: [{ isActive: "desc" }, { assignedAt: "desc" }],
    }),
    prisma.marketingLead.findMany({
      select: {
        marketingMemberId: true,
        conversionStatus: true,
      },
    }),
  ]);

  const counts = new Map<
    string,
    { total: number; converted: number; pending: number; review: number }
  >();
  for (const lead of leads) {
    const entry = counts.get(lead.marketingMemberId) ?? {
      total: 0,
      converted: 0,
      pending: 0,
      review: 0,
    };
    entry.total += 1;
    if (lead.conversionStatus === "CONVERTED") entry.converted += 1;
    else if (lead.conversionStatus === "REVIEW_REQUIRED") entry.review += 1;
    else entry.pending += 1;
    counts.set(lead.marketingMemberId, entry);
  }

  return members.map((m) => {
    const stat = counts.get(m.id) ?? {
      total: 0,
      converted: 0,
      pending: 0,
      review: 0,
    };
    return {
      id: m.id,
      userId: m.userId,
      name: m.user.name?.trim() || m.user.email,
      email: m.user.email,
      access: m.user.access,
      img: m.user.img ?? null,
      referralCode: m.referralCode,
      referralUrl: buildReferralUrl(m.referralCode, null, originOverride),
      isActive: m.isActive,
      assignedAt: m.assignedAt.toISOString(),
      revokedAt: m.revokedAt ? m.revokedAt.toISOString() : null,
      totalLeads: stat.total,
      convertedLeads: stat.converted,
      pendingLeads: stat.pending,
      reviewLeads: stat.review,
      conversionRate: computeConversionRate(stat.converted, stat.total),
    };
  });
}

export async function assignMarketingRole(input: {
  userId: string;
  adminId: string;
  originOverride?: string;
}) {
  if (!OBJECT_ID_RE.test(input.userId)) {
    throw new ApiError(400, "Invalid member ID");
  }

  const targetUser = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { id: true, name: true, email: true, access: true, img: true },
  });

  if (!targetUser) {
    throw new ApiError(404, "Member not found");
  }
  if (!isEligibleOcMember(targetUser.access)) {
    throw new ApiError(
      400,
      "Only active OC members can be assigned the Marketing role",
    );
  }

  const existing = await prisma.marketingMember.findUnique({
    where: { userId: targetUser.id },
  });

  const now = new Date();
  let record;

  if (existing) {
    // Reactivate existing record — preserves referralCode & historical attribution.
    record = await prisma.marketingMember.update({
      where: { id: existing.id },
      data: {
        isActive: true,
        assignedAt: now,
        assignedById: input.adminId,
        revokedAt: null,
        revokedById: null,
      },
    });
  } else {
    const referralCode = await generateUniqueReferralCode();
    record = await prisma.marketingMember.create({
      data: {
        userId: targetUser.id,
        referralCode,
        isActive: true,
        assignedAt: now,
        assignedById: input.adminId,
      },
    });
  }

  const referralUrl = buildReferralUrl(
    record.referralCode,
    null,
    input.originOverride,
  );

  return {
    id: record.id,
    userId: record.userId,
    name: targetUser.name?.trim() || targetUser.email,
    email: targetUser.email,
    access: targetUser.access,
    referralCode: record.referralCode,
    referralUrl,
    isActive: record.isActive,
    assignedAt: record.assignedAt.toISOString(),
    reactivated: Boolean(existing),
  };
}

export async function revokeMarketingRole(input: {
  userId: string;
  adminId: string;
}) {
  if (!OBJECT_ID_RE.test(input.userId)) {
    throw new ApiError(400, "Invalid member ID");
  }

  const existing = await prisma.marketingMember.findUnique({
    where: { userId: input.userId },
  });

  if (!existing) {
    throw new ApiError(404, "Marketing assignment not found for this member");
  }

  const updated = await prisma.marketingMember.update({
    where: { id: existing.id },
    data: {
      isActive: false,
      revokedAt: new Date(),
      revokedById: input.adminId,
    },
  });

  return {
    id: updated.id,
    userId: updated.userId,
    referralCode: updated.referralCode,
    isActive: updated.isActive,
    revokedAt: updated.revokedAt?.toISOString() ?? null,
  };
}

/**
 * Removes a marketing member assignment.
 * - If the member has 0 leads, deletes the MarketingMember record completely.
 * - If the member has historical leads, revokes access (isActive = false)
 *   instead of deleting so historical lead attribution is never lost.
 */
export async function removeMarketingMember(input: {
  userId: string;
  adminId: string;
}) {
  if (!OBJECT_ID_RE.test(input.userId)) {
    throw new ApiError(400, "Invalid member ID");
  }

  const existing = await prisma.marketingMember.findUnique({
    where: { userId: input.userId },
  });
  if (!existing) {
    throw new ApiError(404, "Marketing assignment not found for this member");
  }

  const leadCount = await prisma.marketingLead.count({
    where: { marketingMemberId: existing.id },
  });

  if (leadCount > 0) {
    await prisma.marketingMember.update({
      where: { id: existing.id },
      data: {
        isActive: false,
        revokedAt: new Date(),
        revokedById: input.adminId,
      },
    });
    return {
      deleted: false,
      revoked: true,
      leadCount,
      message: `Access revoked (kept in history because this member has ${leadCount} attributed lead${leadCount === 1 ? "" : "s"}).`,
    };
  }

  await prisma.marketingMember.delete({
    where: { id: existing.id },
  });

  return {
    deleted: true,
    revoked: false,
    leadCount: 0,
    message: "Marketing member removed completely.",
  };
}

// ---------------------------------------------------------------------------
// Dynamic Google Form & Lead Capture Configuration (Admin-managed in MongoDB)
// ---------------------------------------------------------------------------

function generateWebhookSecret(): string {
  return `fed_wh_${randomBytes(24).toString("hex")}`;
}

/**
 * Parses a pasted Google Form URL. Accepts either:
 *  - A plain form URL: https://docs.google.com/forms/d/e/.../viewform
 *  - A Google Forms "Get pre-filled link": https://docs.google.com/forms/d/e/.../viewform?usp=pp_url&entry.123456=SAMPLE
 *  - A shortened forms.gle link
 * Automatically extracts `entry.XXXXX` if present in the query string.
 */
export function parseGoogleFormUrl(rawUrl: string): {
  baseUrl: string;
  detectedEntryId: string | null;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { baseUrl: "", detectedEntryId: null };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ApiError(400, "Please enter a valid Google Form URL starting with https://");
  }

  if (parsed.protocol !== "https:") {
    throw new ApiError(400, "Google Form URL must use https://");
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== "docs.google.com" && host !== "forms.gle") {
    throw new ApiError(
      400,
      "URL must be a Google Form link (docs.google.com/forms/... or forms.gle/...)",
    );
  }

  let detectedEntryId: string | null = null;
  for (const [key] of parsed.searchParams.entries()) {
    if (/^entry\.\d+$/.test(key)) {
      detectedEntryId = key;
      break;
    }
  }

  // Keep non-entry/non-usp query parameters instead of discarding them.
  parsed.searchParams.delete("usp");
  if (detectedEntryId) parsed.searchParams.delete(detectedEntryId);
  const remainingQuery = parsed.searchParams.toString();
  const baseUrl = `${parsed.origin}${parsed.pathname}${remainingQuery ? `?${remainingQuery}` : ""}`;
  return { baseUrl, detectedEntryId };
}

export function buildGoogleFormRedirectUrl(
  googleFormUrl: string,
  refEntryId: string | null | undefined,
  referralCode: string,
): string {
  const url = new URL(googleFormUrl);
  const entry = (refEntryId ?? "").trim();
  if (entry && /^entry\.\d+$/.test(entry)) {
    url.searchParams.set("usp", "pp_url");
    url.searchParams.set(entry, referralCode);
  }
  return url.toString();
}

const VALID_CUSTOM_FIELD_TYPES = new Set<CustomFieldType>([
  "text",
  "textarea",
  "number",
  "select",
  "checkbox",
]);

export const DEFAULT_NATIVE_FORM_CONFIG: NativeFormConfig = {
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

export function normalizeNativeFormConfig(raw: unknown): NativeFormConfig {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_NATIVE_FORM_CONFIG, customFields: [] };
  }
  const obj = raw as Record<string, unknown>;
  const rawFields = Array.isArray(obj.customFields) ? obj.customFields : [];
  const customFields: CustomFormField[] = [];
  const seenIds = new Set<string>();

  for (const item of rawFields.slice(0, 25)) {
    if (!item || typeof item !== "object") continue;
    const f = item as Record<string, unknown>;
    const label = String(f.label ?? "").trim().slice(0, 120);
    if (!label) continue;
    const rawType = String(f.type ?? "text") as CustomFieldType;
    const type: CustomFieldType = VALID_CUSTOM_FIELD_TYPES.has(rawType)
      ? rawType
      : "text";
    let id = String(f.id ?? "")
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, "")
      .slice(0, 40);
    if (!id || seenIds.has(id)) {
      id = `field_${customFields.length + 1}`;
    }
    seenIds.add(id);

    const options =
      type === "select" && Array.isArray(f.options)
        ? f.options
            .map((o) => String(o ?? "").trim().slice(0, 80))
            .filter(Boolean)
            .slice(0, 30)
        : undefined;

    customFields.push({
      id,
      label,
      type,
      placeholder:
        typeof f.placeholder === "string"
          ? f.placeholder.trim().slice(0, 120)
          : "",
      required: Boolean(f.required),
      ...(options ? { options } : {}),
    });
  }

  return {
    title:
      typeof obj.title === "string" && obj.title.trim()
        ? obj.title.trim().slice(0, 120)
        : DEFAULT_NATIVE_FORM_CONFIG.title,
    description:
      typeof obj.description === "string" && obj.description.trim()
        ? obj.description.trim().slice(0, 400)
        : DEFAULT_NATIVE_FORM_CONFIG.description,
    submitLabel:
      typeof obj.submitLabel === "string" && obj.submitLabel.trim()
        ? obj.submitLabel.trim().slice(0, 60)
        : DEFAULT_NATIVE_FORM_CONFIG.submitLabel,
    showEventPicker:
      typeof obj.showEventPicker === "boolean"
        ? obj.showEventPicker
        : DEFAULT_NATIVE_FORM_CONFIG.showEventPicker,
    showCollege:
      typeof obj.showCollege === "boolean"
        ? obj.showCollege
        : DEFAULT_NATIVE_FORM_CONFIG.showCollege,
    showRollNumber:
      typeof obj.showRollNumber === "boolean"
        ? obj.showRollNumber
        : DEFAULT_NATIVE_FORM_CONFIG.showRollNumber,
    showYear:
      typeof obj.showYear === "boolean"
        ? obj.showYear
        : DEFAULT_NATIVE_FORM_CONFIG.showYear,
    customFields,
  };
}

function parseCustomAnswers(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim().slice(0, 120);
    if (!key || v === null || v === undefined) continue;
    const val =
      typeof v === "boolean"
        ? v
          ? "Yes"
          : "No"
        : String(v).trim().slice(0, 500);
    if (val) out[key] = val;
  }
  return out;
}

function parseLeadMode(raw: string | null | undefined): MarketingLeadMode {
  if (raw === "GOOGLE_FORM") return "GOOGLE_FORM";
  if (raw === "CAPTURE_AND_REDIRECT") return "CAPTURE_AND_REDIRECT";
  return "NATIVE";
}

export async function getOrCreateMarketingConfig(): Promise<MarketingConfigData> {
  const config = await prisma.marketingConfig.upsert({
    where: { singletonKey: "default" },
    create: {
      singletonKey: "default",
      mode: "NATIVE",
      nativeFormConfig:
        DEFAULT_NATIVE_FORM_CONFIG as unknown as Prisma.InputJsonValue,
      webhookSecret: generateWebhookSecret(),
    },
    update: {},
  });

  return {
    mode: parseLeadMode(config.mode),
    googleFormUrl: config.googleFormUrl ?? "",
    googleFormRefEntryId: config.googleFormRefEntryId ?? "",
    activeCampaignId: config.activeCampaignId ?? "",
    activeCampaignName: config.activeCampaignName ?? "",
    nativeFormConfig: normalizeNativeFormConfig(config.nativeFormConfig),
    webhookSecret: config.webhookSecret,
    updatedAt: config.updatedAt.toISOString(),
  };
}

export async function updateMarketingConfig(input: {
  adminId: string;
  mode?: MarketingLeadMode;
  googleFormUrl?: string;
  googleFormRefEntryId?: string;
  activeCampaignId?: string | null;
  nativeFormConfig?: NativeFormConfig;
  rotateWebhookSecret?: boolean;
}): Promise<MarketingConfigData> {
  const existing = await getOrCreateMarketingConfig();

  let baseUrl = existing.googleFormUrl;
  let refEntryId = existing.googleFormRefEntryId;

  if (input.googleFormUrl !== undefined) {
    const parsed = parseGoogleFormUrl(input.googleFormUrl);
    baseUrl = parsed.baseUrl;
    if (
      parsed.detectedEntryId &&
      (!input.googleFormRefEntryId || !input.googleFormRefEntryId.trim())
    ) {
      refEntryId = parsed.detectedEntryId;
    }
  }

  if (input.googleFormRefEntryId !== undefined) {
    const cleaned = input.googleFormRefEntryId.trim();
    if (cleaned && !/^entry\.\d+$/.test(cleaned)) {
      throw new ApiError(
        400,
        "Referral Entry ID must look like entry.123456789 (from Google Forms 'Get pre-filled link')",
      );
    }
    if (cleaned || input.googleFormUrl === undefined) {
      refEntryId = cleaned;
    }
  }

  const nextMode: MarketingLeadMode = input.mode ?? existing.mode;
  if (
    (nextMode === "GOOGLE_FORM" || nextMode === "CAPTURE_AND_REDIRECT") &&
    !baseUrl
  ) {
    throw new ApiError(
      400,
      "Please enter your Google Form URL before enabling Google Form redirect",
    );
  }

  let activeCampaignId: string | null = existing.activeCampaignId || null;
  let activeCampaignName: string | null = existing.activeCampaignName || null;

  if (input.activeCampaignId !== undefined) {
    if (!input.activeCampaignId) {
      activeCampaignId = null;
      activeCampaignName = null;
    } else if (OBJECT_ID_RE.test(input.activeCampaignId)) {
      const form = await prisma.form.findUnique({
        where: { id: input.activeCampaignId },
        select: { id: true, info: true },
      });
      if (!form) {
        throw new ApiError(404, "Selected event not found");
      }
      const info = (form.info ?? {}) as EventInfo;
      activeCampaignId = form.id;
      activeCampaignName = String(info.eventTitle ?? "").trim() || null;
    } else {
      throw new ApiError(400, "Invalid campaign event ID");
    }
  }

  const nextSecret = input.rotateWebhookSecret
    ? generateWebhookSecret()
    : existing.webhookSecret;

  const nextNativeFormConfig =
    input.nativeFormConfig !== undefined
      ? normalizeNativeFormConfig(input.nativeFormConfig)
      : existing.nativeFormConfig;

  const saved = await prisma.marketingConfig.upsert({
    where: { singletonKey: "default" },
    create: {
      singletonKey: "default",
      mode: nextMode,
      googleFormUrl: baseUrl || null,
      googleFormRefEntryId: refEntryId || null,
      activeCampaignId,
      activeCampaignName,
      nativeFormConfig:
        nextNativeFormConfig as unknown as Prisma.InputJsonValue,
      webhookSecret: nextSecret,
      updatedById: input.adminId,
    },
    update: {
      mode: nextMode,
      googleFormUrl: baseUrl || null,
      googleFormRefEntryId: refEntryId || null,
      activeCampaignId,
      activeCampaignName,
      nativeFormConfig:
        nextNativeFormConfig as unknown as Prisma.InputJsonValue,
      webhookSecret: nextSecret,
      updatedById: input.adminId,
    },
  });

  return {
    mode: parseLeadMode(saved.mode),
    googleFormUrl: saved.googleFormUrl ?? "",
    googleFormRefEntryId: saved.googleFormRefEntryId ?? "",
    activeCampaignId: saved.activeCampaignId ?? "",
    activeCampaignName: saved.activeCampaignName ?? "",
    nativeFormConfig: normalizeNativeFormConfig(saved.nativeFormConfig),
    webhookSecret: saved.webhookSecret,
    updatedAt: saved.updatedAt.toISOString(),
  };
}

export async function verifyMarketingWebhookSecret(
  providedSecret: string | null | undefined,
): Promise<boolean> {
  if (!providedSecret || typeof providedSecret !== "string") return false;
  const config = await getOrCreateMarketingConfig();
  const a = Buffer.from(providedSecret.trim(), "utf8");
  const b = Buffer.from(config.webhookSecret, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

// ---------------------------------------------------------------------------
// Public: Referral code validation & lead capture
// ---------------------------------------------------------------------------

export async function validateReferralCode(code: string) {
  const cleaned = code.trim().toUpperCase();
  if (!cleaned || cleaned.length > 40) {
    return { valid: false as const, reason: "Invalid referral code" };
  }

  const [member, config] = await Promise.all([
    prisma.marketingMember.findUnique({
      where: { referralCode: cleaned },
      include: {
        user: { select: { name: true } },
      },
    }),
    getOrCreateMarketingConfig(),
  ]);

  if (!member) {
    return { valid: false as const, reason: "Referral link not found" };
  }
  if (!member.isActive) {
    return {
      valid: false as const,
      reason: "This referral link is no longer active",
    };
  }

  // Only expose first name (no email, phone, or internal user ID).
  const firstName = (member.user.name ?? "FED Team").trim().split(/\s+/)[0];

  if (config.mode === "GOOGLE_FORM" && config.googleFormUrl) {
    return {
      valid: true as const,
      mode: "GOOGLE_FORM" as const,
      referralCode: member.referralCode,
      referredByFirstName: firstName,
      redirectUrl: buildGoogleFormRedirectUrl(
        config.googleFormUrl,
        config.googleFormRefEntryId,
        member.referralCode,
      ),
      events: [] as MarketingEventOption[],
    };
  }

  const openEvents = await listMarketingEventOptions(true);

  if (config.mode === "CAPTURE_AND_REDIRECT" && config.googleFormUrl) {
    return {
      valid: true as const,
      mode: "CAPTURE_AND_REDIRECT" as const,
      referralCode: member.referralCode,
      referredByFirstName: firstName,
      // Do not append a stale entry.XXXXX left over from GOOGLE_FORM mode.
      redirectUrl: buildGoogleFormRedirectUrl(
        config.googleFormUrl,
        null,
        member.referralCode,
      ),
      nativeFormConfig: config.nativeFormConfig,
      events: openEvents,
    };
  }

  return {
    valid: true as const,
    mode: "NATIVE" as const,
    referralCode: member.referralCode,
    referredByFirstName: firstName,
    redirectUrl: null,
    nativeFormConfig: config.nativeFormConfig,
    events: openEvents,
  };
}

export async function submitMarketingLead(input: {
  referralCode: string;
  name: string;
  email: string;
  phone: string;
  college?: string | null;
  rollNumber?: string | null;
  year?: string | null;
  campaignId?: string | null;
  campaignName?: string | null;
  customAnswers?: Record<string, unknown> | null;
}) {
  const code = input.referralCode.trim().toUpperCase();
  if (!code) {
    throw new ApiError(400, "A valid referral code is required");
  }

  // Strictly validate referral code on the backend — never trust client member IDs.
  const member = await prisma.marketingMember.findUnique({
    where: { referralCode: code },
  });
  if (!member || !member.isActive) {
    throw new ApiError(
      400,
      "This referral link is invalid or inactive. Please scan an active FED KIIT QR code.",
    );
  }

  const name = input.name.trim();
  const emailNormalized = normalizeEmail(input.email);
  const phoneNormalized = normalizePhone(input.phone);

  if (name.length < 2 || name.length > 120) {
    throw new ApiError(400, "Please enter a valid full name");
  }
  if (!emailNormalized) {
    throw new ApiError(400, "Please enter a valid email address");
  }
  if (!phoneNormalized) {
    throw new ApiError(400, "Please enter a valid phone number (at least 10 digits)");
  }

  // Resolve optional campaign/event name from DB if a valid formId was provided,
  // or fall back to the active campaign configured in MarketingConfig.
  let campaignId: string | null = null;
  let campaignName: string | null = input.campaignName?.trim().slice(0, 120) || null;
  if (input.campaignId && OBJECT_ID_RE.test(input.campaignId)) {
    const form = await prisma.form.findUnique({
      where: { id: input.campaignId },
      select: { id: true, info: true },
    });
    if (form) {
      campaignId = form.id;
      const info = (form.info ?? {}) as EventInfo;
      campaignName = String(info.eventTitle ?? "").trim() || campaignName;
    }
  } else if (!campaignName) {
    const config = await getOrCreateMarketingConfig();
    if (config.activeCampaignId) {
      campaignId = config.activeCampaignId;
      campaignName = config.activeCampaignName || null;
    }
  }

  const college = input.college?.trim().slice(0, 120) || null;
  const rollNumber = input.rollNumber?.trim().slice(0, 40) || null;
  const year = input.year?.trim().slice(0, 30) || null;
  const customAnswers = parseCustomAnswers(input.customAnswers);

  const historyEntry = {
    marketingMemberId: member.id,
    marketingUserId: member.userId,
    referralCode: member.referralCode,
    campaignId,
    campaignName,
    submittedAt: new Date().toISOString(),
  } as unknown as Prisma.InputJsonValue;

  // Helper that merges a duplicate submission into the first-touch lead
  // without changing its marketingMemberId / marketingUserId / referralCode.
  const mergeIntoExisting = async (existing: {
    id: string;
    name: string;
    college: string | null;
    rollNumber: string | null;
    year: string | null;
    campaignId: string | null;
    campaignName: string | null;
    customAnswers: Prisma.JsonValue | null;
  }) => {
    const mergedCustomAnswers = {
      ...parseCustomAnswers(existing.customAnswers),
      ...customAnswers,
    };
    const updated = await prisma.marketingLead.update({
      where: { id: existing.id },
      data: {
        name: existing.name || name,
        college: existing.college || college,
        rollNumber: existing.rollNumber || rollNumber,
        year: existing.year || year,
        campaignId: existing.campaignId || campaignId,
        campaignName: existing.campaignName || campaignName,
        customAnswers:
          Object.keys(mergedCustomAnswers).length > 0
            ? (mergedCustomAnswers as unknown as Prisma.InputJsonValue)
            : undefined,
        submissionCount: { increment: 1 },
        attributionHistory: { push: historyEntry },
      },
      select: {
        id: true,
        name: true,
        conversionStatus: true,
        campaignName: true,
        createdAt: true,
      },
    });

    return {
      lead: updated,
      deduplicated: true,
    };
  };

  // Deduplication: look for an existing lead by normalized email OR normalized phone.
  const existing = await prisma.marketingLead.findFirst({
    where: {
      OR: [
        { emailNormalized },
        { phoneNormalized },
      ],
    },
    orderBy: { createdAt: "asc" },
  });

  if (existing) {
    return mergeIntoExisting(existing);
  }

  try {
    const created = await prisma.marketingLead.create({
      data: {
        name,
        email: input.email.trim(),
        emailNormalized,
        phone: input.phone.trim(),
        phoneNormalized,
        college,
        rollNumber,
        year,
        marketingMemberId: member.id,
        marketingUserId: member.userId,
        referralCode: member.referralCode,
        campaignId,
        campaignName,
        conversionStatus: "PENDING",
        followUpStatus: "NOT_CONTACTED",
        conversions: [],
        submissionCount: 1,
        attributionHistory: [historyEntry],
        customAnswers:
          Object.keys(customAnswers).length > 0
            ? (customAnswers as unknown as Prisma.InputJsonValue)
            : undefined,
      },
      select: {
        id: true,
        name: true,
        conversionStatus: true,
        campaignName: true,
        createdAt: true,
      },
    });

    return {
      lead: created,
      deduplicated: false,
    };
  } catch (err) {
    // Handle concurrent submissions with the exact same email: keep the
    // first-touch OC attribution from whichever insert won the unique index.
    const code = (err as { code?: string })?.code;
    if (code === "P2002") {
      const winner = await prisma.marketingLead.findUnique({
        where: { emailNormalized },
      });
      if (winner) {
        return mergeIntoExisting(winner);
      }
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Automatic Conversion Detection (hooked into Event Registration)
// ---------------------------------------------------------------------------

export type ConversionMatchInput = {
  registrationId: string;
  formId: string;
  eventName: string;
  email: string | null | undefined;
  phones?: Array<string | null | undefined>;
  sections?: unknown;
};

async function runConversionMatchingOnce(input: ConversionMatchInput) {
  const emailNormalized = normalizeEmail(input.email);

  const phoneSet = new Set<string>();
  for (const rawPhone of input.phones ?? []) {
    const n = normalizePhone(rawPhone);
    if (n) phoneSet.add(n);
  }
  for (const sectionPhone of extractPhonesFromSections(input.sections)) {
    phoneSet.add(sectionPhone);
  }
  const normalizedPhones = Array.from(phoneSet);

  // Never match on empty email & empty phone.
  if (!emailNormalized && normalizedPhones.length === 0) {
    return { matched: 0, flagged: 0 };
  }

  const orConditions: Prisma.MarketingLeadWhereInput[] = [];
  if (emailNormalized) {
    orConditions.push({ emailNormalized });
  }
  if (normalizedPhones.length > 0) {
    orConditions.push({ phoneNormalized: { in: normalizedPhones } });
  }

  const candidates = await prisma.marketingLead.findMany({
    where: { OR: orConditions },
    orderBy: { createdAt: "asc" },
  });

  if (candidates.length === 0) {
    return { matched: 0, flagged: 0 };
  }

  const emailMatches = emailNormalized
    ? candidates.filter((c) => c.emailNormalized === emailNormalized)
    : [];
  const phoneMatches =
    normalizedPhones.length > 0
      ? candidates.filter((c) => normalizedPhones.includes(c.phoneNormalized))
      : [];

  // Ambiguous match check:
  // If email matches Lead A and phone matches a DIFFERENT Lead B (disjoint),
  // flag them as REVIEW_REQUIRED instead of silently misattributing.
  const emailIds = new Set(emailMatches.map((c) => c.id));
  const phoneIds = new Set(phoneMatches.map((c) => c.id));
  const hasOverlap = [...emailIds].some((id) => phoneIds.has(id));

  if (emailMatches.length > 0 && phoneMatches.length > 0 && !hasOverlap) {
    const note = `Ambiguous match on registration ${input.registrationId} (${input.eventName}): email (${emailNormalized}) and phone (${normalizedPhones.join(", ")}) matched different leads.`;
    let flagged = 0;

    for (const candidate of candidates) {
      if (candidate.conversionStatus === "CONVERTED") continue;
      await prisma.marketingLead.update({
        where: { id: candidate.id },
        data: {
          conversionStatus: "REVIEW_REQUIRED",
          reviewNote: note,
        },
      });
      flagged += 1;
    }

    return { matched: 0, flagged };
  }

  // Pick the authoritative matching lead(s):
  // If both email and phone overlap on the same lead, prefer that lead;
  // otherwise use the earliest matched lead.
  const targetLead =
    candidates.find((c) => emailIds.has(c.id) && phoneIds.has(c.id)) ??
    emailMatches[0] ??
    phoneMatches[0];

  if (!targetLead) {
    return { matched: 0, flagged: 0 };
  }

  const matchedBy: "EMAIL" | "PHONE" | "EMAIL_AND_PHONE" =
    emailIds.has(targetLead.id) && phoneIds.has(targetLead.id)
      ? "EMAIL_AND_PHONE"
      : emailIds.has(targetLead.id)
        ? "EMAIL"
        : "PHONE";

  const existingConversions = parseConversions(targetLead.conversions);

  // Idempotency: prevent duplicate conversion for the same lead + registration.
  if (
    targetLead.registrationId === input.registrationId ||
    existingConversions.some((c) => c.registrationId === input.registrationId)
  ) {
    return { matched: 0, flagged: 0 };
  }

  const now = new Date();
  const newConversionRecord: LeadConversionRecord = {
    registrationId: input.registrationId,
    formId: input.formId,
    eventName: input.eventName || "FED Event",
    matchedBy,
    convertedAt: now.toISOString(),
  };

  if (targetLead.conversionStatus === "CONVERTED") {
    // Lead already converted previously (multi-event registration):
    // preserve original attribution, registrationId, and convertedAt, while
    // recording the additional event conversion in `conversions`.
    await prisma.marketingLead.update({
      where: { id: targetLead.id },
      data: {
        conversions: {
          push: newConversionRecord as unknown as Prisma.InputJsonValue,
        },
      },
    });
  } else {
    // PENDING (or REVIEW_REQUIRED now unambiguously resolved) -> CONVERTED
    await prisma.marketingLead.update({
      where: { id: targetLead.id },
      data: {
        conversionStatus: "CONVERTED",
        registrationId: input.registrationId,
        matchedFormId: input.formId,
        matchedEventName: input.eventName || "FED Event",
        matchedBy,
        convertedAt: now,
        reviewNote: null,
        conversions: {
          push: newConversionRecord as unknown as Prisma.InputJsonValue,
        },
      },
    });
  }

  return { matched: 1, flagged: 0 };
}

/**
 * Reliable wrapper with retries. Called automatically after every successful
 * event registration. Never throws out so a transient matching failure cannot
 * break or roll back a valid participant registration.
 */
export async function processRegistrationConversion(
  input: ConversionMatchInput,
): Promise<{ matched: number; flagged: number }> {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await runConversionMatchingOnce(input);
    } catch (error) {
      console.error(
        `[marketing:conversion] Attempt ${attempt}/${maxAttempts} failed for registration ${input.registrationId}:`,
        error,
      );
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 150));
      }
    }
  }
  return { matched: 0, flagged: 0 };
}

// ---------------------------------------------------------------------------
// Admin: Centralized Grouped Leads Spreadsheet & Analytics
// ---------------------------------------------------------------------------

export type AdminLeadsFilters = {
  search?: string;
  memberId?: string;
  campaignId?: string;
  conversionStatus?: string;
  followUpStatus?: string;
  dateFrom?: string;
  dateTo?: string;
  groupSort?: "name" | "leads" | "converted" | "rate";
  originOverride?: string;
};

export async function getAdminMarketingLeadsAndAnalytics(
  filters: AdminLeadsFilters = {},
): Promise<{
  groups: GroupedMarketingLeads[];
  analytics: MarketingAnalyticsSummary;
  events: MarketingEventOption[];
  filteredLeadCount: number;
}> {
  const [members, allLeads, events] = await Promise.all([
    prisma.marketingMember.findMany({
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            access: true,
            img: true,
          },
        },
      },
    }),
    prisma.marketingLead.findMany({
      orderBy: { createdAt: "desc" },
    }),
    listMarketingEventOptions(false),
  ]);

  const memberById = new Map(members.map((m) => [m.id, m]));

  // --- Global Analytics (computed across ALL leads & members) --------------
  const memberStats = new Map<
    string,
    { total: number; converted: number; pending: number; review: number }
  >();
  const eventStats = new Map<
    string,
    { eventName: string; total: number; converted: number; pending: number; review: number }
  >();

  let totalConverted = 0;
  let totalPending = 0;
  let totalReview = 0;

  for (const lead of allLeads) {
    if (lead.conversionStatus === "CONVERTED") totalConverted += 1;
    else if (lead.conversionStatus === "REVIEW_REQUIRED") totalReview += 1;
    else totalPending += 1;

    const mStat = memberStats.get(lead.marketingMemberId) ?? {
      total: 0,
      converted: 0,
      pending: 0,
      review: 0,
    };
    mStat.total += 1;
    if (lead.conversionStatus === "CONVERTED") mStat.converted += 1;
    else if (lead.conversionStatus === "REVIEW_REQUIRED") mStat.review += 1;
    else mStat.pending += 1;
    memberStats.set(lead.marketingMemberId, mStat);

    const parsedConvs = parseConversions(lead.conversions);
    if (parsedConvs.length > 0) {
      const seenEvents = new Set<string>();
      for (const conv of parsedConvs) {
        const evKey = conv.formId || "GENERAL";
        if (seenEvents.has(evKey)) continue;
        seenEvents.add(evKey);
        const evName = conv.eventName || "General / Unspecified";
        const eStat = eventStats.get(evKey) ?? {
          eventName: evName,
          total: 0,
          converted: 0,
          pending: 0,
          review: 0,
        };
        eStat.total += 1;
        eStat.converted += 1;
        eventStats.set(evKey, eStat);
      }
    } else {
      const evKey = lead.matchedFormId || lead.campaignId || "GENERAL";
      const evName =
        lead.matchedEventName || lead.campaignName || "General / Unspecified";
      const eStat = eventStats.get(evKey) ?? {
        eventName: evName,
        total: 0,
        converted: 0,
        pending: 0,
        review: 0,
      };
      eStat.total += 1;
      if (lead.conversionStatus === "CONVERTED") eStat.converted += 1;
      else if (lead.conversionStatus === "REVIEW_REQUIRED") eStat.review += 1;
      else eStat.pending += 1;
      eventStats.set(evKey, eStat);
    }
  }

  const memberPerformance: MarketingMemberSummary[] = members
    .map((m) => {
      const s = memberStats.get(m.id) ?? {
        total: 0,
        converted: 0,
        pending: 0,
        review: 0,
      };
      return {
        id: m.id,
        userId: m.userId,
        name: m.user.name?.trim() || m.user.email,
        email: m.user.email,
        access: m.user.access,
        img: m.user.img ?? null,
        referralCode: m.referralCode,
        referralUrl: buildReferralUrl(m.referralCode, null, filters.originOverride),
        isActive: m.isActive,
        assignedAt: m.assignedAt.toISOString(),
        revokedAt: m.revokedAt ? m.revokedAt.toISOString() : null,
        totalLeads: s.total,
        convertedLeads: s.converted,
        pendingLeads: s.pending,
        reviewLeads: s.review,
        conversionRate: computeConversionRate(s.converted, s.total),
      };
    })
    .sort((a, b) => b.convertedLeads - a.convertedLeads || b.totalLeads - a.totalLeads);

  const eventPerformance: EventPerformanceRow[] = Array.from(eventStats.entries())
    .map(([eventId, s]) => ({
      eventId,
      eventName: s.eventName,
      totalLeads: s.total,
      convertedLeads: s.converted,
      pendingLeads: s.pending,
      reviewLeads: s.review,
      conversionRate: computeConversionRate(s.converted, s.total),
    }))
    .sort((a, b) => b.totalLeads - a.totalLeads);

  const analytics: MarketingAnalyticsSummary = {
    totalMarketingMembers: members.length,
    activeMarketingMembers: members.filter((m) => m.isActive).length,
    totalLeads: allLeads.length,
    convertedLeads: totalConverted,
    pendingLeads: totalPending,
    reviewLeads: totalReview,
    overallConversionRate: computeConversionRate(totalConverted, allLeads.length),
    memberPerformance,
    eventPerformance,
  };

  // --- Filter leads for the centralized grouped spreadsheet ----------------
  const q = (filters.search ?? "").trim().toLowerCase();
  const dateFromMs = filters.dateFrom
    ? Date.parse(`${filters.dateFrom}T00:00:00.000+05:30`)
    : NaN;
  const dateToMs = filters.dateTo
    ? Date.parse(`${filters.dateTo}T23:59:59.999+05:30`)
    : NaN;

  const filteredLeads = allLeads.filter((lead) => {
    if (filters.memberId && lead.marketingMemberId !== filters.memberId) {
      return false;
    }
    if (filters.campaignId) {
      if (filters.campaignId === "GENERAL") {
        if (lead.campaignId || lead.matchedFormId) return false;
      } else {
        const matchesConversion = parseConversions(lead.conversions).some(
          (c) => c.formId === filters.campaignId,
        );
        if (
          lead.campaignId !== filters.campaignId &&
          lead.matchedFormId !== filters.campaignId &&
          !matchesConversion
        ) {
          return false;
        }
      }
    }
    if (
      filters.conversionStatus &&
      lead.conversionStatus !== filters.conversionStatus
    ) {
      return false;
    }
    if (
      filters.followUpStatus &&
      lead.followUpStatus !== filters.followUpStatus
    ) {
      return false;
    }
    const createdMs = lead.createdAt.getTime();
    if (Number.isFinite(dateFromMs) && createdMs < dateFromMs) return false;
    if (Number.isFinite(dateToMs) && createdMs > dateToMs) return false;

    if (q) {
      const m = memberById.get(lead.marketingMemberId);
      const memberName = (m?.user.name ?? "").toLowerCase();
      const hay = [
        lead.name,
        lead.email,
        lead.phone,
        lead.rollNumber ?? "",
        lead.college ?? "",
        lead.referralCode,
        lead.campaignName ?? "",
        lead.matchedEventName ?? "",
        memberName,
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  // --- Group leads strictly by marketing member ----------------------------
  const groupMap = new Map<string, GroupedMarketingLeads>();

  // Include active members with 0 leads ONLY when no narrowing filters are applied
  const hasNarrowingFilter = Boolean(
    q ||
      filters.memberId ||
      filters.campaignId ||
      filters.conversionStatus ||
      filters.followUpStatus ||
      filters.dateFrom ||
      filters.dateTo,
  );

  if (!hasNarrowingFilter) {
    for (const m of members) {
      if (!m.isActive) continue;
      groupMap.set(m.id, {
        marketingMemberId: m.id,
        marketingUserId: m.userId,
        memberName: m.user.name?.trim() || m.user.email,
        memberEmail: m.user.email,
        memberAccess: m.user.access,
        referralCode: m.referralCode,
        isActive: m.isActive,
        totalLeads: 0,
        convertedLeads: 0,
        pendingLeads: 0,
        reviewLeads: 0,
        conversionRate: 0,
        leads: [],
      });
    }
  }

  for (const lead of filteredLeads) {
    const m = memberById.get(lead.marketingMemberId);
    const memberName = m?.user.name?.trim() || m?.user.email || "Unknown Member";
    const memberEmail = m?.user.email || "";

    let group = groupMap.get(lead.marketingMemberId);
    if (!group) {
      group = {
        marketingMemberId: lead.marketingMemberId,
        marketingUserId: lead.marketingUserId,
        memberName,
        memberEmail,
        memberAccess: m?.user.access || "MARKETING",
        referralCode: lead.referralCode,
        isActive: m?.isActive ?? false,
        totalLeads: 0,
        convertedLeads: 0,
        pendingLeads: 0,
        reviewLeads: 0,
        conversionRate: 0,
        leads: [],
      };
      groupMap.set(lead.marketingMemberId, group);
    }

    const row: MarketingLeadRow = {
      id: lead.id,
      name: lead.name,
      email: lead.email,
      phone: lead.phone,
      college: lead.college ?? null,
      rollNumber: lead.rollNumber ?? null,
      year: lead.year ?? null,
      marketingMemberId: lead.marketingMemberId,
      marketingUserId: lead.marketingUserId,
      marketingMemberName: memberName,
      marketingMemberEmail: memberEmail,
      referralCode: lead.referralCode,
      campaignId: lead.campaignId ?? null,
      campaignName: lead.campaignName ?? null,
      conversionStatus: lead.conversionStatus as ConversionStatus,
      registrationId: lead.registrationId ?? null,
      matchedFormId: lead.matchedFormId ?? null,
      matchedEventName: lead.matchedEventName ?? null,
      matchedBy: lead.matchedBy ?? null,
      convertedAt: lead.convertedAt ? lead.convertedAt.toISOString() : null,
      conversions: parseConversions(lead.conversions),
      reviewNote: lead.reviewNote ?? null,
      followUpStatus: lead.followUpStatus as FollowUpStatus,
      followUpNotes: lead.followUpNotes ?? null,
      lastFollowedUpAt: lead.lastFollowedUpAt
        ? lead.lastFollowedUpAt.toISOString()
        : null,
      submissionCount: lead.submissionCount,
      customAnswers: parseCustomAnswers(lead.customAnswers),
      createdAt: lead.createdAt.toISOString(),
    };

    group.leads.push(row);
    group.totalLeads += 1;
    if (row.conversionStatus === "CONVERTED") group.convertedLeads += 1;
    else if (row.conversionStatus === "REVIEW_REQUIRED") group.reviewLeads += 1;
    else group.pendingLeads += 1;
  }

  const groups = Array.from(groupMap.values()).map((g) => {
    // Leads within each group sorted newest first
    g.leads.sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
    g.conversionRate = computeConversionRate(g.convertedLeads, g.totalLeads);
    return g;
  });

  // Sort member groups alphabetically by default, or by selected metric
  const sortMode = filters.groupSort ?? "name";
  groups.sort((a, b) => {
    if (sortMode === "leads") {
      return b.totalLeads - a.totalLeads || a.memberName.localeCompare(b.memberName);
    }
    if (sortMode === "converted") {
      return b.convertedLeads - a.convertedLeads || a.memberName.localeCompare(b.memberName);
    }
    if (sortMode === "rate") {
      return b.conversionRate - a.conversionRate || a.memberName.localeCompare(b.memberName);
    }
    return a.memberName.localeCompare(b.memberName);
  });

  return {
    groups,
    analytics,
    events,
    filteredLeadCount: filteredLeads.length,
  };
}

// ---------------------------------------------------------------------------
// Admin: Follow-up updates (separate from automatic conversion status)
// ---------------------------------------------------------------------------

export async function updateLeadFollowUp(input: {
  leadId: string;
  followUpStatus?: string;
  followUpNotes?: string | null;
  dismissReview?: boolean;
}) {
  if (!OBJECT_ID_RE.test(input.leadId)) {
    throw new ApiError(400, "Invalid lead ID");
  }

  const existing = await prisma.marketingLead.findUnique({
    where: { id: input.leadId },
  });
  if (!existing) {
    throw new ApiError(404, "Lead not found");
  }

  const data: Prisma.MarketingLeadUpdateInput = {};

  if (input.followUpStatus !== undefined) {
    if (!VALID_FOLLOW_UP_STATUSES.has(input.followUpStatus as FollowUpStatus)) {
      throw new ApiError(400, "Invalid follow-up status");
    }
    data.followUpStatus = input.followUpStatus;
    data.lastFollowedUpAt = new Date();
  }

  if (input.followUpNotes !== undefined) {
    data.followUpNotes =
      input.followUpNotes === null
        ? null
        : input.followUpNotes.trim().slice(0, 1000);
    data.lastFollowedUpAt = new Date();
  }

  // Only allows clearing a REVIEW_REQUIRED flag back to PENDING;
  // conversionStatus -> CONVERTED remains strictly automatic via registration.
  if (input.dismissReview && existing.conversionStatus === "REVIEW_REQUIRED") {
    data.conversionStatus = "PENDING";
    data.reviewNote = null;
  }

  const updated = await prisma.marketingLead.update({
    where: { id: input.leadId },
    data,
  });

  return {
    id: updated.id,
    followUpStatus: updated.followUpStatus as FollowUpStatus,
    followUpNotes: updated.followUpNotes ?? null,
    lastFollowedUpAt: updated.lastFollowedUpAt?.toISOString() ?? null,
    conversionStatus: updated.conversionStatus as ConversionStatus,
    reviewNote: updated.reviewNote ?? null,
  };
}

export async function deleteMarketingLead(leadId: string) {
  if (!OBJECT_ID_RE.test(leadId)) {
    throw new ApiError(400, "Invalid lead ID");
  }

  const existing = await prisma.marketingLead.findUnique({
    where: { id: leadId },
    select: { id: true, name: true },
  });
  if (!existing) {
    throw new ApiError(404, "Lead not found");
  }

  await prisma.marketingLead.delete({
    where: { id: leadId },
  });

  return { id: existing.id, name: existing.name };
}

// ---------------------------------------------------------------------------
// Marketing Member: Personal Dashboard (strictly scoped to own leads)
// ---------------------------------------------------------------------------

export async function getMemberMarketingDashboard(input: {
  marketingMemberId: string;
  userId: string;
  originOverride?: string;
}): Promise<MemberMarketingDashboardData> {
  const [member, leads, campaigns, config] = await Promise.all([
    prisma.marketingMember.findFirst({
      where: {
        id: input.marketingMemberId,
        userId: input.userId,
        isActive: true,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            access: true,
          },
        },
      },
    }),
    prisma.marketingLead.findMany({
      where: { marketingMemberId: input.marketingMemberId },
      orderBy: { createdAt: "desc" },
    }),
    listMarketingEventOptions(true),
    getOrCreateMarketingConfig(),
  ]);

  if (!member) {
    throw new ApiError(403, "Active marketing member access required");
  }

  const referralUrl = buildReferralUrl(
    member.referralCode,
    null,
    input.originOverride,
  );
  const qrDataUrl = await generateQrDataUrl(referralUrl);

  const convertedLeads = leads.filter(
    (l) => l.conversionStatus === "CONVERTED",
  ).length;
  const reviewLeads = leads.filter(
    (l) => l.conversionStatus === "REVIEW_REQUIRED",
  ).length;
  const pendingLeads = leads.length - convertedLeads - reviewLeads;

  return {
    member: {
      id: member.id,
      userId: member.userId,
      name: member.user.name?.trim() || member.user.email,
      email: member.user.email,
      access: member.user.access,
      referralCode: member.referralCode,
      referralUrl,
      qrDataUrl,
      assignedAt: member.assignedAt.toISOString(),
    },
    activeDestination: {
      mode: config.mode,
      googleFormUrl: config.googleFormUrl,
      activeCampaignName: config.activeCampaignName,
    },
    stats: {
      totalLeads: leads.length,
      convertedLeads,
      pendingLeads,
      reviewLeads,
      conversionRate: computeConversionRate(convertedLeads, leads.length),
    },
    campaigns,
    leads: leads.map((l) => ({
      id: l.id,
      name: l.name,
      email: l.email,
      phone: l.phone,
      college: l.college ?? null,
      campaignName: l.campaignName ?? null,
      conversionStatus: l.conversionStatus as ConversionStatus,
      matchedEventName: l.matchedEventName ?? null,
      convertedAt: l.convertedAt ? l.convertedAt.toISOString() : null,
      createdAt: l.createdAt.toISOString(),
    })),
  };
}
