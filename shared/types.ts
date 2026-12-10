// Shared type definitions (JSON column shapes + API payload pieces).

export type SlotKind = 'image' | 'video' | 'media' | 'url' | 'text';

/** One required (or optional) piece of a challenge submission. */
export interface SubmissionSlot {
  key: string;
  label: string;
  kind: SlotKind;
  required: boolean;
  help?: string;
  /** For url slots: the validator to apply. */
  validate?: 'instagram';
  /** For text slots: render a multi-line field. */
  multiline?: boolean;
}

export interface InfoItem {
  label: string;
  value: string;
}

export interface EventSettings {
  /** Lunch presentation on guests' phones (no downloads, results only once revealed). opensAt = 'HH:MM' Melbourne on the event day. */
  phoneDeck?: { enabled: boolean; opensAt: string };
  headlineLines: string[]; // e.g. ["WNDRR.", "XMAS '26"]
  dateLine: string; // "11.12.26 — MELBOURNE"
  tagline: string; // "One crew. Three teams. One champion."
  intro?: string;
  meetingLocation: { name: string; address: string; directionsUrl: string };
  reminders: InfoItem[]; // Arrival / Dress code / Phone / Bring
  dressCode: string;
  prize: { title: string; lines: string[]; footnote?: string };
  branding: {
    logoMediaId?: string | null;
    heroMediaId?: string | null;
    trophyMediaId?: string | null;
  };
  features: {
    drinks: boolean;
    gallery: boolean;
    announcements: boolean;
    autoUnlockDestinationOnRaceEnd: boolean;
    allowLateSubmissions: boolean;
    galleryShowChallengeMediaFromStage: string; // stage key from which other teams' challenge media appear
  };
  race: {
    rounds: number;
    challengeMinutes: number;
    transitionMinutes: number;
    uploadGraceMinutes: number;
    warningMinutes: number;
    scheduledStartLabel: string;
    /** 'HH:MM' Melbourne time: one race clock for all challenges, counting down to this time (no per-challenge limit). Blank = timed rounds. */
    finishBy?: string;
  };
  questions: {
    perCategory: Record<string, number>; // CHEEKY: 2, PERSONALITY: 2, CREATIVE: 1
    replacementBuffer: number; // spare eligible questions required before allocation
    maxReplacementsPerTeam: number;
  };
  scoring: {
    tiebreakers: string[]; // 'total' | 'main' | 'criterion:<key>'
  };
  drinks: {
    ordersLocked: boolean;
    intro: string;
  };
  readiness: Record<string, { done: boolean; note?: string; by?: string; at?: string }>;
  /** Sign-in by event code + picking your name (first phone to claim a name keeps it). */
  access: {
    nameLogin: boolean;
    code: string;
  };
}

export interface SecretDestination {
  name: string; // BELASCO.
  subtitle: string; // UPSTAIRS AT W MELBOURNE.
  headline: string; // MISSION COMPLETE.
  subheadline: string; // SECRET DESTINATION UNLOCKED.
  message: string; // You've earned yourself a drink.
  address: string;
  directionsUrl: string;
  drinksInfo: string;
  lunchTime: string;
  photoMediaId?: string | null;
  verified: boolean;
}

export interface PresentationState {
  screen?: 'home' | 'reveal' | 'lunch';
  slide?: number;
  highlightsOnly?: boolean;
  revealNonce?: number;
}

export interface RacePublicState {
  status: 'NOT_STARTED' | 'ACTIVE' | 'PAUSED' | 'ENDED';
  round: number;
  rounds: number;
  phase: 'NONE' | 'CHALLENGE' | 'TRANSITION';
  phaseEndsAt: string | null;
  pausedRemainingMs: number | null;
  startedAt: string | null;
  endedAt: string | null;
  challengeMinutes: number;
  transitionMinutes: number;
  /** One race clock to a finish time (phaseEndsAt) instead of timed rounds. */
  finishBy: boolean;
  /** Server clock at response time — clients compute their offset from this. */
  serverTime: string;
}
