export type ConversionStatus = "PENDING" | "CONVERTED" | "REVIEW_REQUIRED";

export type FollowUpStatus =
  | "NOT_CONTACTED"
  | "CONTACTED"
  | "INTERESTED"
  | "NOT_INTERESTED"
  | "FOLLOW_UP_REQUIRED";

export const FOLLOW_UP_STATUSES: readonly {
  value: FollowUpStatus;
  label: string;
}[] = [
  { value: "NOT_CONTACTED", label: "Not Contacted" },
  { value: "CONTACTED", label: "Contacted" },
  { value: "INTERESTED", label: "Interested" },
  { value: "NOT_INTERESTED", label: "Not Interested" },
  { value: "FOLLOW_UP_REQUIRED", label: "Follow-up Required" },
] as const;

export const CONVERSION_STATUS_LABELS: Record<ConversionStatus, string> = {
  PENDING: "Pending",
  CONVERTED: "Converted",
  REVIEW_REQUIRED: "Review Required",
};

export type LeadConversionRecord = {
  registrationId: string;
  formId: string;
  eventName: string;
  matchedBy: "EMAIL" | "PHONE" | "EMAIL_AND_PHONE";
  convertedAt: string;
};

export type MarketingMemberSummary = {
  id: string;
  userId: string;
  name: string;
  email: string;
  access: string;
  img: string | null;
  referralCode: string;
  referralUrl: string;
  isActive: boolean;
  assignedAt: string;
  revokedAt: string | null;
  totalLeads: number;
  convertedLeads: number;
  pendingLeads: number;
  reviewLeads: number;
  conversionRate: number;
};

export type EligibleOcMember = {
  id: string;
  name: string;
  email: string;
  access: string;
  img: string | null;
  isMarketingActive: boolean;
  hasHistoricalMarketingProfile: boolean;
  referralCode: string | null;
};

export type MarketingLeadRow = {
  id: string;
  name: string;
  email: string;
  phone: string;
  college: string | null;
  rollNumber: string | null;
  year: string | null;
  marketingMemberId: string;
  marketingUserId: string;
  marketingMemberName: string;
  marketingMemberEmail: string;
  referralCode: string;
  campaignId: string | null;
  campaignName: string | null;
  conversionStatus: ConversionStatus;
  registrationId: string | null;
  matchedFormId: string | null;
  matchedEventName: string | null;
  matchedBy: string | null;
  convertedAt: string | null;
  conversions: LeadConversionRecord[];
  reviewNote: string | null;
  followUpStatus: FollowUpStatus;
  followUpNotes: string | null;
  lastFollowedUpAt: string | null;
  submissionCount: number;
  customAnswers: Record<string, string>;
  createdAt: string;
};

export type GroupedMarketingLeads = {
  marketingMemberId: string;
  marketingUserId: string;
  memberName: string;
  memberEmail: string;
  memberAccess: string;
  referralCode: string;
  isActive: boolean;
  totalLeads: number;
  convertedLeads: number;
  pendingLeads: number;
  reviewLeads: number;
  conversionRate: number;
  leads: MarketingLeadRow[];
};

export type EventPerformanceRow = {
  eventId: string;
  eventName: string;
  totalLeads: number;
  convertedLeads: number;
  pendingLeads: number;
  reviewLeads?: number;
  conversionRate: number;
};

export type MarketingAnalyticsSummary = {
  totalMarketingMembers: number;
  activeMarketingMembers: number;
  totalLeads: number;
  convertedLeads: number;
  pendingLeads: number;
  reviewLeads: number;
  overallConversionRate: number;
  memberPerformance: MarketingMemberSummary[];
  eventPerformance: EventPerformanceRow[];
};

export type MarketingLeadMode =
  | "NATIVE"
  | "CAPTURE_AND_REDIRECT"
  | "GOOGLE_FORM";

export type CustomFieldType =
  | "text"
  | "textarea"
  | "number"
  | "select"
  | "checkbox";

export type CustomFormField = {
  id: string;
  label: string;
  type: CustomFieldType;
  placeholder?: string;
  required: boolean;
  options?: string[];
};

export type NativeFormConfig = {
  title: string;
  description: string;
  submitLabel: string;
  showEventPicker: boolean;
  showCollege: boolean;
  showRollNumber: boolean;
  showYear: boolean;
  customFields: CustomFormField[];
};

export type MarketingConfigData = {
  mode: MarketingLeadMode;
  googleFormUrl: string;
  googleFormRefEntryId: string;
  activeCampaignId: string;
  activeCampaignName: string;
  nativeFormConfig: NativeFormConfig;
  webhookSecret: string;
  updatedAt: string;
};

export type MarketingEventOption = {
  id: string;
  title: string;
};

export type MemberMarketingDashboardData = {
  member: {
    id: string;
    userId: string;
    name: string;
    email: string;
    access: string;
    referralCode: string;
    referralUrl: string;
    qrDataUrl: string;
    assignedAt: string;
  };
  activeDestination: {
    mode: MarketingLeadMode;
    googleFormUrl: string;
    activeCampaignName: string;
  };
  stats: {
    totalLeads: number;
    convertedLeads: number;
    pendingLeads: number;
    reviewLeads: number;
    conversionRate: number;
  };
  campaigns: MarketingEventOption[];
  leads: Array<{
    id: string;
    name: string;
    email: string;
    phone: string;
    college: string | null;
    campaignName: string | null;
    conversionStatus: ConversionStatus;
    matchedEventName: string | null;
    convertedAt: string | null;
    createdAt: string;
  }>;
};
