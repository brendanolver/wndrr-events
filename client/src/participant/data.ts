// Participant API hooks + response types. Each query declares the realtime topics that refresh it.
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { recordServerTime } from '../lib/clock';
import type { RacePublicState, SubmissionSlot, InfoItem } from '@shared/types';

export interface EventInfo {
  id: string; name: string; isTest: boolean; startsAt: string; timezone: string; stage: string; paused: boolean; pausedMessage: string | null;
  teamRevealAt: string | null; resultsRevealed: boolean; headlineLines: string[]; dateLine: string; tagline: string; intro?: string;
  meetingLocation: { name: string; address: string; directionsUrl: string }; reminders: InfoItem[];
  prize: { title: string; lines: string[]; footnote?: string };
  features: { drinks: boolean; gallery: boolean; announcements: boolean };
  race: { challengeMinutes: number; transitionMinutes: number; rounds: number; warningMinutes: number; scheduledStartLabel?: string; finishBy?: string };
  logoUrl: string; heroUrl: string | null; trophyUrl: string | null;
}
export interface TeamState {
  id: string; name: string; color: string; captainId: string | null; hasSelfie: boolean; selfieUrl: string | null;
  destinationUnlocked: boolean; onOurWay: boolean; arrived: boolean; readyOverride: boolean;
}
export interface PState {
  event: EventInfo;
  me: { id: string; name: string; teamId: string | null; isCaptain: boolean };
  team: TeamState | null;
  race: RacePublicState;
  unread: number;
  drinks: { enabled: boolean; locked: boolean; ordered: boolean };
  deck?: { enabled: boolean; open: boolean; opensAt: string | null };
  serverTime: string;
}
export interface ItineraryItem {
  id: string; startsAt: string | null; endsAt: string | null; timeLabel: string | null; title: string; description: string | null;
  locationName: string | null; address: string | null; directionsUrl: string | null; isSecret: boolean; masked: boolean; provisional: boolean;
}
export interface Announcement { id: string; title: string; body: string | null; createdAt: string; read: boolean; audience?: string }
export interface TeamCard { id: string; name: string; color: string; tagline: string | null; captainId: string | null; selfieUrl: string | null; members: { id: string; name: string }[] }
export interface ChallengeCard {
  id: string; code: string; kind: 'SELFIE' | 'MAIN' | 'BONUS'; title: string; tagline: string | null; description: string | null; instructions: string | null;
  requirements: string[]; hints: string[]; slots: SubmissionSlot[]; points: number; scoring: string; submissionLabel: string | null;
  requiresConsent: boolean; consentText: string | null; referenceUrl: string | null; referenceLabel: string | null; externalLink: string | null; externalLinkLabel: string | null;
}
export interface SubmissionView {
  id: string; challengeId: string; status: string; submittedAt: string | null; isLate: boolean; fields: Record<string, string> | null;
  reviewNote: string | null; media: { slotKey: string; kind: string; url: string | null; mediaId: string }[];
}
export interface MainItem {
  assignmentId: string; round: number; status: string; unlockedAt: string | null; deadlineAt: string | null; isLate: boolean;
  challenge: ChallengeCard | null; submission: SubmissionView | null;
}
export interface RaceView {
  race: RacePublicState;
  main: MainItem[];
  bonusOpen: boolean;
  bonus: { challenge: ChallengeCard; submissions: SubmissionView[] }[];
  questions: { assignmentId: string; slot: number; text: string; category: string }[];
  questionReplacementsLeft?: number;
  selfie: { challenge: ChallengeCard; submission: SubmissionView | null } | null;
}
export interface TrackerTeam { teamId: string; name: string; color: string; selfieUrl: string | null; completed: number; total: number; percent: number }
export interface Destination {
  unlocked: boolean; unlockedAt?: string; headline?: string; subheadline?: string; message?: string; name?: string; subtitle?: string;
  address?: string; directionsUrl?: string; drinksInfo?: string; lunchTime?: string; photoUrl?: string | null;
  onOurWayAt?: string | null; eta?: string | null; arrivedAt?: string | null;
}
export interface DrinksView {
  enabled: boolean; available: boolean; locked: boolean; intro?: string;
  categories: { id: string; name: string; items: { id: string; name: string; description: string | null }[] }[];
  order: { drinkItemId: string | null; drinkName: string | null; noDrink: boolean; status: string; updatedAt: string } | null;
}
export interface GalleryItem { id: string; kind: string; url: string | null; downloadUrl: string | null; category: string; teamId: string | null; teamName: string | null; caption: string | null; createdAt: string }
export interface ResultRow {
  teamId: string; teamName: string; color: string; selfieUrl: string | null; members: string[]; rank: number;
  mainPoints: number; bonusPoints: number; totalPoints: number; breakdown?: unknown;
}

const q = <T,>(key: string, path: string, topics: string[], opts: { enabled?: boolean; refetchInterval?: number } = {}) =>
  useQuery({
    queryKey: ['p', key],
    queryFn: async () => {
      const d = await api<T & { serverTime?: string; race?: { serverTime?: string } }>(path);
      recordServerTime(d?.serverTime ?? d?.race?.serverTime);
      return d as T;
    },
    meta: { topics },
    ...opts,
  });

export const useParticipantState = () => q<PState>('state', '/api/p/state', ['state', 'team', 'race', 'destination', 'drinks', 'announcements'], { refetchInterval: 60_000 });
export const useHome = () => q<{ announcements: Announcement[]; itinerary: ItineraryItem[] }>('home', '/api/p/home', ['home', 'announcements', 'itinerary', 'destination']);
export const useItinerary = () => q<{ items: ItineraryItem[]; timezone: string }>('itinerary', '/api/p/itinerary', ['itinerary', 'destination', 'home']);
export const useTeams = () => q<{ revealed: boolean; teamRevealAt: string | null; teams: TeamCard[] }>('teams', '/api/p/teams', ['team', 'state']);
export const useReveal = (enabled = true) => q<{ revealed: boolean; teamRevealAt?: string; names?: string[]; teams?: TeamCard[] }>('reveal', '/api/p/reveal', ['state', 'team'], { enabled });
export const useTracker = () => q<{ teams: TrackerTeam[]; race: RacePublicState }>('tracker', '/api/p/tracker', ['tracker', 'race']);
export const useRace = () => q<RaceView>('race', '/api/p/race', ['race', 'team']);
export const useDestination = () => q<Destination>('destination', '/api/p/destination', ['destination']);
export interface PhoneDeck { enabled: boolean; open: boolean; opensAt: string | null; slides: ({ index: number; type: string } & Record<string, unknown>)[]; logoUrl?: string | null; trophyUrl?: string | null }
export const usePhoneDeck = () => q<PhoneDeck>('deck', '/api/p/presentation', ['state', 'presentation', 'gallery']);
export const useDrinks = () => q<DrinksView>('drinks', '/api/p/drinks', ['drinks', 'destination']);
export const useAnnouncements = () => q<{ announcements: Announcement[] }>('announcements', '/api/p/announcements', ['announcements', 'home']);
export const useGallery = () => q<{ enabled: boolean; items: GalleryItem[]; teams?: { id: string; name: string }[] }>('gallery', '/api/p/gallery', ['gallery']);
export const useResults = () => q<{ revealed: boolean; results?: ResultRow[]; prize?: { title: string; lines: string[]; footnote?: string }; trophyUrl?: string | null }>('results', '/api/p/results', ['results', 'state']);
