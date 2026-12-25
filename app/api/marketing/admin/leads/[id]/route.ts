import { z } from "zod";

import { body, expressError, handle, json } from "@/lib/api/express";
import { requireMarketingAdmin } from "@/lib/auth/marketing";
import { deleteMarketingLead, updateLeadFollowUp } from "@/lib/services/marketing";

const patchLeadSchema = z.object({
  followUpStatus: z
    .enum([
      "NOT_CONTACTED",
      "CONTACTED",
      "INTERESTED",
      "NOT_INTERESTED",
      "FOLLOW_UP_REQUIRED",
    ])
    .optional(),
  followUpNotes: z.string().max(1000).nullable().optional(),
  dismissReview: z.boolean().optional(),
});

/**
 * PATCH /api/marketing/admin/leads/[id]
 * Admin only: updates follow-up status/notes (separate from automatic
 * conversion status). Does NOT allow manually setting conversionStatus to
 * CONVERTED.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    await requireMarketingAdmin();
    const { id } = await context.params;
    const raw = await body(request);
    const parsed = patchLeadSchema.safeParse(raw);
    if (!parsed.success) {
      return expressError(400, parsed.error.issues[0]?.message ?? "Invalid input");
    }

    const updated = await updateLeadFollowUp({
      leadId: id,
      followUpStatus: parsed.data.followUpStatus,
      followUpNotes: parsed.data.followUpNotes,
      dismissReview: parsed.data.dismissReview,
    });

    return json({
      success: true,
      message: "Lead follow-up updated",
      data: updated,
    });
  });
}

/**
 * DELETE /api/marketing/admin/leads/[id]
 * Admin only: permanently removes a test or spam marketing lead.
 */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    await requireMarketingAdmin();
    const { id } = await context.params;
    const deleted = await deleteMarketingLead(id);
    return json({
      success: true,
      message: `Deleted lead "${deleted.name}"`,
      data: deleted,
    });
  });
}
