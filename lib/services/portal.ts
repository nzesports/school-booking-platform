import {
  ambassadors as demoAmbassadors,
  auditLogs as demoAuditLogs,
  bookingRequests as demoBookingRequests,
  emailTemplates as demoEmailTemplates,
  faqs as demoFaqs,
  paymentRecords as demoPayments,
  presentations as demoPresentations,
  regions as demoRegions,
  reportSummaries as demoReports,
  resources as demoResources,
  schools as demoSchools,
  tasks as demoTasks,
  testimonials as demoTestimonials,
  trainingModules as demoTrainingModules
} from "@/lib/domain/demo-data";
import type {
  AmbassadorProfile,
  BookingActivityLogSummary,
  BookingRequestView,
  BookingSessionView,
  EmailTemplateSummary,
  HomepageSectionRecord,
  PaymentRecord,
  PortalNotification,
  PresentationType,
  Region,
  ResourceAudience,
  ReportSummary,
  Role,
  School,
  SchoolFeedbackSummary,
  SessionApplicant,
  TrainingModule,
  UserSummary
} from "@/lib/domain/types";
import { unstable_cache } from "next/cache";

import { loadSessionRescheduleHistory } from "@/lib/services/session-change-history";
import { isOtherRegionSlug } from "@/lib/domain/regions";
import { PLATFORM_DATA_TAG } from "@/lib/services/cache-tags";
import { splitContentLines } from "@/lib/services/presentations";
import { publicAssetUrl } from "@/lib/services/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import { isCountedPresentation, isFutureSession } from "@/lib/services/dashboard-insights";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { nzDayKey } from "@/lib/same-day-sessions";
import { isAwaitingCustomReview } from "@/lib/payment-breakdown";
import { formatCurrency, toYouTubeEmbedUrl } from "@/lib/utils";

// Same rule as isAwaitingCustomReview, on a raw payments row.
function rawPaymentAwaitingReview(payment: Record<string, unknown>) {
  return isAwaitingCustomReview({
    reviewRequired: Boolean(payment.review_required),
    customReviewedAt: (payment.custom_reviewed_at as string | null) ?? null,
    status: String(payment.status)
  });
}

export type ResourceCategory = "resource" | "training" | "presentation_material";
export type ResourceSharingScope = "internal" | "public";

export type ResourceRecord = {
  id: string;
  title: string;
  description: string;
  type: string;
  category: ResourceCategory;
  audience: ResourceAudience;
  audiences: ResourceAudience[];
  sharingScope: ResourceSharingScope;
  tags: string[];
  trainingPackId?: string;
  trainingPackIds?: string[];
  presentationTypeId?: string;
  presentationSlug?: string;
  presentationTitle?: string;
  presentationAccentColor?: string;
  storagePath?: string;
  externalUrl?: string;
  youtubeUrl?: string;
  downloadUrl?: string;
  embedUrl?: string;
  versionLabel?: string;
  isCurrent: boolean;
  isActive: boolean;
  /** Leads the public /resources page (website resources only). */
  isFeatured?: boolean;
  thumbnailPath?: string;
  thumbnailUrl?: string;
  updatedAt?: string;
  createdByName?: string;
};

export type TrainingPackRecord = {
  id: string;
  title: string;
  presentationTypeId?: string;
  createdAt?: string;
};

type RoleSummary = {
  id: string;
  name: string;
  description: string;
  isSystemRole: boolean;
  memberCount: number;
};

type AuditLogRecord = {
  id: string;
  action: string;
  entityType: string;
  actor: string;
  createdAt: string;
};

export type StaffPortalData = {
  bookings: BookingRequestView[];
  schools: School[];
  ambassadors: AmbassadorProfile[];
  presentations: PresentationType[];
  regions: Array<{ id: string; name: string; slug: string; isActive: boolean }>;
  reports: ReportSummary[];
  schoolReviews: SchoolFeedbackSummary[];
  payments: PaymentRecord[];
  resources: ResourceRecord[];
  trainingPacks: TrainingPackRecord[];
  notifications: PortalNotification[];
  activityLogs: BookingActivityLogSummary[];
  upcomingSessions: BookingSessionView[];
  settings: Array<{ key: string; value: string }>;
  tasks: Array<{ id: string; title: string; value: string; detail: string }>;
};

export type AdminPortalData = {
  bookings: BookingRequestView[];
  schools: School[];
  ambassadors: AmbassadorProfile[];
  presentations: PresentationType[];
  presentationsCount: number;
  regions: Array<{ id: string; name: string; slug: string; isActive: boolean }>;
  resources: ResourceRecord[];
  trainingPacks: TrainingPackRecord[];
  notifications: PortalNotification[];
  activityLogs: BookingActivityLogSummary[];
  reports: ReportSummary[];
  schoolReviews: SchoolFeedbackSummary[];
  payments: PaymentRecord[];
  upcomingSessions: BookingSessionView[];
  users: UserSummary[];
  roles: RoleSummary[];
  homepageSections: HomepageSectionRecord[];
  emailTemplates: EmailTemplateSummary[];
  auditLogs: AuditLogRecord[];
  faqs: Array<{ id: string; question: string; answer: string }>;
  settings: Array<{ key: string; value: string }>;
};

export type SchoolProfileDetails = {
  id: string;
  name: string;
  city: string;
  address: string;
  suburb: string;
  postcode: string;
  logoUrl: string | null;
  profileNotes: string | null;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
};

export type SchoolPortalData = {
  school: SchoolProfileDetails | null;
  bookings: BookingRequestView[];
  resources: ResourceRecord[];
  myReviews: SchoolFeedbackSummary[];
};

export type AmbassadorPortalData = {
  ambassador: AmbassadorProfile;
  schools: School[];
  presentations: PresentationType[];
  openSessions: BookingSessionView[];
  assignedSessions: BookingSessionView[];
  sourcedBookings: BookingRequestView[];
  reports: ReportSummary[];
  resources: ResourceRecord[];
  payments: PaymentRecord[];
  trainingModules: TrainingModule[];
  trainingPacks: TrainingPackRecord[];
  regions: Region[];
};

type RawPlatformData = Awaited<ReturnType<typeof loadPlatformDataUncached>>;

// Every portal page render used to run all of these table reads directly,
// which was the platform's dominant source of database disk IO. The load is
// user-independent (per-user filtering happens in the mappers), so one cached
// copy is shared across all portals and users for up to 60 seconds; every
// server action busts PLATFORM_DATA_TAG on write so changes appear instantly.
const loadPlatformData = unstable_cache(loadPlatformDataUncached, [PLATFORM_DATA_TAG], {
  revalidate: 60,
  tags: [PLATFORM_DATA_TAG]
});

