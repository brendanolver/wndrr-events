// Shared constants used by both the server and the client.

export const STAGES = [
  { key: 'PRE_EVENT', label: 'Pre-event' },
  { key: 'TEAM_REVEAL', label: 'Team reveal' },
  { key: 'CAPTAIN_SELECTION', label: 'Captain selection' },
  { key: 'TEAM_SELFIE', label: 'Team selfie' },
  { key: 'RACE_BRIEFING', label: 'Race briefing' },
  { key: 'RACE_ACTIVE', label: 'Race active' },
  { key: 'RACE_COMPLETED', label: 'Race completed' },
  { key: 'DESTINATION_REVEALED', label: 'Secret destination revealed' },
  { key: 'LUNCH_PRESENTATION', label: 'Lunch & presentation' },
  { key: 'RESULTS_REVEALED', label: 'Results revealed' },
  { key: 'YACHT_CRUISE', label: 'Yacht cruise' },
  { key: 'EVENT_COMPLETED', label: 'Event completed' },
] as const;

export type StageKey = (typeof STAGES)[number]['key'];
export const STAGE_KEYS = STAGES.map((s) => s.key) as StageKey[];

export function stageIndex(stage: string): number {
  const i = STAGE_KEYS.indexOf(stage as StageKey);
  return i < 0 ? 0 : i;
}
export function stageAtLeast(stage: string, min: StageKey): boolean {
  return stageIndex(stage) >= stageIndex(min);
}
export function stageLabel(stage: string): string {
  return STAGES.find((s) => s.key === stage)?.label ?? stage;
}

export const CHALLENGE_KINDS = ['SELFIE', 'MAIN', 'BONUS'] as const;
export type ChallengeKind = (typeof CHALLENGE_KINDS)[number];

export const SCORING_MODES = ['NONE', 'JUDGED', 'FIXED', 'STREET_SMART'] as const;
export type ScoringMode = (typeof SCORING_MODES)[number];

export const ASSIGNMENT_STATUSES = ['LOCKED', 'ACTIVE', 'SUBMITTED', 'TIMED_OUT', 'COMPLETE_OVERRIDE', 'INCOMPLETE'] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];
/** Assignment statuses that count as a completed main challenge on the race tracker. */
export const COMPLETED_ASSIGNMENT = new Set<string>(['SUBMITTED', 'COMPLETE_OVERRIDE']);

export const SUBMISSION_STATUSES = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'RESUBMIT', 'SUPERSEDED'] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const QUESTION_CATEGORIES = ['CHEEKY', 'PERSONALITY', 'CREATIVE'] as const;
export type QuestionCategory = (typeof QUESTION_CATEGORIES)[number];
export const QUESTION_CATEGORY_LABELS: Record<QuestionCategory, string> = {
  CHEEKY: 'Cheeky',
  PERSONALITY: 'Personality',
  CREATIVE: 'Creative / group',
};

export const DRINK_ORDER_STATUSES = ['RECEIVED', 'SENT', 'READY', 'COLLECTED'] as const;
export const DRINK_ORDER_STATUS_LABELS: Record<string, string> = {
  RECEIVED: 'Received',
  SENT: 'Sent to bar',
  READY: 'Ready',
  COLLECTED: 'Collected',
};

export const GALLERY_CATEGORIES = [
  { key: 'TEAM_SELFIE', label: 'Team selfies' },
  { key: 'MAIN', label: 'Main challenges' },
  { key: 'BONUS', label: 'Bonus challenges' },
  { key: 'LUNCH', label: 'Lunch' },
  { key: 'YACHT', label: 'Yacht' },
  { key: 'MEMORIES', label: 'Memories' },
] as const;

export const ACCEPTED_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp', 'image/gif'];
export const ACCEPTED_VIDEO_MIME = ['video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp', 'video/x-m4v'];
export const MAX_IMAGE_BYTES = 40 * 1024 * 1024; // 40 MB
export const MAX_VIDEO_BYTES = 750 * 1024 * 1024; // 750 MB (~4–5 min of 1080p iPhone video)
export const UPLOAD_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB chunks — small enough to retry on mobile data
