/**
 * "Your file is not in the Drive yet", told again until it is (owner, 2 Jan 2027).
 *
 * ── Why ───────────────────────────────────────────────────────────────────────────────────────
 * "Upload later" closes the upload card for good: the job stays finished, its video never reaches the
 * Drive, and so it never reaches the portfolio website either. On 2 Jan 2027, 36 finished December jobs
 * had no file, the oldest from 16 December. The daily check (`api/late-work`) now tells each member, in the
 * morning and in the evening, which of their finished jobs are missing. Tapping "It's uploaded" ends it.
 *
 * Which jobs: exactly `needsDriveUpload` (utils/driveUpload); a test holds the two together. It is not
 * imported because that file uses the `@/` alias, which Vercel's functions cannot resolve (CLAUDE.md §28).
 */
import { isAdCategory, SERVICE_CATALOG } from "./serviceCatalog.js";

/** A file still missing after this many days is a talk with the lead, not one more bell. Also keeps the daily read small. */
export const REMIND_DAYS = 45;

type Row = Record<string, unknown> & { id: string };
export interface UploadNotice { uid: string; title: string; message: string }

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const SERVICES = new Set(SERVICE_CATALOG.map((c) => c.key).filter((k) => !isAdCategory(k) && k !== "poster" && k !== "social_media_management"));

/** A finished job, not a service, that nobody has marked as uploaded. */
export function missingInDrive(job: Row): boolean {
  if (SERVICES.has(str(job.category))) return false;
  return (job.status === "completed" || job.status === "verified") && !job.driveUploadedAt && str(job.completedDate) >= "2026-10-03";
}

/** One notice per active member with a Drive of ours, the oldest job first. The portfolio admin's "Remind" uses the same words. */
export function uploadNotices(jobs: Row[], users: Row[]): UploadNotice[] {
  const team = new Set(users.filter((u) => u.role === "tech_member" && u.isActive !== false && !u.externalCreator).map((u) => u.id));
  const mine = new Map<string, Row[]>();
  for (const j of jobs) {
    const uid = str(j.assignedTo);
    if (team.has(uid) && missingInDrive(j)) mine.set(uid, [...(mine.get(uid) ?? []), j]);
  }
  return [...mine].map(([uid, list]) => {
    list.sort((a, b) => str(a.completedDate).localeCompare(str(b.completedDate)));
    const n = list.length;
    const names = list.slice(0, 3).map((j) => [str(j.uniqueId), str(j.businessName) || str(j.displayTitle)].filter(Boolean).join(" "));
    return {
      uid,
      title: n === 1 ? "Upload your video to Drive" : `${n} files are not in Drive yet`,
      message: `${names.join(", ")}${n > 3 ? ` and ${n - 3} more` : ""}. Open My Work, upload and tap "It's uploaded".`,
    };
  });
}
