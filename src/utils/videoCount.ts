/**
 * How many videos somebody made (owner, 2 Jan 2027: "clips kakunda videos").
 *
 * ── Why ───────────────────────────────────────────────────────────────────────────────────────
 * The dashboards added up `clipCount` and called it "Total Videos": December said 854 while the team had
 * finished 396 ads. Clips are how an ad is produced (a 40s ad is five), nobody sells or counts them. One
 * finished job = one video, as `WorkDoneReport` already counts. Finished = handed in or verified, so the
 * number is the same as "videos" on the portfolio's admin page (DTS OS Sales Tracking, `osTrack.isVideo`).
 * A poster and a service (website, logo) are finished work, not videos. No salary reads this.
 */
import type { WorkAssignment } from "@/types";

const VIDEO_CATEGORIES = new Set<string>(["wishes", "promotional", "cinematic", "bulk_ads", "social_media_management"]);

type Job = Partial<Pick<WorkAssignment, "status">> & { category?: string; tracks?: string[] | null };

/** Is this job an ad video at all, finished or not? */
export function isVideoJob(job: Job): boolean {
  const tracks = Array.isArray(job.tracks) ? job.tracks : [];
  // A monthly package's job for one part only (posting, boosting) makes no video unless that part is the ads.
  return tracks.includes("ad_creation") || (tracks.length === 0 && VIDEO_CATEGORIES.has(job.category || ""));
}

export const isFinishedVideo = (job: Job): boolean => (job.status === "completed" || job.status === "verified") && isVideoJob(job);

/**
 * A box that counts videos and says how many posters and services stand beside them, so no work is hidden and the
 * number is the one the portfolio's admin page shows (owner, 2 Jan 2027: "anni tally avvali").
 */
export function videosAndRest(jobs: Job[]): { videos: number; note?: string } {
  const videos = jobs.filter(isVideoJob).length;
  const rest = jobs.length - videos;
  return { videos, note: rest ? `+ ${rest} ${rest === 1 ? "poster or service" : "posters and services"}` : undefined };
}

export const countVideos = (jobs: Job[]): number => jobs.filter(isFinishedVideo).length;
