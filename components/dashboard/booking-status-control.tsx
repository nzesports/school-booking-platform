"use client";

import { CheckCircle2, ChevronDown, CircleX, Clock3 } from "lucide-react";
import { useFormStatus } from "react-dom";

import { cn } from "@/lib/utils";

// Booking status dropdown shared by the bookings list and the booking details
// dialog. It submits its form on change (the form asks whether to email).

export const BOOKING_STATUS_OPTIONS = [
  ["requested", "Pending"],
  ["applied", "Applied"],
  ["ambassador_assigned", "Ambassador assigned"],
  ["confirmed", "Confirmed"],
  ["reschedule_requested", "Reschedule requested"],
  ["closed", "Completed"],
  ["cancelled", "Cancelled"],
  ["declined", "Declined"]
] as const;

// Statuses that mean "this booking has been delivered" — not selectable while
// any of the booking's sessions are still in the future.
export const COMPLETION_STATUSES = new Set([
  "completed_pending_report",
  "report_submitted",
  "payment_pending",
  "paid",
  "closed"
]);

// Stored statuses that people see as one: public requests are saved as
// tentative, and both read as Pending.
export function schoolBookingStatus(status: string) {
  if (status === "tentative") {
    return "requested";
  }

  return COMPLETION_STATUSES.has(status) ? "closed" : status;
}

// Colours match the status tiles at the top of the Bookings page, so each
// stored status takes its group's colour (Applied reads as Pending, Declined
// as Cancelled, and so on).
const statusGroupStyles = {
  completed: { pill: "border-[#bfe6ca] bg-[#eaf8ee] text-[#117a2e]", icon: "text-[#117a2e]" },
  confirmed: { pill: "border-[#d9cef7] bg-[#f1edfd] text-[#7c3aed]", icon: "text-[#7c3aed]" },
  rescheduling: { pill: "border-[#f5cdb0] bg-[#fff1e6] text-[#c2410c]", icon: "text-[#c2410c]" },
  withdrawal: { pill: "border-[#f3c6dc] bg-[#fdf0f6] text-[#be185d]", icon: "text-[#be185d]" },
  pending: { pill: "border-[#f2ddb0] bg-[#fff5df] text-[#9a5a00]", icon: "text-[#9a5a00]" },
  cancelled: { pill: "border-[#f0c3c0] bg-[#fef2f2] text-[#b91c1c]", icon: "text-[#b91c1c]" }
} as const;

const bookingStatusStyleGroup: Record<string, keyof typeof statusGroupStyles> = {
  requested: "pending",
  tentative: "pending",
  applied: "pending",
  ambassador_assigned: "confirmed",
  confirmed: "confirmed",
  reschedule_requested: "rescheduling",
  withdrawal_requested: "withdrawal",
  cancelled: "cancelled",
  declined: "cancelled",
  completed_pending_report: "completed",
  report_submitted: "completed",
  payment_pending: "completed",
  paid: "completed",
  closed: "completed"
};

function bookingStatusStyles(status: string) {
  const group = bookingStatusStyleGroup[status];
  return group ? statusGroupStyles[group] : undefined;
}

export function AutoSaveBookingStatus({
  currentStatus,
  options,
  compact = false,
  saving = false
}: {
  currentStatus: string;
  options: ReadonlyArray<readonly [string, string]>;
  compact?: boolean;
  // For forms whose action doesn't report through useFormStatus (e.g. a
  // useActionState dispatcher), the caller says when a save is running.
  saving?: boolean;
}) {
  const { pending: formPending } = useFormStatus();
  const pending = formPending || saving;
  const displayStatus = schoolBookingStatus(currentStatus);
  const isCancelled = ["cancelled", "declined"].includes(displayStatus);
  const isCompleted = [
    "ambassador_assigned",
    "confirmed",
    "closed"
  ].includes(displayStatus);

  return (
    <label className="grid w-full min-w-0 justify-items-start gap-1">
      <span
        className={cn(
          "text-[10px] font-semibold uppercase tracking-[0.12em] text-[color:var(--text-soft)]",
          compact && "sr-only"
        )}
      >
        Booking status
      </span>
      <span className="relative block w-full min-w-0">
        <span
          className={cn(
            "pointer-events-none absolute inset-y-0 left-2 z-10 flex items-center",
            bookingStatusStyles(displayStatus)?.icon ?? "text-[#667085]"
          )}
        >
          {isCancelled ? (
            <CircleX className="h-3.5 w-3.5" />
          ) : isCompleted ? (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ) : (
            <Clock3 className="h-3.5 w-3.5" />
          )}
        </span>
        <select
          name="status"
          defaultValue={displayStatus}
          disabled={pending}
          aria-busy={pending}
          onChange={(event) => event.currentTarget.form?.requestSubmit()}
          className={cn(
            // pl/pr clear the absolutely positioned icon and chevron: each sits
            // 8px in and is 14px wide, so 26px of inset leaves a 4px gap.
            "w-full min-w-0 appearance-none rounded-[8px] border pl-[26px] pr-[26px] font-semibold outline-none transition-colors",
            compact ? "min-h-[36px] py-[9px] text-[12px] leading-[16px]" : "min-h-[36px] text-[12px]",
            bookingStatusStyles(displayStatus)?.pill ??
              "border-[color:var(--border-soft)] bg-white text-[color:var(--navy)]",
            pending && "cursor-wait opacity-60"
          )}
        >
          {options.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2" />
      </span>
      <span className="sr-only" aria-live="polite">
        {pending ? "Saving booking status" : ""}
      </span>
    </label>
  );
}
