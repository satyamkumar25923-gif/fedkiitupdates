import { NextResponse } from "next/server";
import * as XLSX from "xlsx";

import { handle } from "@/lib/api/express";
import { requireMarketingAdmin } from "@/lib/auth/marketing";
import { getAdminMarketingLeadsAndAnalytics } from "@/lib/services/marketing";

/** Prevents Excel/Sheets formula injection when opening user-supplied text. */
function safeCell(value: string | number | null | undefined): string | number {
  if (typeof value === "number") return value;
  const s = value ?? "";
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

/** Auto-sizes column widths and row heights so text is readable on open. */
function autoFitSheet(
  sheet: XLSX.WorkSheet,
  rows: Array<Record<string, string | number>>,
) {
  if (rows.length === 0) return;
  const keys = Object.keys(rows[0]!);
  const colWidths = keys.map((key) => {
    let maxLen = key.length;
    for (const row of rows) {
      const text = String(row[key] ?? "");
      for (const line of text.split(/\r?\n/)) {
        if (line.length > maxLen) maxLen = line.length;
      }
    }
    return Math.min(50, Math.max(12, maxLen + 4));
  });

  sheet["!cols"] = colWidths.map((wch) => ({ wch }));
  sheet["!rows"] = [
    { hpt: 24 },
    ...rows.map((row) => {
      let maxLines = 1;
      keys.forEach((key, idx) => {
        const text = String(row[key] ?? "");
        const width = Math.max(10, colWidths[idx]! - 2);
        const lines = text.split(/\r?\n/).reduce((sum, line) => {
          return sum + Math.max(1, Math.ceil(line.length / width));
        }, 0);
        if (lines > maxLines) maxLines = lines;
      });
      return { hpt: Math.max(20, maxLines * 15 + 6) };
    }),
  ];
}

/**
 * GET /api/marketing/admin/leads/export
 * Admin only: exports filtered marketing leads as an Excel (.xlsx) workbook
 * organized and grouped by Marketing Member, plus a Member Analytics summary sheet.
 */
export async function GET(request: Request) {
  return handle(async () => {
    await requireMarketingAdmin();

    const url = new URL(request.url);
    const sp = url.searchParams;
    const rawSort = sp.get("groupSort");
    const groupSort =
      rawSort === "leads" || rawSort === "converted" || rawSort === "rate"
        ? rawSort
        : "name";

    const { groups, analytics } = await getAdminMarketingLeadsAndAnalytics({
      search: sp.get("search") ?? undefined,
      memberId: sp.get("memberId") ?? undefined,
      campaignId: sp.get("campaignId") ?? undefined,
      conversionStatus: sp.get("conversionStatus") ?? undefined,
      followUpStatus: sp.get("followUpStatus") ?? undefined,
      dateFrom: sp.get("dateFrom") ?? undefined,
      dateTo: sp.get("dateTo") ?? undefined,
      groupSort,
      originOverride: url.origin,
    });

    const customKeys = new Set<string>();
    for (const group of groups) {
      for (const lead of group.leads) {
        for (const key of Object.keys(lead.customAnswers ?? {})) {
          customKeys.add(key);
        }
      }
    }
    const orderedCustomKeys = Array.from(customKeys);

    const leadRows: Array<Record<string, string | number>> = [];
    for (const group of groups) {
      for (const lead of group.leads) {
        const customCols: Record<string, string | number> = {};
        for (const key of orderedCustomKeys) {
          customCols[key] = safeCell(lead.customAnswers?.[key] ?? "");
        }
        leadRows.push({
          "Marketing Member": safeCell(group.memberName),
          "Marketing Member ID": safeCell(group.marketingUserId),
          "Referral Code": safeCell(group.referralCode),
          "Lead Name": safeCell(lead.name),
          Email: safeCell(lead.email),
          Phone: safeCell(lead.phone),
          College: safeCell(lead.college ?? ""),
          "Roll Number": safeCell(lead.rollNumber ?? ""),
          Year: safeCell(lead.year ?? ""),
          ...customCols,
          "Event / Campaign": safeCell(
            lead.matchedEventName || lead.campaignName || "General",
          ),
          "Conversion Status": safeCell(lead.conversionStatus),
          "Matched Registration ID": safeCell(lead.registrationId ?? ""),
          "Registration / Converted Date": lead.convertedAt
            ? new Date(lead.convertedAt).toLocaleString("en-IN")
            : "",
          "Follow-up Status": safeCell(lead.followUpStatus),
          "Follow-up Notes": safeCell(lead.followUpNotes ?? ""),
          "Last Followed Up": lead.lastFollowedUpAt
            ? new Date(lead.lastFollowedUpAt).toLocaleString("en-IN")
            : "",
          "Lead Created Date": new Date(lead.createdAt).toLocaleString("en-IN"),
        });
      }
    }

    const summaryRows = analytics.memberPerformance.map((m) => ({
      "Marketing Member": safeCell(m.name),
      Email: safeCell(m.email),
      Role: safeCell(m.access),
      "Referral Code": safeCell(m.referralCode),
      Status: m.isActive ? "Active" : "Revoked",
      "Total Leads": m.totalLeads,
      "Converted Leads": m.convertedLeads,
      "Pending Leads": m.pendingLeads,
      "Review Required": m.reviewLeads,
      "Conversion Rate (%)": m.conversionRate,
    }));

    const finalLeadRows: Array<Record<string, string | number>> =
      leadRows.length > 0
        ? leadRows
        : [{ Message: "No marketing leads match the current filters" }];
    const finalSummaryRows: Array<Record<string, string | number>> =
      summaryRows.length > 0
        ? summaryRows
        : [{ Message: "No marketing members assigned yet" }];

    const workbook = XLSX.utils.book_new();
    const leadsSheet = XLSX.utils.json_to_sheet(finalLeadRows);
    const summarySheet = XLSX.utils.json_to_sheet(finalSummaryRows);

    autoFitSheet(leadsSheet, finalLeadRows);
    autoFitSheet(summarySheet, finalSummaryRows);

    XLSX.utils.book_append_sheet(workbook, leadsSheet, "Leads By Member");
    XLSX.utils.book_append_sheet(workbook, summarySheet, "Member Analytics");

    const buffer = XLSX.write(workbook, {
      type: "buffer",
      bookType: "xlsx",
    }) as Buffer;

    const stamp = new Date().toISOString().slice(0, 10);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="FED-KIIT-Marketing-Leads-${stamp}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