async function loadPlatformDataUncached() {
  const admin = createAdminClient();

  if (!admin) {
    return null;
  }

  // Every whole-table read is paged past PostgREST's max_rows cap, and any
  // query error throws rather than degrading to []: unstable_cache never
  // stores a rejected load, whereas an empty result would be served to every
  // portal as an empty dashboard for the whole revalidate window.
  //
  // Bookings and sessions intentionally load across the full history. Staff
  // and admin dashboards share this same snapshot, and the historical import
  // must remain available to all-time reporting rather than disappearing
  // behind a rolling date cutoff.
  const bookingSessionSelectBase =
    "id, booking_request_id, presentation_type_id, region_id, school_id, assigned_ambassador_id, status, starts_at, ends_at, year_levels, expected_student_count, actual_student_count, report_status, payment_status, location_address, share_contact_with_ambassador";
  const bookingSessionSelectWithWithdrawals = `${bookingSessionSelectBase}, withdrawal_reason, withdrawal_requested_at, reschedule_requested_date, reschedule_request_notes, reschedule_requested_at, reschedule_previous_status`;
  const loadBookingSessions = <Select extends string>(select: Select) =>
    fetchAllRows("booking_sessions", (from, to) =>
      admin
        .from("booking_sessions")
        .select(select)
        .order("starts_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    );

  const [
    profiles,
    regions,
    schools,
    contacts,
    schoolContactUsers,
    bookingRequests,
    bookingSessions,
    presentations,
    ambassadorProfiles,
    ambassadorTravelRegions,
    sessionApplications,
    reports,
    reportMedia,
    schoolReviews,
    payments,
    resources,
    settings,
    roles,
    homepageSections,
    emailTemplates,
    auditLogsResult,
    faqs,
    bookingActivityLogsResult,
    trainingModules,
    trainingLessons,
    trainingPacks,
    packResources,
    sessionRescheduleHistory,
    schoolEmailLogs,
    manualSchoolEmailSends
  ] = await Promise.all([
    fetchAllRows("profiles", (from, to) =>
      admin
        .from("profiles")
        .select("id, email, full_name, phone, avatar_url, role, status, created_at")
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows("regions", (from, to) =>
      admin
        .from("regions")
        .select("id, name, slug, is_active, sort_order")
        .order("sort_order", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    // Select * so environments missing the 0013 columns (logo_url,
    // profile_notes) still load schools.
    fetchAllRows("schools", (from, to) =>
      admin.from("schools").select("*").order("id", { ascending: true }).range(from, to)
    ),
    fetchAllRows("school_contacts", (from, to) =>
      admin
        .from("school_contacts")
        .select("id, school_id, full_name, email, phone, position, is_primary")
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows("school_contact_users", (from, to) =>
      admin
        .from("school_contact_users")
        .select("school_contact_id, user_id")
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows("booking_requests", (from, to) =>
      admin
        .from("booking_requests")
        .select(
          "id, reference_code, manual_email_only, import_batch_id, contact_position, school_id, primary_contact_id, region_id, status, source, school_notes, internal_notes, created_at, updated_at, staff_owner_id, submitted_by_user_id, ambassador_outreach_by"
        )
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    // Online-session columns (0050) are optional so the portal keeps working
    // if the code ships before that migration is applied.
    loadBookingSessions(
      `${bookingSessionSelectWithWithdrawals}, delivery_mode, meeting_url, reschedule_confirmation_needed_at, withdrawal_reason_type`
    )
      // 0052 columns are optional too.
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "";

        if (
          message.includes("reschedule_confirmation_needed_at") ||
          message.includes("withdrawal_reason_type")
        ) {
          return loadBookingSessions(`${bookingSessionSelectWithWithdrawals}, delivery_mode, meeting_url`);
        }

        throw error;
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "";

        if (message.includes("delivery_mode") || message.includes("meeting_url")) {
          return loadBookingSessions(bookingSessionSelectWithWithdrawals);
        }

        throw error;
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "";

        if (
          message.includes("withdrawal_reason") ||
          message.includes("withdrawal_requested_at") ||
          message.includes("reschedule_")
        ) {
          return loadBookingSessions(bookingSessionSelectBase);
        }

        throw error;
      }),
    fetchAllRows("presentation_types", (from, to) =>
      admin.from("presentation_types").select("*").order("id", { ascending: true }).range(from, to)
    ),
    // Select * so optional columns added by later migrations (profile_details)
    // don't break the whole portal query before the migration runs.
    fetchAllRows("ambassador_profiles", (from, to) =>
      admin.from("ambassador_profiles").select("*").order("id", { ascending: true }).range(from, to)
    ),
    fetchAllRows("ambassador_travel_regions", (from, to) =>
      admin
        .from("ambassador_travel_regions")
        .select("ambassador_profile_id, region_id")
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows("booking_session_applications", (from, to) =>
      admin
        .from("booking_session_applications")
        .select("id, booking_session_id, ambassador_profile_id, status, message")
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows("ambassador_reports", (from, to) =>
      admin
        .from("ambassador_reports")
        .select("*")
        .order("submitted_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows("media_library", (from, to) =>
      admin
        .from("media_library")
        .select("id, report_id, public_url, media_type, title")
        .not("report_id", "is", null)
        .order("id", { ascending: true })
        .range(from, to)
    ),
    // Select * so environments missing the 0012 details column still load.
    fetchAllRows("presentation_reviews", (from, to) =>
      admin
        .from("presentation_reviews")
        .select("*")
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    // Select * so the explicit sourcing-fee breakdown added in 0026 is
    // available without breaking environments while that migration rolls out.
    fetchAllRows("payments", (from, to) =>
      admin.from("payments").select("*").order("id", { ascending: true }).range(from, to)
    ),
    // Select * so environments missing the 0006 columns (audiences/tags)
    // still load resources instead of failing the whole query.
    fetchAllRows("presentation_resources", (from, to) =>
      admin
        .from("presentation_resources")
        .select("*")
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows("settings", (from, to) =>
      admin
        .from("settings")
        .select("setting_key, setting_value")
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows("roles", (from, to) =>
      admin
        .from("roles")
        .select("id, name, description, is_system_role")
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows("homepage_sections", (from, to) =>
      admin
        .from("homepage_sections")
        .select("id, section_key, title, subtitle, body, image_url, is_active, sort_order")
        .order("sort_order", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows("email_templates", (from, to) =>
      admin
        .from("email_templates")
        .select("id, template_key, subject, body_html, body_text, is_active")
        .order("updated_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    // Audit logs and the activity feed are deliberately capped below max_rows,
    // so they stay single queries.
    admin
      .from("audit_logs")
      .select("id, action, entity_type, actor_id, created_at")
      .order("created_at", { ascending: false })
      .limit(30),
    fetchAllRows("faqs", (from, to) =>
      admin
        .from("faqs")
        .select("id, question, answer")
        .order("sort_order", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    admin
      .from("booking_activity_logs")
      .select("booking_request_id, booking_session_id, action, details, created_at, actor_type")
      .order("created_at", { ascending: false })
      .limit(500),
    // Select * so environments missing the 0004 columns (is_published etc.)
    // still load training modules.
    fetchAllRows("training_modules", (from, to) =>
      admin
        .from("training_modules")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows("training_lessons", (from, to) =>
      admin
        .from("training_lessons")
        .select("id, training_module_id, title, lesson_type, content, youtube_url, sort_order")
        .order("sort_order", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows("training_resource_packs", (from, to) =>
      admin
        .from("training_resource_packs")
        .select("id, title, presentation_type_id, created_at")
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    // Pack links are optional: environments without the multi-pack table fall
    // back to presentation_resources.training_pack_id (see mapResources).
    fetchAllRows("training_pack_resources", (from, to) =>
      admin
        .from("training_pack_resources")
        .select("training_pack_id, resource_id")
        .order("training_pack_id", { ascending: true })
        .order("resource_id", { ascending: true })
        .range(from, to)
    ).catch(() => null),
    loadSessionRescheduleHistory(),
    // Successful emails to schools, for each booking's "N emails sent" count.
    // Emails-tab sends live only in booking_email_sends, so both are counted.
    fetchAllRows("email_logs", (from, to) =>
      admin
        .from("email_logs")
        .select("related_booking_request_id, related_booking_session_id, sent_at")
        .eq("recipient_type", "school")
        .eq("status", "sent")
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows("booking_email_sends", (from, to) =>
      admin
        .from("booking_email_sends")
        .select("booking_request_id, sent_at")
        .eq("status", "sent")
        .order("id", { ascending: true })
        .range(from, to)
    )
  ]);

  if (auditLogsResult.error) {
    throw new Error(
      `Unable to load audit_logs (${auditLogsResult.error.code}): ${auditLogsResult.error.message}`
    );
  }

  if (bookingActivityLogsResult.error) {
    throw new Error(
      `Unable to load booking_activity_logs (${bookingActivityLogsResult.error.code}): ${bookingActivityLogsResult.error.message}`
    );
  }

  return {
    sessionRescheduleHistory,
    schoolEmailLogs,
    manualSchoolEmailSends,
    profiles,
    regions,
    schools,
    contacts,
    schoolContactUsers,
    bookingRequests,
    bookingSessions,
    presentations,
    ambassadorProfiles,
    ambassadorTravelRegions,
    sessionApplications,
    reports,
    reportMedia,
    schoolReviews,
    payments,
    resources,
    settings,
    roles,
    homepageSections,
    emailTemplates,
    auditLogs: auditLogsResult.data ?? [],
    faqs,
    bookingActivityLogs: bookingActivityLogsResult.data ?? [],
    trainingModules,
    trainingLessons,
    trainingPacks,
    packResources
  };
}

function buildLookups(data: NonNullable<RawPlatformData>) {
  const profilesById = new Map(data.profiles.map((profile) => [profile.id as string, profile]));
  const regionsById = new Map(data.regions.map((region) => [region.id as string, region]));
  const schoolsById = new Map(data.schools.map((school) => [school.id as string, school]));
  const contactsById = new Map(data.contacts.map((contact) => [contact.id as string, contact]));
  const presentationsById = new Map(
    data.presentations.map((presentation) => [presentation.id as string, presentation])
  );
  const ambassadorProfilesById = new Map(
    data.ambassadorProfiles.map((ambassador) => [ambassador.id as string, ambassador])
  );

  return {
    profilesById,
    regionsById,
    schoolsById,
    contactsById,
    presentationsById,
    ambassadorProfilesById
  };
}

async function mapResources(data: NonNullable<RawPlatformData>) {
  const { presentationsById, profilesById } = buildLookups(data);

  return Promise.all(
    data.resources.map(async (resource) => {
      const presentation = presentationsById.get(resource.presentation_type_id as string);
      const downloadUrl =
        (resource.public_url as string | null) ??
        (resource.storage_path ? `/portal/download/${resource.id}` : null);
      const legacyAudience = resource.audience as ResourceAudience | undefined;
      const audiences =
        Array.isArray(resource.audiences) && resource.audiences.length > 0
          ? (resource.audiences as ResourceAudience[])
          : [legacyAudience ?? ("staff" as const)];
      const sharingScope =
        typeof resource.sharing_scope === "string"
          ? resource.sharing_scope === "public"
            ? "public"
            : "internal"
          : audiences.some((audience) => audience === "school" || audience === "public")
            ? "public"
            : "internal";

      return {
        id: resource.id as string,
        title: resource.title as string,
        description: (resource.description as string | null) ?? "",
        type: resource.resource_type as string,
        // Environments without migration 0015 have no category column yet.
        category: (resource.category as ResourceCategory | null | undefined) ?? "resource",
        audience: audiences[0] ?? "staff",
        audiences,
        // Legacy databases without migration 0031 still use the school/public
        // audience itself as the sharing signal.
        sharingScope,
        tags: Array.isArray(resource.tags) ? (resource.tags as string[]) : [],
        trainingPackId: (resource.training_pack_id as string | null) ?? undefined,
        trainingPackIds: data.packResources?.filter((link) => link.resource_id === resource.id).map((link) => link.training_pack_id as string)
          ?? (resource.training_pack_id ? [resource.training_pack_id as string] : []),
        presentationTypeId: (resource.presentation_type_id as string | null) ?? undefined,
        presentationSlug: (presentation?.slug as string | undefined) ?? undefined,
        presentationTitle: (presentation?.title as string | undefined) ?? undefined,
        presentationAccentColor: (presentation?.accent_color as string | undefined) ?? undefined,
        storagePath: (resource.storage_path as string | null) ?? undefined,
        externalUrl: (resource.public_url as string | null) ?? undefined,
        youtubeUrl: (resource.youtube_url as string | null) ?? undefined,
        downloadUrl: downloadUrl ?? undefined,
        embedUrl: toYouTubeEmbedUrl(resource.youtube_url as string | null) ?? undefined,
        versionLabel: (resource.version_label as string | null) ?? undefined,
        isCurrent: Boolean(resource.is_current),
        isActive: Boolean(resource.is_active),
        // Both columns arrive with migration 0060; older databases omit them.
        isFeatured: resource.is_featured === true,
        thumbnailPath: (resource.thumbnail_path as string | null) ?? undefined,
        thumbnailUrl: publicAssetUrl(resource.thumbnail_path as string | null) ?? undefined,
        updatedAt:
          (resource.updated_at as string | null) ??
          (resource.created_at as string | null) ??
          undefined,
        createdByName:
          (profilesById.get(resource.created_by as string)?.full_name as string | undefined) ??
          undefined
      } satisfies ResourceRecord;
    })
  );
}

function countSchoolEmailsByBooking(data: NonNullable<RawPlatformData>) {
  const bookingIdBySessionId = new Map(
    data.bookingSessions.map((session) => [session.id as string, session.booking_request_id as string])
  );
  const totals = new Map<string, { count: number; lastSentAt?: string }>();
  const add = (bookingId: string | undefined, sentAt: string | null) => {
    if (!bookingId) {
      return;
    }

    const current = totals.get(bookingId) ?? { count: 0 };
    current.count += 1;

    if (sentAt && (!current.lastSentAt || sentAt > current.lastSentAt)) {
      current.lastSentAt = sentAt;
    }

    totals.set(bookingId, current);
  };

  for (const log of data.schoolEmailLogs) {
    add(
      (log.related_booking_request_id as string | null) ??
        bookingIdBySessionId.get(log.related_booking_session_id as string),
      log.sent_at as string | null
    );
  }

  for (const send of data.manualSchoolEmailSends) {
    add(send.booking_request_id as string, send.sent_at as string | null);
  }

  return totals;
}

function mapBookingRequests(data: NonNullable<RawPlatformData>) {
  const {
    profilesById,
    regionsById,
    schoolsById,
    contactsById,
    presentationsById,
    ambassadorProfilesById
  } = buildLookups(data);

  const sessionsByBookingId = new Map<string, BookingSessionView[]>();
  const applicantsBySessionId = new Map<string, SessionApplicant[]>();
  const reportedAttendanceBySessionId = new Map(
    data.reports
      .filter((report) => Boolean(report.booking_session_id))
      .map((report) => [
        report.booking_session_id as string,
        Number(report.attendee_count ?? 0)
      ])
  );

  for (const application of data.sessionApplications) {
    const ambassadorProfile = data.ambassadorProfiles.find(
      (profile) => profile.id === application.ambassador_profile_id
    );
    const user = ambassadorProfile
      ? data.profiles.find((profile) => profile.id === ambassadorProfile.user_id)
      : null;

    if (!ambassadorProfile || application.status !== "applied") {
      continue;
    }

    const sessionId = application.booking_session_id as string;
    applicantsBySessionId.set(sessionId, [
      ...(applicantsBySessionId.get(sessionId) ?? []),
      {
        id: ambassadorProfile.id as string,
        name:
          (user?.full_name as string | undefined) ??
          (ambassadorProfile.display_name as string | null) ??
          "Ambassador",
        message: (application.message as string | null)?.trim() || undefined
      }
    ]);
  }

  const importedBookingIds = new Set(data.bookingRequests.filter(row => row.import_batch_id).map(row => row.id));
  const requestStatusById = new Map(
    data.bookingRequests.map((request) => [request.id as string, request.status as string])
  );
  const requestById = new Map(data.bookingRequests.map((request) => [request.id as string, request]));
  const ambassadorNameByProfileId = (profileId?: string | null) => {
    const profile = profileId ? ambassadorProfilesById.get(profileId) : undefined;
    const user = profile ? profilesById.get(profile.user_id as string) : undefined;
    return profile
      ? ((user?.full_name as string | undefined) ?? (profile.display_name as string | null) ?? "Ambassador")
      : undefined;
  };
  const primaryContactBySchoolId = new Map<string, (typeof data.contacts)[number]>();

  for (const contact of data.contacts) {
    const schoolId = contact.school_id as string;
    const existing = primaryContactBySchoolId.get(schoolId);

    if (!existing || (contact.is_primary && !existing.is_primary)) {
      primaryContactBySchoolId.set(schoolId, contact);
    }
  }

  const nowMs = Date.now();

  for (const session of data.bookingSessions) {
    const bookingId = session.booking_request_id as string;
    const school = schoolsById.get(session.school_id as string);
    const sessionRegion = regionsById.get(session.region_id as string);
    // A session with no real region of its own follows its school.
    const region =
      !sessionRegion || isOtherRegionSlug(sessionRegion.slug as string)
        ? (regionsById.get(school?.region_id as string) ?? sessionRegion)
        : sessionRegion;
    const presentation = presentationsById.get(session.presentation_type_id as string);
    const ambassadorProfile = ambassadorProfilesById.get(session.assigned_ambassador_id as string);
    const ambassadorUser = ambassadorProfile
      ? profilesById.get(ambassadorProfile.user_id as string)
      : null;
    const schoolAddress = school
      ? [school.address, school.suburb, school.city, school.postcode]
          .map((part) => (part as string | null)?.trim())
          .filter(Boolean)
          .join(", ")
      : "";
    const sharedContact = session.share_contact_with_ambassador
      ? primaryContactBySchoolId.get(session.school_id as string)
      : undefined;
    // A confirmed/assigned session whose time has passed reads as delivered
    // everywhere immediately — the hourly completion sweep persists the same
    // transition in the database, this just doesn't wait for it.
    const rawStatus = session.status as BookingSessionView["status"];
    const sessionEnded = new Date(session.ends_at as string).getTime() < nowMs;
    const effectiveStatus =
      !importedBookingIds.has(bookingId) && sessionEnded && (rawStatus === "confirmed" || rawStatus === "ambassador_assigned")
        ? ("completed_pending_report" as BookingSessionView["status"])
        : rawStatus;
    const withdrawalFields = session as Record<string, unknown>;

    const mappedSession: BookingSessionView = {
      id: session.id as string,
      rescheduleHistory: data.sessionRescheduleHistory[session.id as string],
      presentationTypeId: (session.presentation_type_id as string | null) ?? undefined,
      presentationSlug: (presentation?.slug as string | undefined) ?? "presentation",
      presentationTitle: (presentation?.title as string | undefined) ?? "Presentation",
      presentationAccentColor: (presentation?.accent_color as string | undefined) ?? undefined,
      // Online sessions have no region; every region label shows "Online".
      regionSlug:
        withdrawalFields.delivery_mode === "online"
          ? "online"
          : (region?.slug as string | undefined) ?? "unassigned",
      regionName:
        withdrawalFields.delivery_mode === "online"
          ? "Online"
          : (region?.name as string | undefined) ?? undefined,
      schoolId: (session.school_id as string | null) ?? undefined,
      schoolName: (school?.name as string | undefined) ?? "School",
      schoolRollSize: school?.roll_size === null || school?.roll_size === undefined
        ? undefined
        : Number(school.roll_size),
      schoolAddress: schoolAddress || undefined,
      locationAddress: (session.location_address as string | null) ?? undefined,
      deliveryMode: withdrawalFields.delivery_mode === "online" ? "online" : "in_person",
      meetingUrl: (withdrawalFields.meeting_url as string | null | undefined) ?? undefined,
      contactName: (sharedContact?.full_name as string | undefined) ?? undefined,
      contactEmail: (sharedContact?.email as string | undefined) ?? undefined,
      contactPosition: (sharedContact?.position as string | undefined) ?? undefined,
      contactPhone: (sharedContact?.phone as string | undefined) ?? undefined,
      startsAt: session.starts_at as string,
      endsAt: session.ends_at as string,
      yearLevels: (session.year_levels as string | null) ?? "Years 7 to 13",
      expectedStudentCount: Number(session.expected_student_count ?? 0),
      actualStudentCount:
        reportedAttendanceBySessionId.get(session.id as string) ??
        (session.actual_student_count === null || session.actual_student_count === undefined
          ? undefined
          : Number(session.actual_student_count)),
      status: effectiveStatus,
      assignedAmbassadorId: (session.assigned_ambassador_id as string | null) ?? undefined,
      assignedAmbassadorName:
        (ambassadorUser?.full_name as string | undefined) ??
        (ambassadorProfile?.display_name as string | null) ??
        undefined,
      assignedAmbassadorEmail:
        (ambassadorUser?.email as string | undefined) ??
        (ambassadorProfile?.contact_email as string | null) ??
        undefined,
      assignedAmbassadorPhone:
        (ambassadorUser?.phone as string | undefined) ??
        (ambassadorProfile?.contact_phone as string | null) ??
        undefined,
      reportStatus: session.report_status as BookingSessionView["reportStatus"],
      paymentStatus: session.payment_status as BookingSessionView["paymentStatus"],
      applicants: applicantsBySessionId.get(session.id as string) ?? [],
      bookingRequestId: bookingId,
      bookingStatus:
        (requestStatusById.get(bookingId) as BookingSessionView["bookingStatus"]) ?? undefined,
      bookingSource: requestById.get(bookingId)?.source as BookingSessionView["bookingSource"],
      sourcedByAmbassadorId:
        (requestById.get(bookingId)?.ambassador_outreach_by as string | null) ?? undefined,
      sourcedByAmbassadorName: ambassadorNameByProfileId(
        requestById.get(bookingId)?.ambassador_outreach_by as string | null
      ),
      withdrawalReason: (withdrawalFields.withdrawal_reason as string | null) ?? undefined,
      withdrawalRequestedAt: (withdrawalFields.withdrawal_requested_at as string | null) ?? undefined,
      rescheduleRequestedDate:
        (withdrawalFields.reschedule_requested_date as string | null) ?? undefined,
      rescheduleRequestNotes:
        (withdrawalFields.reschedule_request_notes as string | null) ?? undefined,
      rescheduleRequestedAt:
        (withdrawalFields.reschedule_requested_at as string | null) ?? undefined,
      reschedulePreviousStatus:
        (withdrawalFields.reschedule_previous_status as BookingSessionView["reschedulePreviousStatus"]) ??
        undefined,
      rescheduleConfirmationNeededAt:
        (withdrawalFields.reschedule_confirmation_needed_at as string | null | undefined) ?? undefined,
      withdrawalReasonType:
        (withdrawalFields.withdrawal_reason_type as BookingSessionView["withdrawalReasonType"] | null) ??
        undefined
    };

    sessionsByBookingId.set(bookingId, [...(sessionsByBookingId.get(bookingId) ?? []), mappedSession]);
  }

  const schoolEmailsByBookingId = countSchoolEmailsByBooking(data);

  return data.bookingRequests.map((request) => {
    const school = schoolsById.get(request.school_id as string);
    const contact = contactsById.get(request.primary_contact_id as string);
    const schoolEmails = schoolEmailsByBookingId.get(request.id as string);
    const region = regionsById.get(request.region_id as string) ?? regionsById.get(school?.region_id as string);
    const sourcingAmbassador = ambassadorProfilesById.get(
      request.ambassador_outreach_by as string
    );
    const sourcingUser = sourcingAmbassador?.user_id
      ? profilesById.get(sourcingAmbassador.user_id as string)
      : null;

    return {
      id: request.id as string,
      referenceCode: (request.reference_code as string | null) ?? undefined,
      // Imported history shares the manual-only flag but still sends status
      // emails, so only non-imported manual-only bookings are fully silent.
      recordOnly: Boolean(request.manual_email_only) && !request.import_batch_id,
      schoolEmailsSentCount: schoolEmails?.count ?? 0,
      lastSchoolEmailSentAt: schoolEmails?.lastSentAt,
      schoolName: (school?.name as string | undefined) ?? "School",
      primaryContactName: (contact?.full_name as string | undefined) ?? "Primary contact",
      primaryContactPosition: (request.contact_position || contact?.position || undefined) as string | undefined,
      primaryContactEmail: (contact?.email as string | undefined) ?? "",
      regionSlug: (region?.slug as string | undefined) ?? "unassigned",
      status: request.status as BookingRequestView["status"],
      source: request.source as BookingRequestView["source"],
      sourcedByAmbassadorId:
        (request.ambassador_outreach_by as string | null) ?? undefined,
      sourcedByAmbassadorName: sourcingAmbassador
        ? ((sourcingUser?.full_name as string | undefined) ??
          (sourcingAmbassador.display_name as string | null) ??
          "Ambassador")
        : undefined,
      schoolNotes: (request.school_notes as string | null) ?? undefined,
      internalNotes: (request.internal_notes as string | null) ?? undefined,
      createdAt: request.created_at as string,
      sessions: sessionsByBookingId.get(request.id as string) ?? []
    } satisfies BookingRequestView;
  });
}

// Internal notes are staff-only commentary. Staff and admin payloads keep
// them, but school and ambassador portal payloads must never serialize them.
function stripInternalNotes(booking: BookingRequestView): BookingRequestView {
  const rest = { ...booking };
  delete rest.internalNotes;
  return rest;
}

function mapSchools(data: NonNullable<RawPlatformData>) {
  const { regionsById } = buildLookups(data);
  const primaryContactBySchoolId = new Map<string, (typeof data.contacts)[number]>();

  for (const contact of data.contacts) {
    const schoolId = contact.school_id as string;
    const existing = primaryContactBySchoolId.get(schoolId);

    if (!existing || (contact.is_primary && !existing.is_primary)) {
      primaryContactBySchoolId.set(schoolId, contact);
    }
  }

  return data.schools.map((school) => {
    const contact = primaryContactBySchoolId.get(school.id as string);

    return {
      id: school.id as string,
      name: school.name as string,
      regionSlug: (regionsById.get(school.region_id as string)?.slug as string | undefined) ?? "unassigned",
      city: (school.city as string | null) ?? "Pending",
      rollSize: Number(school.roll_size ?? 0),
      status: ((school.status as string) === "active" ? "active" : "pending_review") as School["status"],
      contactName: (contact?.full_name as string | null) ?? null,
      contactEmail: (contact?.email as string | null) ?? null,
      contactPhone: (contact?.phone as string | null) ?? null,
      logoUrl: ((school as Record<string, unknown>).logo_url as string | null) ?? null,
      profileNotes: ((school as Record<string, unknown>).profile_notes as string | null) ?? null
    };
  });
}

// Payments still owed to an ambassador: report received or approved for finance.
const outstandingPaymentStatuses = ["pending", "approved"];

function mapAmbassadors(data: NonNullable<RawPlatformData>) {
  const { profilesById, regionsById } = buildLookups(data);
  const travelRegionsByAmbassador = new Map<string, string[]>();

  for (const travelRegion of data.ambassadorTravelRegions) {
    const mapped = regionsById.get(travelRegion.region_id as string);

    if (!mapped) {
      continue;
    }

    travelRegionsByAmbassador.set(
      travelRegion.ambassador_profile_id as string,
      [...(travelRegionsByAmbassador.get(travelRegion.ambassador_profile_id as string) ?? []), mapped.slug as string]
    );
  }

  return data.ambassadorProfiles
    .filter((profile) => !profile.deleted_at)
    .map((profile) => {
    const user = profilesById.get(profile.user_id as string);
    const payments = data.payments.filter(
      (payment) => payment.ambassador_profile_id === profile.id
    );

    const region = regionsById.get(profile.region_id as string);

    return {
      id: profile.id as string,
      userId: (profile.user_id as string | null) ?? undefined,
      name:
        (user?.full_name as string | undefined) ??
        (profile.display_name as string | null) ??
        "Ambassador",
      email:
        (user?.email as string | undefined) ??
        (profile.contact_email as string | null) ??
        "",
      phone:
        (user?.phone as string | undefined) ??
        (profile.contact_phone as string | null) ??
        undefined,
      imageUrl:
        (user?.avatar_url as string | null) ??
        (profile.avatar_url as string | null) ??
        null,
      regionSlug: (region?.slug as string | undefined) ?? "unassigned",
      regionName: (region?.name as string | undefined) ?? undefined,
      status: profile.status as AmbassadorProfile["status"],
      openToTravel: Boolean(profile.open_to_travel),
      travelRegions: travelRegionsByAmbassador.get(profile.id as string) ?? [],
      bio: (profile.bio as string | null) ?? undefined,
      experience: (profile.experience as string | null) ?? undefined,
      referredBy: (profile.referred_by as string | null) ?? undefined,
      // A payment still awaiting a staff custom review (0056) only carries the
      // recognised parts; it isn't counted as earned or outstanding yet.
      estimatedEarningsCents: payments
        .filter((payment) => !rawPaymentAwaitingReview(payment))
        .reduce((total, payment) => total + Number(payment.amount_cents ?? 0), 0),
      pendingPaymentsCents: payments
        .filter((payment) => outstandingPaymentStatuses.includes(payment.status as string))
        .filter((payment) => !rawPaymentAwaitingReview(payment))
        .reduce((total, payment) => total + Number(payment.amount_cents ?? 0), 0),
      paidPaymentsCents: payments
        .filter((payment) => payment.status === "paid")
        .reduce((total, payment) => total + Number(payment.amount_cents ?? 0), 0),
      bankAccountName: (profile.bank_account_name as string | null) ?? undefined,
      bankAccountNumber: (profile.bank_account_number as string | null) ?? undefined,
      gstNumber: (profile.gst_number as string | null) ?? undefined,
      details: (profile.profile_details as AmbassadorProfile["details"] | null) ?? undefined
      } satisfies AmbassadorProfile;
    });
}

function missingAmbassadorPaymentDetails(ambassadorProfile?: Record<string, unknown> | null) {
  const bankAccountName = String(ambassadorProfile?.bank_account_name ?? "").trim();
  const bankAccountNumber = String(ambassadorProfile?.bank_account_number ?? "").trim();

  return [
    ...(bankAccountName.length >= 2 ? [] : ["account name"]),
    ...(/^\d{2}[- ]?\d{4}[- ]?\d{7}[- ]?\d{2,3}$/.test(bankAccountNumber)
      ? []
      : ["valid bank account number"])
  ];
}

// Sessions at one school on the same NZ day are not each paid the full rate.
// Sessions of the same booking share one report whose payment covers them
// (0054/0056: covered_session_count, or before 0056 two when it carried the
// second-session amount), so only what that payment does not cover needs a
// staff decision: the same ambassador's sessions there that day in other
// bookings, plus any session of this booking the report didn't cover.
// Approvals use the count to prompt for a manual top-up or no-payment.
function countSameDaySessions(data: NonNullable<RawPlatformData>) {
  const sessionsById = new Map(data.bookingSessions.map((session) => [session.id as string, session]));
  const schoolDayKey = (session: (typeof data.bookingSessions)[number]) =>
    session.assigned_ambassador_id && session.school_id && session.starts_at
      ? `${session.assigned_ambassador_id}|${session.school_id}|${nzDayKey(session.starts_at as string)}`
      : null;
  const bookingDayKey = (session: (typeof data.bookingSessions)[number]) =>
    `${schoolDayKey(session)}|${session.booking_request_id as string}`;
  const schoolDayTotals = new Map<string, number>();
  const bookingDayTotals = new Map<string, number>();

  for (const session of data.bookingSessions) {
    const key = schoolDayKey(session);

    if (key && !["cancelled", "declined"].includes(String(session.status))) {
      schoolDayTotals.set(key, (schoolDayTotals.get(key) ?? 0) + 1);
      bookingDayTotals.set(bookingDayKey(session), (bookingDayTotals.get(bookingDayKey(session)) ?? 0) + 1);
    }
  }

  return (sessionId?: string, payment?: (typeof data.payments)[number]) => {
    const session = sessionId ? sessionsById.get(sessionId) : undefined;
    const key = session ? schoolDayKey(session) : null;

    if (!session || !key) {
      return 0;
    }

    const sameBooking = bookingDayTotals.get(bookingDayKey(session)) ?? 1;
    const otherBookings = (schoolDayTotals.get(key) ?? sameBooking) - sameBooking;
    // Legacy per-session payments did not include the fixed second-session
    // amount. Keep their sibling review warning until staff reconciles them.
    const recordedCoverage = Number(payment?.covered_session_count ?? 0);
    const coveredSessions =
      recordedCoverage > 0 ? recordedCoverage : Number(payment?.additional_session_cents ?? 0) > 0 ? 2 : 1;
    return Math.max(0, otherBookings) + Math.max(0, sameBooking - coveredSessions);
  };
}

function mapReports(data: NonNullable<RawPlatformData>) {
  const { schoolsById, presentationsById, ambassadorProfilesById, profilesById } = buildLookups(data);
  const sessionsById = new Map(data.bookingSessions.map((session) => [session.id as string, session]));
  const requestsById = new Map(
    data.bookingRequests.map((request) => [request.id as string, request])
  );
  const mediaByReportId = new Map<
    string,
    Array<{ id?: string; url: string; type: string; title?: string }>
  >();

  for (const media of data.reportMedia) {
    const reportId = media.report_id as string;
    const url = media.public_url as string | null;

    if (!url) {
      continue;
    }

    mediaByReportId.set(reportId, [
      ...(mediaByReportId.get(reportId) ?? []),
      {
        id: media.id as string,
        url,
        type: (media.media_type as string | null) ?? "image",
        title: (media.title as string | null) ?? undefined
      }
    ]);
  }

  const optionalNumber = (value: unknown) =>
    value === null || value === undefined ? undefined : Number(value);
  const optionalBoolean = (value: unknown) =>
    value === null || value === undefined ? undefined : Boolean(value);

  const sameDaySessionCount = countSameDaySessions(data);
  // A report covers its ambassador's sessions at one school on one NZ day
  // (submit_ambassador_report_group), so a double session shows as both. A
  // session with its own report is never shown as covered by another.
  const reportedSessionIds = new Set(data.reports.map((report) => report.booking_session_id as string));
  const coveredSessionsByDay = new Map<string, Array<{ id: string; startsAt: string; endsAt?: string }>>();
  const coveredDayKey = (session: (typeof data.bookingSessions)[number]) =>
    `${session.school_id}|${session.assigned_ambassador_id}|${nzDayKey(session.starts_at as string)}`;

  for (const session of data.bookingSessions) {
    if (!session.booking_request_id || !session.starts_at || ["cancelled", "declined"].includes(String(session.status))) {
      continue;
    }

    const key = coveredDayKey(session);
    coveredSessionsByDay.set(key, [
      ...(coveredSessionsByDay.get(key) ?? []),
      {
        id: session.id as string,
        startsAt: session.starts_at as string,
        endsAt: (session.ends_at as string | null) ?? undefined
      }
    ]);
  }

  return data.reports.map((report) => {
    const session = sessionsById.get(report.booking_session_id as string);
    const coveredSessions =
      session?.booking_request_id && session.starts_at
        ? (coveredSessionsByDay.get(coveredDayKey(session)) ?? [])
            .filter((covered) => covered.id === session.id || !reportedSessionIds.has(covered.id))
            .sort((left, right) => left.startsAt.localeCompare(right.startsAt))
        : [];
    const school = session ? schoolsById.get(session.school_id as string) : null;
    const presentation = session ? presentationsById.get(session.presentation_type_id as string) : null;
    const ambassadorProfile = ambassadorProfilesById.get(report.ambassador_profile_id as string);
    const ambassadorUser = ambassadorProfile
      ? profilesById.get(ambassadorProfile.user_id as string)
      : null;

    const payment = data.payments.find(
      (item) =>
        item.booking_session_id === report.booking_session_id &&
        item.ambassador_profile_id === report.ambassador_profile_id
    );
    const missingPaymentDetails = payment ? missingAmbassadorPaymentDetails(ambassadorProfile) : [];

    return {
      id: report.id as string,
      ambassadorProfileId: (report.ambassador_profile_id as string | null) ?? undefined,
      bookingSessionId: (report.booking_session_id as string | null) ?? undefined,
      schoolId: (session?.school_id as string | null) ?? undefined,
      schoolName: (school?.name as string | undefined) ?? "School",
      presentationTypeId: (session?.presentation_type_id as string | null) ?? undefined,
      presentationTitle: (presentation?.title as string | undefined) ?? "Presentation",
      presentationAccentColor: (presentation?.accent_color as string | undefined) ?? undefined,
      submittedAt: report.submitted_at as string,
      attendeeCount: Number(report.attendee_count ?? 0),
      status: report.reviewed_for_payment_at ? "reviewed" : "submitted",
      ambassadorName:
        (ambassadorUser?.full_name as string | undefined) ??
        (ambassadorProfile?.display_name as string | null) ??
        undefined,
      presenterName: (report.presenter_name as string | null) ?? undefined,
      schoolRollSize: optionalNumber(report.school_roll_size),
      primaryContactName: (report.primary_contact_name as string | null) ?? undefined,
      primaryContactEmail: (report.primary_contact_email as string | null) ?? undefined,
      deliveredAt: (report.delivered_at as string | null) ?? undefined,
      firstPresentationToSchool: optionalBoolean(report.first_presentation_to_school),
      studentsCompetedInEsports: optionalBoolean(report.students_competed_in_esports),
      parentsPresent: optionalBoolean(report.parents_present),
      ageGroups: (report.age_groups as string | null) ?? undefined,
      mediaConsentConfirmed: optionalBoolean(report.media_consent_confirmed),
      attendeeQuotes: (report.attendee_quotes as string | null) ?? undefined,
      attendanceRating: optionalNumber(report.attendance_rating),
      teacherResponseRating: optionalNumber(report.teacher_response_rating),
      studentEngagementRating: optionalNumber(report.student_response_rating),
      presentationEnergyRating: optionalNumber(report.presentation_energy_rating),
      notableQuestions: (report.student_questions_themes as string | null) ?? undefined,
      presentationFeedback: (report.presentation_feedback as string | null) ?? undefined,
      additionalNotes: (report.additional_notes as string | null) ?? undefined,
      yearLevels:
        (report.year_levels as string | null) ??
        (session?.year_levels as string | null) ??
        undefined,
      sessionStartsAt: (session?.starts_at as string | undefined) ?? undefined,
      coveredSessions: coveredSessions.length > 0 ? coveredSessions : undefined,
      media: mediaByReportId.get(report.id as string) ?? [],
      bookingRequestId: (session?.booking_request_id as string | null) ?? undefined,
      bookingRequestedAt:
        (requestsById.get(session?.booking_request_id as string)?.created_at as
          | string
          | undefined) ?? undefined,
      reviewedAt: (report.reviewed_for_payment_at as string | null) ?? undefined,
      paymentRequired: Boolean(payment),
      paymentAmountCents: payment ? Number(payment.amount_cents ?? 0) : undefined,
      paymentBaseAmountCents: payment ? Number(payment.base_amount_cents ?? 0) : undefined,
      paymentSourcingBonusCents: payment ? Number(payment.sourcing_bonus_cents ?? 0) : undefined,
      paymentAdditionalSessionCents: payment ? Number(payment.additional_session_cents ?? 0) : undefined,
      paymentTier: (payment?.payment_tier as ReportSummary["paymentTier"] | null | undefined) ?? undefined,
      paymentReviewRequired: payment ? Boolean(payment.review_required) : undefined,
      paymentReviewReason: (payment?.review_reason as string | null | undefined) ?? undefined,
      paymentReviewGapMinutes: optionalNumber(payment?.review_gap_minutes),
      paymentCustomReviewedAt: (payment?.custom_reviewed_at as string | null | undefined) ?? undefined,
      paymentStatus: (payment?.status as ReportSummary["paymentStatus"] | undefined) ?? undefined,
      financeEmailStatus:
        (payment?.finance_email_status as ReportSummary["financeEmailStatus"] | null | undefined) ?? undefined,
      sentToFinanceAt: (payment?.sent_to_finance_at as string | null | undefined) ?? undefined,
      paidAt: (payment?.paid_at as string | null | undefined) ?? undefined,
      paymentNote: (payment?.payment_note as string | null | undefined) ?? undefined,
      sameDayPaymentCount: sameDaySessionCount(report.booking_session_id as string | undefined, payment),
      paymentDetailsComplete: !payment || missingPaymentDetails.length === 0,
      missingPaymentDetails
    } satisfies ReportSummary;
  });
}

function mapSchoolReviews(data: NonNullable<RawPlatformData>) {
  const { schoolsById, presentationsById } = buildLookups(data);

  return data.schoolReviews.map((review) => {
    const school = schoolsById.get(review.school_id as string);
    const presentation = presentationsById.get(review.presentation_type_id as string);

    return {
      id: review.id as string,
      schoolId: (review.school_id as string | null) ?? undefined,
      schoolName: (school?.name as string | undefined) ?? "School",
      presentationTypeId: (review.presentation_type_id as string | null) ?? undefined,
      presentationTitle: (presentation?.title as string | undefined) ?? "Presentation",
      quote: review.quote as string,
      attribution: (review.attribution as string | null) ?? undefined,
      rating:
        review.rating === null || review.rating === undefined ? undefined : Number(review.rating),
      createdAt: review.created_at as string,
      isApproved: Boolean(review.is_approved),
      isPublic: Boolean(review.is_public),
      bookingSessionId: (review.booking_session_id as string | null) ?? undefined,
      details:
        review.details && typeof review.details === "object"
          ? (review.details as SchoolFeedbackSummary["details"])
          : undefined
    } satisfies SchoolFeedbackSummary;
  });
}

// Adds each applicant's delivered sessions and average school rating, using
// the same delivered rule as the ambassador roster.
function withApplicantTrackRecords(
  bookings: BookingRequestView[],
  schoolReviews: SchoolFeedbackSummary[]
) {
  const sessions = bookings.flatMap((booking) => booking.sessions);
  const ratingsBySessionId = new Map<string, number[]>();

  for (const review of schoolReviews) {
    if (review.bookingSessionId && typeof review.rating === "number") {
      ratingsBySessionId.set(review.bookingSessionId, [
        ...(ratingsBySessionId.get(review.bookingSessionId) ?? []),
        review.rating
      ]);
    }
  }

  const trackRecords = new Map<string, { deliveredSessions: number; ratings: number[] }>();

  for (const session of sessions) {
    if (!session.assignedAmbassadorId || !isCountedPresentation(session)) {
      continue;
    }

    const record = trackRecords.get(session.assignedAmbassadorId) ?? {
      deliveredSessions: 0,
      ratings: []
    };
    record.deliveredSessions += 1;
    record.ratings.push(...(ratingsBySessionId.get(session.id) ?? []));
    trackRecords.set(session.assignedAmbassadorId, record);
  }

  return bookings.map((booking) => ({
    ...booking,
    sessions: booking.sessions.map((session) =>
      session.applicants?.length
        ? {
            ...session,
            applicants: session.applicants.map((applicant) => {
              const record = trackRecords.get(applicant.id);
              const ratings = record?.ratings ?? [];

              return {
                ...applicant,
                deliveredSessions: record?.deliveredSessions ?? 0,
                averageRating:
                  ratings.length > 0
                    ? ratings.reduce((total, rating) => total + rating, 0) / ratings.length
                    : undefined,
                reviewCount: ratings.length
              };
            })
          }
        : session
    )
  }));
}

function mapPayments(data: NonNullable<RawPlatformData>) {
  const { profilesById, ambassadorProfilesById } = buildLookups(data);
  const sameDaySessionCount = countSameDaySessions(data);

  return data.payments.map((payment) => {
    const ambassadorProfile = ambassadorProfilesById.get(payment.ambassador_profile_id as string);
    const ambassadorUser = ambassadorProfile
      ? profilesById.get(ambassadorProfile.user_id as string)
      : null;

    return {
      id: payment.id as string,
      ambassadorProfileId: (payment.ambassador_profile_id as string | null) ?? undefined,
      ambassadorName:
        (ambassadorUser?.full_name as string | undefined) ??
        (ambassadorProfile?.display_name as string | null) ??
        "Unassigned",
      bookingSessionId: payment.booking_session_id as string,
      amountCents: Number(payment.amount_cents ?? 0),
      baseAmountCents: Number(
        payment.base_amount_cents ??
          (Number(payment.amount_cents ?? 0) - Number(payment.sourcing_bonus_cents ?? 0))
      ),
      sourcingBonusCents: Number(payment.sourcing_bonus_cents ?? 0),
      additionalSessionCents: Number(payment.additional_session_cents ?? 0),
      extraAmountCents: Number(payment.extra_amount_cents ?? 0),
      paymentNote: (payment.payment_note as string | null) ?? undefined,
      paymentTier: (payment.payment_tier as PaymentRecord["paymentTier"] | null) ?? undefined,
      coveredSessionCount:
        payment.covered_session_count === null || payment.covered_session_count === undefined
          ? undefined
          : Number(payment.covered_session_count),
      reviewRequired: Boolean(payment.review_required),
      reviewReason: (payment.review_reason as string | null) ?? undefined,
      reviewGapMinutes:
        payment.review_gap_minutes === null || payment.review_gap_minutes === undefined
          ? undefined
          : Number(payment.review_gap_minutes),
      customReviewedAt: (payment.custom_reviewed_at as string | null) ?? undefined,
      sameDayPaymentCount: sameDaySessionCount(payment.booking_session_id as string, payment),
      missingPaymentDetails: ["pending", "eligible"].includes(String(payment.status))
        ? missingAmbassadorPaymentDetails(ambassadorProfile)
        : [],
      status: payment.status as PaymentRecord["status"],
      eligibilityReason: (payment.eligibility_reason as string | null) ?? "Pending review",
      createdAt: (payment.created_at as string | null) ?? new Date(0).toISOString(),
      paidAt: (payment.paid_at as string | null) ?? undefined,
      invoiceNumber: (payment.invoice_number as string | null) ?? undefined,
      invoiceGeneratedAt: (payment.invoice_generated_at as string | null) ?? undefined,
      sentToFinanceAt: (payment.sent_to_finance_at as string | null) ?? undefined,
      sentToEmail: (payment.sent_to_email as string | null) ?? undefined,
      financeEmailStatus:
        (payment.finance_email_status as PaymentRecord["financeEmailStatus"] | null) ?? undefined,
      financeEmailAttempts: Number(payment.finance_email_attempts ?? 0),
      financeEmailLastAttemptAt:
        (payment.finance_email_last_attempt_at as string | null) ?? undefined,
      financeEmailError: (payment.finance_email_error as string | null) ?? undefined,
      financeConfirmationExpiresAt:
        (payment.finance_confirmation_expires_at as string | null) ?? undefined,
      financeConfirmedAt: (payment.finance_confirmed_at as string | null) ?? undefined,
      bankAccountName: (payment.bank_account_name as string | null) ?? undefined,
      bankAccountNumber: (payment.bank_account_number as string | null) ?? undefined,
      gstNumber: (payment.gst_number as string | null) ?? undefined
    } satisfies PaymentRecord;
  });
}

// Deliberately outside the shared platform-data cache: notifications are
// per-user, so they get their own small indexed query per request instead of
// loading the whole table for everyone.
export async function loadUserNotifications(userId: string): Promise<PortalNotification[]> {
  const admin = createAdminClient();

  if (!admin) {
    return [];
  }

  const { data } = await admin
    .from("notifications")
    .select("id, title, body, notification_type, related_url, read_at, resolved_at, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);

  return (data ?? []).map((notification) => ({
    id: notification.id as string,
    title: notification.title as string,
    body: (notification.body as string | null) ?? "",
    notificationType: notification.notification_type as string,
    relatedUrl: (notification.related_url as string | null) ?? undefined,
    readAt: (notification.read_at as string | null) ?? null,
    resolvedAt: (notification.resolved_at as string | null) ?? null,
    createdAt: notification.created_at as string
  })) satisfies PortalNotification[];
}

function mapActivityLogs(data: NonNullable<RawPlatformData>) {
  return data.bookingActivityLogs.map((log) => ({
    bookingRequestId: (log.booking_request_id as string | null) ?? undefined,
    bookingSessionId: (log.booking_session_id as string | null) ?? undefined,
    action: log.action as string,
    details: ((log.details as Record<string, unknown> | null) ?? {}) satisfies Record<string, unknown>,
    createdAt: log.created_at as string,
    actorType: (log.actor_type as string | null) ?? undefined
  })) satisfies BookingActivityLogSummary[];
}

function mapPresentations(data: NonNullable<RawPlatformData>) {
  return data.presentations.map((presentation) => ({
    id: presentation.id as string,
    slug: presentation.slug as string,
    title: presentation.title as string,
    shortSummary: (presentation.short_summary as string | null) ?? "",
    fullDescription: (presentation.full_description as string | null) ?? "",
    contentSnippet: (presentation.content_snippet as string | null) ?? undefined,
    durationMinutes: Number(presentation.duration_minutes ?? 45),
    yearLevels: (presentation.year_levels as string | null) ?? "Years 7 to 13",
    deliveryFormats: (presentation.delivery_formats as string[] | null) ?? [],
    learningOutcomes: splitContentLines(presentation.learning_outcomes),
    requiredEquipment: splitContentLines(presentation.required_equipment),
    youtubeUrl: (presentation.youtube_url as string | null) ?? undefined,
    imageUrl: (presentation.image_url as string | null) ?? undefined,
    accentColor: (presentation.accent_color as string | null) ?? undefined,
    active: Boolean(presentation.is_active),
    public: Boolean(presentation.is_public)
  })) satisfies PresentationType[];
}

function mapTrainingPacks(data: NonNullable<RawPlatformData>): TrainingPackRecord[] {
  return data.trainingPacks.map((pack) => ({
    id: pack.id as string,
    title: pack.title as string,
    presentationTypeId: (pack.presentation_type_id as string | null) ?? undefined,
    createdAt: (pack.created_at as string | null) ?? undefined
  }));
}

function mapHomepageSections(data: NonNullable<RawPlatformData>) {
  return data.homepageSections.map((section) => ({
    id: section.id as string,
    sectionKey: section.section_key as string,
    title: (section.title as string | null) ?? undefined,
    subtitle: (section.subtitle as string | null) ?? undefined,
    body: (section.body as string | null) ?? undefined,
    imageUrl: (section.image_url as string | null) ?? undefined,
    isActive: Boolean(section.is_active),
    sortOrder: Number(section.sort_order ?? 0)
  })) satisfies HomepageSectionRecord[];
}

function mapEmailTemplates(data: NonNullable<RawPlatformData>) {
  return data.emailTemplates.map((template) => ({
    id: template.id as string,
    key: template.template_key as string,
    subject: template.subject as string,
    status: template.is_active ? "active" : "draft",
    bodyHtml: (template.body_html as string | null) ?? undefined,
    bodyText: (template.body_text as string | null) ?? undefined
  })) satisfies EmailTemplateSummary[];
}

function mapUsers(data: NonNullable<RawPlatformData>) {
  const ambassadorProfilesByUserId = new Map(
    data.ambassadorProfiles.map((profile) => [profile.user_id as string, profile])
  );

  return data.profiles.map((profile) => {
    const ambassadorProfile = ambassadorProfilesByUserId.get(profile.id as string);

    return {
      id: profile.id as string,
      email: profile.email as string,
      fullName: (profile.full_name as string | null) ?? "Unknown user",
      role: profile.role as Role,
      status: profile.status as UserSummary["status"],
      phone: (profile.phone as string | null) ?? undefined,
      avatarUrl: (profile.avatar_url as string | null) ?? null,
      createdAt: (profile.created_at as string | null) ?? undefined,
      ambassadorProfileId: (ambassadorProfile?.id as string | undefined) ?? undefined,
      ambassadorStatus: (ambassadorProfile?.status as UserSummary["ambassadorStatus"]) ?? undefined
    } satisfies UserSummary;
  });
}

function mapRoles(data: NonNullable<RawPlatformData>) {
  return data.roles.map((role) => ({
    id: role.id as string,
    name: role.name as string,
    description: (role.description as string | null) ?? "",
    isSystemRole: Boolean(role.is_system_role),
    memberCount: data.profiles.filter((profile) => profile.role === role.name).length
  }));
}

function mapAuditLogs(data: NonNullable<RawPlatformData>) {
  const { profilesById } = buildLookups(data);

  return data.auditLogs.map((log) => ({
    id: log.id as string,
    action: log.action as string,
    entityType: log.entity_type as string,
    actor: (profilesById.get(log.actor_id as string)?.full_name as string | undefined) ?? "System",
    createdAt: log.created_at as string
  }));
}

function mapTrainingModules(data: NonNullable<RawPlatformData>) {
  return data.trainingModules
    .filter((module) => module.is_active !== false && module.is_published !== false)
    .map((module) => {
      const lessons = data.trainingLessons
        .filter((lesson) => lesson.training_module_id === module.id)
        .map((lesson) => ({
          id: lesson.id as string,
          title: lesson.title as string,
          type: (lesson.lesson_type as TrainingModule["lessons"][number]["type"]) ?? "video",
          durationMinutes: 0,
          youtubeUrl: (lesson.youtube_url as string | null) ?? undefined,
          content: (lesson.content as string | null) ?? undefined
        }));

      return {
        id: module.id as string,
        presentationTypeId: (module.presentation_type_id as string | null) ?? undefined,
        title: module.title as string,
        description: (module.description as string | null) ?? "",
        lessons
      } satisfies TrainingModule;
    });
}

const demoSchoolReviews = demoTestimonials.map((testimonial) => ({
  id: testimonial.id,
  schoolName: testimonial.school,
  presentationTitle: testimonial.presentationTitle ?? "Presentation",
  quote: testimonial.quote,
  attribution: testimonial.attribution,
  rating: testimonial.rating,
  createdAt: "2026-06-01T00:00:00.000Z",
  isApproved: true,
  isPublic: true
})) satisfies SchoolFeedbackSummary[];

const demoTrainingPacks = demoPresentations.map((presentation) => ({
  id: presentation.id,
  title: presentation.title,
  presentationTypeId: presentation.id
})) satisfies TrainingPackRecord[];

// Demo data predates the category column — infer it the same way migration
// 0015 backfills real rows: slide decks are presentation materials, other
// ambassador prep content is training, school-facing items stay resources.
function demoResourceCategory(type: string, audience: string): ResourceCategory {
  if (["slide_deck", "ppt", "pptx"].includes(type)) {
    return "presentation_material";
  }

  return audience === "ambassador" ? "training" : "resource";
}

export async function getStaffPortalData(userId?: string): Promise<StaffPortalData> {
  const data = await loadPlatformData();

  if (!data) {
    return {
      bookings: demoBookingRequests,
      schools: demoSchools,
      ambassadors: demoAmbassadors,
      presentations: demoPresentations,
      regions: demoRegions.map((region) => ({ ...region, isActive: region.isActive })),
      reports: demoReports,
      schoolReviews: demoSchoolReviews,
      payments: demoPayments,
      resources: demoResources.map((resource) => ({
        ...resource,
        type: resource.type,
        category: demoResourceCategory(resource.type, resource.audience),
        audiences: [resource.audience],
        sharingScope: ["public", "school"].includes(resource.audience) ? "public" : "internal",
        tags: [],
        isActive: true,
        downloadUrl: resource.downloadUrl,
        embedUrl: resource.embedUrl
      })),
      trainingPacks: demoTrainingPacks,
      notifications: [],
      activityLogs: [],
      upcomingSessions: demoBookingRequests.flatMap((booking) => booking.sessions),
      settings: [
        { key: "booking_defaults", value: "08:00 - 16:00 / 60 min slots" },
        { key: "payments", value: "NZD 250 default payout" }
      ],
      tasks: demoTasks.map((task) => ({
        id: task.id,
        title: task.title,
        value: task.owner,
        detail: task.status
      }))
    };
  }

  const schoolReviews = mapSchoolReviews(data);
  const bookings = withApplicantTrackRecords(mapBookingRequests(data), schoolReviews);
  const schools = mapSchools(data);
  const ambassadors = mapAmbassadors(data);
  const reports = mapReports(data);
  const payments = mapPayments(data);
  const resources = await mapResources(data);
  const activityLogs = mapActivityLogs(data);
  const regions = data.regions.map((region) => ({
    id: region.id as string,
    name: region.name as string,
    slug: region.slug as string,
    isActive: Boolean(region.is_active),
    sortOrder: Number(region.sort_order ?? 0)
  }));
  const upcomingSessions = bookings
    .flatMap((booking) => booking.sessions)
    .filter((session) => isFutureSession(session))
    .sort((left, right) => new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime())
    .slice(0, 8);

  return {
    bookings,
    schools,
    ambassadors,
    presentations: mapPresentations(data),
    regions,
    reports,
    schoolReviews,
    payments,
    resources,
    trainingPacks: mapTrainingPacks(data),
    notifications: userId ? await loadUserNotifications(userId) : [],
    activityLogs,
    upcomingSessions,
    settings: mapSettings(data),
    tasks: [
      {
        id: "applications",
        title: "New applications",
        value: String(ambassadors.filter((ambassador) => ambassador.status === "applied").length),
        detail: "Awaiting staff review"
      },
      {
        id: "approved",
        title: "Approved ambassadors",
        value: String(ambassadors.filter((ambassador) => ambassador.status === "approved").length),
        detail: "Ready for bookings"
      },
      {
        id: "pending-payments",
        title: "Pending payments",
        value: formatCurrency(
          payments
            .filter((payment) => outstandingPaymentStatuses.includes(payment.status))
            .reduce((total, payment) => total + payment.amountCents, 0)
        ),
        detail: "Received or approved for finance"
      }
    ]
  };
}

function mapSettings(data: NonNullable<RawPlatformData>) {
  return data.settings.map((setting) => ({
    key: setting.setting_key as string,
    value:
      typeof setting.setting_value === "string"
        ? (setting.setting_value as string)
        : JSON.stringify(setting.setting_value)
  }));
}

export async function getAdminPortalData(userId?: string): Promise<AdminPortalData> {
  const data = await loadPlatformData();

  if (!data) {
    return {
      bookings: demoBookingRequests,
      schools: demoSchools,
      ambassadors: demoAmbassadors,
      presentations: demoPresentations,
      presentationsCount: demoPresentations.length,
      regions: demoRegions.map((region) => ({ ...region, isActive: region.isActive })),
      resources: demoResources.map((resource) => ({
        ...resource,
        type: resource.type,
        category: demoResourceCategory(resource.type, resource.audience),
        audiences: [resource.audience],
        sharingScope: ["public", "school"].includes(resource.audience) ? "public" : "internal",
        tags: [],
        isActive: true
      })),
      trainingPacks: demoTrainingPacks,
      notifications: [],
      activityLogs: [],
      reports: demoReports,
      schoolReviews: demoSchoolReviews,
      payments: demoPayments,
      upcomingSessions: demoBookingRequests.flatMap((booking) => booking.sessions),
      users: [],
      roles: [],
      homepageSections: [],
      emailTemplates: demoEmailTemplates,
      auditLogs: demoAuditLogs,
      faqs: demoFaqs,
      settings: [
        { key: "booking_defaults", value: "08:00 - 16:00 / 60 min slots" },
        { key: "payments", value: "NZD 250 default payout" }
      ]
    };
  }

  const schoolReviews = mapSchoolReviews(data);
  const bookings = withApplicantTrackRecords(mapBookingRequests(data), schoolReviews);
  const schools = mapSchools(data);
  const ambassadors = mapAmbassadors(data);
  const presentations = mapPresentations(data);
  const resources = await mapResources(data);
  const activityLogs = mapActivityLogs(data);
  const regions = data.regions.map((region) => ({
    id: region.id as string,
    name: region.name as string,
    slug: region.slug as string,
    isActive: Boolean(region.is_active),
    sortOrder: Number(region.sort_order ?? 0)
  }));
  const emailTemplates = mapEmailTemplates(data);
  const auditLogs = mapAuditLogs(data);
  const reports = mapReports(data);
  const upcomingSessions = bookings
    .flatMap((booking) => booking.sessions)
    .filter((session) => isFutureSession(session))
    .sort((left, right) => new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime())
    .slice(0, 8);

  return {
    bookings,
    schools,
    ambassadors,
    presentations,
    presentationsCount: presentations.length,
    regions,
    resources,
    trainingPacks: mapTrainingPacks(data),
    notifications: userId ? await loadUserNotifications(userId) : [],
    activityLogs,
    reports,
    schoolReviews,
    payments: mapPayments(data),
    upcomingSessions,
    users: mapUsers(data),
    roles: mapRoles(data),
    homepageSections: mapHomepageSections(data),
    emailTemplates,
    auditLogs,
    faqs: data.faqs.map((faq) => ({
      id: faq.id as string,
      question: faq.question as string,
      answer: faq.answer as string
    })),
    settings: mapSettings(data)
  };
}

export async function getSchoolPortalData(userId?: string): Promise<SchoolPortalData> {
  const data = await loadPlatformData();

  if (!data || !userId) {
    return {
      school: demoSchools[0]
        ? {
            id: demoSchools[0].id,
            name: demoSchools[0].name,
            city: demoSchools[0].city,
            address: "",
            suburb: "",
            postcode: "",
            logoUrl: null,
            profileNotes: null,
            contactName: "Jordan Smith",
            contactEmail: "jordan.school@demo.esf.nz",
            contactPhone: ""
          }
        : null,
      bookings: demoBookingRequests.filter((booking) => booking.source === "public"),
      resources: demoResources.filter((resource) => resource.audience === "school").map((resource) => ({
        ...resource,
        type: resource.type,
        category: demoResourceCategory(resource.type, resource.audience),
        audiences: [resource.audience],
        sharingScope: ["public", "school"].includes(resource.audience) ? "public" : "internal",
        tags: [],
        isActive: true
      })),
      myReviews: demoSchoolReviews
    };
  }

  const mappedBookings = mapBookingRequests(data);
  const mappedReviews = mapSchoolReviews(data);
  const schoolContactIds = data.schoolContactUsers
    .filter((mapping) => mapping.user_id === userId)
    .map((mapping) => mapping.school_contact_id as string);
  const schoolIds = data.contacts
    .filter((contact) => schoolContactIds.includes(contact.id as string))
    .map((contact) => contact.school_id as string);
  const school = data.schools.find((item) => schoolIds.includes(item.id as string));
  const primaryContact = school
    ? data.contacts
        .filter((contact) => contact.school_id === school.id)
        .sort((a, b) => Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)))[0]
    : undefined;

  return {
    school: school
      ? {
          id: school.id as string,
          name: school.name as string,
          city: (school.city as string | null) ?? "Pending",
          address: ((school as Record<string, unknown>).address as string | null) ?? "",
          suburb: ((school as Record<string, unknown>).suburb as string | null) ?? "",
          postcode: ((school as Record<string, unknown>).postcode as string | null) ?? "",
          logoUrl: ((school as Record<string, unknown>).logo_url as string | null) ?? null,
          profileNotes:
            ((school as Record<string, unknown>).profile_notes as string | null) ?? null,
          contactName: (primaryContact?.full_name as string | null) ?? "",
          contactEmail: (primaryContact?.email as string | null) ?? "",
          contactPhone: (primaryContact?.phone as string | null) ?? ""
        }
      : null,
    bookings: mappedBookings
      .filter((booking) => {
        const request = data.bookingRequests.find((item) => item.id === booking.id);
        return (
          schoolIds.includes(request?.school_id as string) ||
          request?.submitted_by_user_id === userId
        );
      })
      .map(stripInternalNotes),
    resources: (await mapResources(data)).filter(
      (resource) =>
        resource.audiences.includes("school") &&
        resource.sharingScope === "public" &&
        resource.isActive &&
        resource.isCurrent
    ),
    myReviews: mappedReviews.filter((review) => review.schoolId && schoolIds.includes(review.schoolId))
  };
}

export async function getAmbassadorPortalData(userId?: string): Promise<AmbassadorPortalData> {
  const data = await loadPlatformData();

  if (!data || !userId) {
    return {
      ambassador: demoAmbassadors[0],
      schools: demoSchools,
      presentations: demoPresentations,
      openSessions: demoBookingRequests.flatMap((booking) =>
        booking.sessions.filter((session) =>
          ["tentative", "applied"].includes(session.status)
        )
      ),
      assignedSessions: demoBookingRequests.flatMap((booking) =>
        booking.sessions.filter((session) => session.assignedAmbassadorName)
      ),
      sourcedBookings: demoBookingRequests.filter(
        (booking) => booking.source === "ambassador_booked"
      ),
      reports: demoReports,
      resources: demoResources.filter((resource) => resource.audience === "ambassador").map((resource) => ({
        ...resource,
        type: resource.type,
        category: demoResourceCategory(resource.type, resource.audience),
        audiences: [resource.audience],
        sharingScope: ["public", "school"].includes(resource.audience) ? "public" : "internal",
        tags: [],
        isActive: true
      })),
      payments: demoPayments,
      trainingPacks: demoTrainingPacks,
      trainingModules: demoTrainingModules,
      regions: demoRegions.filter((region) => region.isActive)
    };
  }

  const ambassadors = mapAmbassadors(data);
  const ambassador = ambassadors.find(
    (item) => data.ambassadorProfiles.find((profile) => profile.id === item.id)?.user_id === userId
  );
  const rawAmbassador = data.ambassadorProfiles.find((profile) => profile.user_id === userId);
  const bookings = mapBookingRequests(data);
  const reports = mapReports(data);
  const myApplicationStatusBySessionId = new Map(
    data.sessionApplications
      .filter((application) => application.ambassador_profile_id === rawAmbassador?.id)
      .map((application) => [
        application.booking_session_id as string,
        application.status as string
      ])
  );
  const nowMs = Date.now();
  // Sessions that have started can't be applied for (applyToSessionAction
  // rejects them too), so they leave the open pool.
  const openSessions = bookings.flatMap((booking) =>
    booking.sessions
      .filter(
        (session) =>
          ["tentative", "applied"].includes(session.status) &&
          new Date(session.startsAt).getTime() > nowMs
      )
      .map((session) => ({
        ...session,
        applicants: undefined,
        // Video-call links are only for the assigned ambassador, never the
        // open pool.
        meetingUrl: undefined,
        myApplicationStatus: myApplicationStatusBySessionId.get(session.id)
      }))
  );
  const assignedSessions = bookings.flatMap((booking) =>
    booking.sessions.filter((session) => {
      const rawSession = data.bookingSessions.find((item) => item.id === session.id);
      const rawAmbassador = data.ambassadorProfiles.find(
        (profile) => profile.id === rawSession?.assigned_ambassador_id
      );

      return rawAmbassador?.user_id === userId;
    })
    .map((session) => ({ ...session, applicants: undefined }))
  );

  return {
    ambassador: ambassador ?? demoAmbassadors[0],
    schools: mapSchools(data).filter((school) => school.status === "active"),
    presentations: mapPresentations(data).filter((presentation) => presentation.active),
    openSessions,
    assignedSessions,
    sourcedBookings: rawAmbassador
      ? bookings
          .filter((booking) => booking.sourcedByAmbassadorId === rawAmbassador.id)
          .map(stripInternalNotes)
          .map((booking) => ({
            ...booking,
            sessions: booking.sessions.map((session) => ({
              ...session,
              meetingUrl:
                session.assignedAmbassadorId === rawAmbassador.id ? session.meetingUrl : undefined
            }))
          }))
      : [],
    reports: rawAmbassador
      ? reports.filter((report) => {
          const rawReport = data.reports.find((item) => item.id === report.id);
          return rawReport?.ambassador_profile_id === rawAmbassador.id;
        })
      : [],
    resources: (await mapResources(data)).filter(
      (resource) =>
        (resource.audiences.includes("ambassador") || resource.audiences.includes("public")) &&
        resource.isActive &&
        resource.isCurrent
    ),
    payments: mapPayments(data).filter((payment) => {
      const rawPayment = data.payments.find((item) => item.id === payment.id);
      const rawAmbassador = data.ambassadorProfiles.find(
        (profile) => profile.id === rawPayment?.ambassador_profile_id
      );

      return rawAmbassador?.user_id === userId;
    }),
    trainingPacks: mapTrainingPacks(data),
    trainingModules: mapTrainingModules(data),
    regions: data.regions
      .filter((region) => region.is_active !== false)
      .map((region) => ({
        id: region.id as string,
        name: region.name as string,
        slug: region.slug as string,
        isActive: Boolean(region.is_active)
      }))
  };
}
