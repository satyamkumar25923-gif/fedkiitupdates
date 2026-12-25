import { z } from "zod";

import { body, expressError, handle, json } from "@/lib/api/express";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/api/rate-limit";
import { submitMarketingLead } from "@/lib/services/marketing";

const submitLeadSchema = z.object({
  referralCode: z.string().min(1, "Referral code is required").max(40),
  name: z.string().min(2, "Name must be at least 2 characters").max(120),
  email: z.string().email("Please enter a valid email address").max(160),
  phone: z.string().min(7, "Please enter a valid phone number").max(25),
  college: z.string().max(120).optional().nullable(),
  rollNumber: z.string().max(40).optional().nullable(),
  year: z.string().max(30).optional().nullable(),
  campaignId: z.string().max(40).optional().nullable(),
  customAnswers: z.record(z.string(), z.unknown()).optional().nullable(),
});

/**
 * POST /api/marketing/leads
 * Public (rate-limited): submits a marketing lead captured via QR referral.
 * Referral attribution is strictly validated on the backend using referralCode.
 */
export async function POST(request: Request) {
  return handle(async () => {
    const raw = await body(request);
    const parsed = submitLeadSchema.safeParse(raw);
    if (!parsed.success) {
      return expressError(400, parsed.error.issues[0]?.message ?? "Invalid input");
    }

    await enforceRateLimit(RATE_LIMITS.marketingLeadIp);
    await enforceRateLimit({
      ...RATE_LIMITS.marketingLead,
      subject: parsed.data.email.trim().toLowerCase(),
    });

    const result = await submitMarketingLead(parsed.data);

    return json(
      {
        success: true,
        message: result.deduplicated
          ? "Your details are already recorded with FED KIIT. You are all set to register for events!"
          : "Thank you! Your details have been submitted successfully.",
        data: result,
      },
      result.deduplicated ? 200 : 201,
    );
  });
}
