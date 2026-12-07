// Seed content for WNDRR XMAS '26. Everything here is provisional and editable in the admin
// dashboard — this file is only used to create the event the first time.
import type { EventSettings, SecretDestination, SubmissionSlot } from '../shared/types';

/** Melbourne is on AEDT (UTC+11) on 11 December 2026. */
export const mel = (hhmm: string, date = '2026-12-11') => new Date(`${date}T${hhmm}:00+11:00`);
const maps = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

export const EVENT_SLUG = 'xmas-26';
export const EVENT_NAME = "WNDRR XMAS '26";
export const EVENT_STARTS_AT = mel('10:30');

export const DEFAULT_SETTINGS: EventSettings = {
  headlineLines: ['WNDRR.', "XMAS '26"],
  dateLine: '11.12.26 — MELBOURNE',
  tagline: 'One crew. Three teams. One champion.',
  intro: 'An Amazing Race through the CBD, a secret long lunch, and a sunset on the water aboard the Queen Royal.',
  meetingLocation: {
    name: 'WNDRR HQ',
    address: '115A Ferrars Street\nSouthbank VIC 3006\nAustralia',
    directionsUrl: maps('115A Ferrars Street, Southbank VIC 3006'),
  },
  reminders: [
    { label: 'Arrival', value: '10:30am sharp at WNDRR HQ.' },
    { label: 'Dress code', value: 'Smart casual.' },
    { label: 'Phone', value: 'Fully charged for the Amazing Race.' },
    { label: 'Bring', value: 'Photo ID.' },
  ],
  dressCode: 'Smart casual',
  prize: {
    title: 'THE WNDRR CUP.',
    lines: ['ONE FULL PAID DAY OFF.', 'FOR EVERY MEMBER OF THE WINNING TEAM.', 'NO WORK. NO EMAILS. NO SLACK.'],
    footnote: 'An extra paid day off on top of annual leave, dates mutually agreed. One winning team. No individual prizes.',
  },
  branding: { logoMediaId: null, heroMediaId: null, trophyMediaId: null },
  features: {
    drinks: true,
    gallery: true,
    announcements: true,
    autoUnlockDestinationOnRaceEnd: true,
    allowLateSubmissions: true,
    galleryShowChallengeMediaFromStage: 'LUNCH_PRESENTATION',
  },
  race: {
    rounds: 4,
    challengeMinutes: 15,
    transitionMinutes: 5,
    uploadGraceMinutes: 3,
    warningMinutes: 2,
    scheduledStartLabel: '11:00am',
  },
  questions: {
    perCategory: { CHEEKY: 2, PERSONALITY: 2, CREATIVE: 1 },
    replacementBuffer: 6,
    maxReplacementsPerTeam: 3,
  },
  scoring: { tiebreakers: ['total', 'main', 'criterion:quality', 'criterion:creativity', 'criterion:humour'] },
  drinks: {
    ordersLocked: false,
    intro: 'WNDRR is shouting. Pick your first drink and it will be waiting at the bar.',
  },
  access: { nameLogin: true, code: 'XMAS26' },
  readiness: {},
};

export const DEFAULT_SECRET: SecretDestination = {
  headline: 'MISSION COMPLETE.',
  subheadline: 'SECRET DESTINATION UNLOCKED.',
  message: "You've earned yourself a drink.",
  name: 'BELASCO.',
  subtitle: 'UPSTAIRS AT W MELBOURNE.',
  address: 'W Melbourne, 408 Flinders Lane\nMelbourne VIC 3000',
  directionsUrl: maps('W Melbourne, 408 Flinders Lane, Melbourne VIC 3000'),
  drinksInfo: 'Pre-lunch drinks from 12:30pm (subject to venue confirmation).',
  lunchTime: 'Lunch commences at 1:30pm.',
  photoMediaId: null,
  verified: false,
};

export const TEAMS = [
  { slug: 'halo', name: 'HALO', color: '#D4B98B', tagline: 'Angels with a competitive streak.', members: ['Steve', 'Shez', 'Max', 'Chase', 'Guy'] },
  { slug: 'pablo', name: 'PABLO', color: '#6B7F99', tagline: 'Every masterpiece starts somewhere.', members: ['Gus', 'Ronnit', 'Til', 'Kep', 'Roman'] },
  { slug: 'reaper', name: 'REAPER', color: '#8E2A2E', tagline: 'Here to collect.', members: ['Jake', 'Mark', 'Luca', 'Amber', 'Ange'] },
];

interface ItinSeed {
  time?: string;
  end?: string;
  timeLabel?: string;
  title: string;
  description?: string;
  locationName?: string;
  address?: string;
  directionsUrl?: string;
  isSecret?: boolean;
  provisional?: boolean;
}

const HQ = { locationName: 'WNDRR HQ', address: '115A Ferrars Street, Southbank VIC 3006', directionsUrl: maps('115A Ferrars Street, Southbank VIC 3006') };
const YACHT = { locationName: 'Queen Royal Yacht Charter', address: '131 Harbour Esplanade, Docklands VIC', directionsUrl: maps('131 Harbour Esplanade, Docklands VIC') };
const SECRET = { locationName: 'Belasco — upstairs at W Melbourne', address: '408 Flinders Lane, Melbourne VIC 3000', directionsUrl: DEFAULT_SECRET.directionsUrl, isSecret: true };

export const ITINERARY: ItinSeed[] = [
  { time: '10:30', title: 'Meet at WNDRR HQ', description: '10:30am sharp. Phones charged.', ...HQ },
  { time: '10:45', title: 'Team reveal', description: 'Three teams. Revealed live.', ...HQ },
  { time: '10:47', title: 'Teams nominate captains', ...HQ },
  { time: '10:50', title: 'Team selfies', description: 'Challenge 00 — your official team photo.', ...HQ },
  { time: '10:55', title: 'Amazing Race briefing', ...HQ },
  { time: '11:00', title: 'Depart WNDRR HQ', description: 'The race begins.', ...HQ, provisional: true },
  { time: '11:20', title: 'Challenge round 1', description: 'Melbourne CBD', provisional: true },
  { time: '11:40', title: 'Challenge round 2', description: 'Melbourne CBD', provisional: true },
  { time: '12:00', title: 'Challenge round 3', description: 'Melbourne CBD', provisional: true },
  { time: '12:20', title: 'Challenge round 4', description: 'Melbourne CBD', provisional: true },
  { time: '12:40', title: 'Amazing Race concludes', description: 'Secret destination unlocks.', provisional: true },
  { time: '12:45', end: '13:00', title: 'Pre-lunch drinks', description: 'Expected from 12:30pm onwards, subject to venue confirmation.', ...SECRET, provisional: true },
  { time: '13:30', title: 'Lunch', ...SECRET },
  { timeLabel: 'During lunch', title: 'Challenge presentations and winner reveal', description: 'The WNDRR Cup is awarded.', ...SECRET },
  { time: '15:55', title: 'Depart for yacht', ...YACHT },
  { time: '16:25', title: 'Yacht boarding', description: 'Boarding is five minutes before departure.', ...YACHT },
  { time: '16:30', title: 'Queen Royal yacht cruise and DJ', ...YACHT },
];

export interface ChallengeSeed {
  kind: 'SELFIE' | 'MAIN' | 'BONUS';
  code: string;
  title: string;
  tagline?: string;
  description?: string;
  instructions: string;
  requirements: string[];
  hints?: string[];
  slots: SubmissionSlot[];
  points: number;
  scoring: 'NONE' | 'JUDGED' | 'FIXED' | 'STREET_SMART';
  submissionLabel: string;
  requiresConsent?: boolean;
  consentText?: string;
  referenceLabel?: string;
  externalLink?: string;
  externalLinkLabel?: string;
}

const photo = (label = 'Team photo', help?: string): SubmissionSlot => ({ key: 'photo', label, kind: 'image', required: true, help });
const video = (label = 'Video', help?: string): SubmissionSlot => ({ key: 'video', label, kind: 'video', required: true, help });
const PUBLIC_CONSENT = 'I confirm everyone featured agreed to be photographed/filmed and to have it shown at the private WNDRR Christmas party.';

export const CHALLENGES: ChallengeSeed[] = [
  {
    kind: 'SELFIE', code: 'S00', title: 'Team Selfie', tagline: 'Challenge 00',
    description: 'Your official team photo for the day.',
    instructions: 'Take a team selfie with all five team members visible.\n\nThe captain uploads the photo. It becomes your official team profile picture throughout the app.',
    requirements: ['All five team members visible.', 'Captain uploads the photo.', 'No points — but you can’t race without it.'],
    slots: [photo('Team selfie')], points: 0, scoring: 'NONE', submissionLabel: 'Photo',
  },
  {
    kind: 'MAIN', code: 'M01', title: 'WNDRR in the Wild', tagline: 'Main Challenge 01',
    description: 'Find WNDRR stocked in a CBD store.',
    instructions: 'Find WNDRR stocked in a retail store somewhere in Melbourne CBD and take a creative team photo featuring the product.',
    requirements: [
      'Find an identifiable WNDRR product in a retail store.',
      'Take a new team photo during the challenge.',
      'All five team members should be visible.',
      'Respect retail staff and photography policies.',
      'Upload the photo through the app.',
    ],
    slots: [photo('Team photo with the product')], points: 100, scoring: 'JUDGED', submissionLabel: 'Photo',
  },
  {
    kind: 'MAIN', code: 'M02', title: 'Photo Booth', tagline: 'Main Challenge 02',
    description: 'Squeeze the whole team into a photo booth.',
    instructions: 'Find a photo booth in Melbourne CBD and squeeze your entire team inside.\n\nEvery team member must be visible.\n\nGet creative and make it memorable.',
    requirements: [
      'Use a genuine photo booth.',
      'Include all five team members.',
      'Upload the resulting photo or photo strip.',
      'Respect venue rules and other customers.',
    ],
    hints: [],
    slots: [photo('Photo or photo strip')], points: 100, scoring: 'JUDGED', submissionLabel: 'Photo or photo strip',
  },
  {
    kind: 'MAIN', code: 'M03', title: 'Recreate the Campaign', tagline: 'Main Challenge 03',
    description: 'Recreate an @wndrr campaign post.',
    instructions: 'Head to the official @wndrr Instagram page and find a campaign post to recreate with your team.\n\nMatch the poses, facial expressions, positioning and overall vibe of the original image as closely as possible.\n\nGet creative with your surroundings and available props.\n\nFind it. Recreate it. Make it your own.',
    requirements: [
      'Submit a link to the original @wndrr Instagram post.',
      'Upload a screenshot of the original campaign image (for carousels or reels, the exact image or frame).',
      'Upload your team’s recreated photo, taken during the challenge.',
      'All five team members must participate.',
    ],
    slots: [
      { key: 'instagram_url', label: 'Link to the original @wndrr post', kind: 'url', required: true, validate: 'instagram', help: 'Paste the instagram.com/p/… or /reel/… link' },
      { key: 'original', label: 'Screenshot of the original', kind: 'image', required: true },
      { key: 'recreation', label: 'Your recreation', kind: 'image', required: true },
    ],
    points: 100, scoring: 'JUDGED', submissionLabel: 'Link + 2 photos',
    externalLink: 'https://www.instagram.com/wndrr/', externalLinkLabel: 'Explore @wndrr',
  },
  {
    kind: 'MAIN', code: 'M04', title: 'NO FILTER', tagline: 'Main Challenge 04 — First Impressions',
    description: 'A stranger. Five questions. Zero filter.',
    instructions: 'Find a willing stranger in Melbourne CBD and offer them $20 to answer five randomly assigned questions about your team, based purely on their first impressions.\n\nEvery team member must ask one question.\n\nCapture their answers, explanations and your team’s reactions.',
    requirements: [
      'Interviewee must be aged 18 or over.',
      'Explain the activity before filming.',
      'Get clear consent to record and to play it at the private WNDRR Christmas party.',
      'Offer $20 for participating — and pay it regardless of their answers.',
      'Don’t pressure anyone. Respect anyone who declines.',
      'Every team member asks one question.',
      'One continuous video where practical — aim for 90–120 seconds.',
      'Skip or replace any question you or the interviewee are uncomfortable with — no penalty.',
    ],
    slots: [video('Interview video', 'Aim for 90–120 seconds')], points: 100, scoring: 'JUDGED', submissionLabel: 'Video',
    requiresConsent: true,
    consentText: 'The interviewee is 18+, was told what this is for, and gave clear consent to be recorded and shown at the private WNDRR Christmas party. They were paid the agreed $20.',
  },
  {
    kind: 'BONUS', code: 'B01', title: 'ABBEY ROAD', tagline: 'The Beatles — Melbourne Edition.',
    description: 'Recreate the iconic album cover.',
    instructions: 'Recreate the iconic Beatles Abbey Road album cover somewhere in Melbourne CBD.\n\nMatch the walking poses, formation, spacing and camera angle as closely as possible.',
    requirements: [
      'Four team members recreate The Beatles.',
      'The fifth team member is the photographer.',
      'Use a safe pedestrian crossing or pedestrian-only area.',
      'Do not obstruct traffic or stop in an active roadway to stage the photo.',
    ],
    slots: [photo('Your recreation')], points: 10, scoring: 'FIXED', submissionLabel: 'Photo',
    referenceLabel: 'The original',
  },
  {
    kind: 'BONUS', code: 'B02', title: 'STREET SMART', tagline: 'Up to 10 points.',
    description: 'Find a street sign with as many letters from WNDRR as possible.',
    instructions: 'Find a street sign in Melbourne CBD containing as many letters from WNDRR as possible.\n\nThe more matching letters you find, the more points you earn.\n\n1 letter = 2 pts · 2 = 4 · 3 = 6 · 4 = 8 · 5 = 10.',
    requirements: [
      'Must be a genuine street name sign.',
      'All matching letters must appear on the same sign.',
      'Letters can appear in any order.',
      'Two separate Rs are required for full points.',
      'Generic words like Street, Road, Lane and Avenue don’t count.',
      'Only your best approved sign counts — you can improve it before the deadline.',
    ],
    slots: [
      photo('Photo of the street sign'),
      { key: 'street_name', label: 'Street name (as written on the sign)', kind: 'text', required: true },
    ],
    points: 10, scoring: 'STREET_SMART', submissionLabel: 'Photo + street name',
  },
  {
    kind: 'BONUS', code: 'B03', title: 'TRAM SPOTTING', tagline: '5 points.',
    description: 'A creative team photo with an iconic Melbourne tram.',
    instructions: 'Take a creative team photo featuring one of Melbourne’s iconic trams.',
    requirements: [
      'A genuine Melbourne tram must be clearly visible.',
      'Include all five team members in the photo.',
      'Take the photo from a safe location.',
      'Do not obstruct tram tracks, roads, platforms or passengers.',
    ],
    slots: [photo()], points: 5, scoring: 'FIXED', submissionLabel: 'Photo',
  },
  {
    kind: 'BONUS', code: 'B04', title: 'SPOTTED IN WNDRR', tagline: 'A real customer. Out in the wild.',
    description: 'Find a member of the public wearing WNDRR.',
    instructions: 'Find a random member of the public wearing WNDRR somewhere in Melbourne CBD and get a photo with them.\n\nA real customer. Out in the wild.',
    requirements: [
      'Must be a genuine member of the public already wearing WNDRR.',
      'No friends, family or WNDRR employees.',
      'Get their permission to take the photo and show it at the private event.',
      'The WNDRR product must be clearly identifiable.',
      'At least one team member must appear with them.',
      'Can’t reuse your WNDRR in the Wild photo.',
    ],
    slots: [photo('Photo with the WNDRR wearer')], points: 20, scoring: 'FIXED', submissionLabel: 'Photo',
    requiresConsent: true, consentText: PUBLIC_CONSENT,
  },
  {
    kind: 'BONUS', code: 'B05', title: 'TEAM IDENTITY', tagline: 'HALO. PABLO. REAPER.',
    description: 'Find something that represents your team name.',
    instructions: 'Find something in Melbourne CBD that represents your team name.\n\nGet creative and show us why it represents your team.',
    requirements: [
      'A genuine object, sign, artwork, display or location representing your team name.',
      'At least one team member in the photo.',
      'Explain the connection to your team.',
      'The connection must be reasonably identifiable.',
      'Don’t create or digitally manipulate the object just for the challenge.',
    ],
    slots: [photo(), { key: 'explanation', label: 'Why does this represent your team?', kind: 'text', required: true, multiline: true }],
    points: 10, scoring: 'FIXED', submissionLabel: 'Photo + explanation',
  },
  {
    kind: 'BONUS', code: 'B06', title: 'BUSKER TAKEOVER', tagline: 'Get involved!',
    description: 'Join a street performer’s act.',
    instructions: 'Find a Melbourne street performer and join their performance.\n\nSinging, dancing, playing an instrument or being their backup dancers — get involved!',
    requirements: [
      'Must be a genuine street performer.',
      'At least three team members must participate.',
      'Get the performer’s permission before joining and recording.',
      'Record at least 15 seconds of video.',
      'Respect the performer, their equipment and their audience.',
      'Get permission to play the footage at the private Christmas party.',
    ],
    slots: [video('Performance video', 'Minimum 15 seconds')], points: 20, scoring: 'FIXED', submissionLabel: 'Video',
    requiresConsent: true, consentText: 'The performer gave permission for us to join, record, and show the footage at the private WNDRR Christmas party.',
  },
  {
    kind: 'BONUS', code: 'B07', title: 'MANNEQUIN MADNESS', tagline: '10 points.',
    description: 'Recreate the poses in a shop window.',
    instructions: 'Find a retail shop window featuring mannequins and recreate their poses as accurately as possible.',
    requirements: [
      'At least two team members replicate mannequin poses.',
      'Mannequins and team members visible in the same photo.',
      'Match body positions and expressions where applicable.',
      'Respect the retailer and its customers.',
      'Don’t touch or move shop displays without permission.',
    ],
    slots: [photo()], points: 10, scoring: 'FIXED', submissionLabel: 'Photo',
  },
  {
    kind: 'BONUS', code: 'B08', title: 'THE TOURIST TRAP', tagline: 'Honorary WNDRR members.',
    description: 'Three strangers. One epic group selfie.',
    instructions: 'Recruit three random strangers to become honorary members of your WNDRR team for one epic group selfie.',
    requirements: [
      'All five team members visible.',
      'Three willing adult strangers join the photo — eight people in total.',
      'No friends, family or WNDRR employees.',
      'Everyone consents to the photo and its use at the private event.',
    ],
    slots: [photo('Group selfie')], points: 20, scoring: 'FIXED', submissionLabel: 'Photo',
    requiresConsent: true, consentText: PUBLIC_CONSENT,
  },
];

/** Round → team slug → main challenge code. */
export const ROTATION: Record<number, Record<string, string>> = {
  1: { halo: 'M01', pablo: 'M02', reaper: 'M03' },
  2: { halo: 'M02', pablo: 'M03', reaper: 'M04' },
  3: { halo: 'M03', pablo: 'M04', reaper: 'M01' },
  4: { halo: 'M04', pablo: 'M01', reaper: 'M02' },
};

export const CRITERIA = [
  { key: 'quality', label: 'Quality & Accuracy', maxPoints: 40 },
  { key: 'creativity', label: 'Creativity', maxPoints: 30 },
  { key: 'humour', label: 'Humour', maxPoints: 30 },
];

type Cat = 'CHEEKY' | 'PERSONALITY' | 'CREATIVE';
const C: Cat = 'CHEEKY', P: Cat = 'PERSONALITY', G: Cat = 'CREATIVE';

/** [text, category, flagReason?] — flagged questions start disabled until explicitly approved. */
export const QUESTIONS: [string, Cat, string?][] = [
  ["Who looks like they'd have the worst dating history?", C, 'Dating'],
  ["Who looks like they'd be the first to get kicked out of a nightclub?", C],
  ["Who looks like they'd survive the longest on a deserted island?", P],
  ["Who looks like they earn the most money?", C, 'Personal finances'],
  ["Who looks like they'd be the worst person to go on holiday with?", P],
  ["Who looks like they'd still live with their parents?", C, 'Personal circumstances'],
  ["Who looks like they'd be the biggest liability on a night out?", C],
  ["Who would you choose to represent Australia at the Olympics, and in what sport?", G],
  ["What do you think this group does for a living?", G],
  ["If this group was a band, what would you call it?", G],
  ["Who looks like they'd be the biggest tightarse?", C, 'Personal finances'],
  ["Who looks like they'd be the most high-maintenance?", C],
  ["Who looks like they'd be the most likely to call in sick with a hangover?", C],
  ["Who looks like they'd become a reality TV star, and on which show?", C],
  ["Who looks like they'd spend their entire pay in one weekend?", C, 'Personal finances'],
  ["Who looks like they'd be the biggest drama queen?", P],
  ["Who looks like they'd be the worst boss?", P],
  ["Who looks like they'd spend the longest getting ready in the morning?", P],
  ["Who looks like they'd have the worst taste in music?", P],
  ["Who looks like they'd be the most likely to Google themselves?", P],
  ["Who looks like they'd be the biggest flirt?", C, 'Dating'],
  ["Who looks like they'd be the worst driver?", P],
  ["Who looks like they'd be the most likely to marry someone for their money?", C, 'Dating / finances'],
  ["Who looks like they'd have the most embarrassing Instagram history?", C],
  ["Who looks like they'd be the first to fall asleep at a party?", P],
  ["Who looks like they'd be the most likely to start an argument over something ridiculous?", P],
  ["Who looks like they'd be the most likely to cry watching a romantic comedy?", P],
  ["Who looks like they'd be the worst at keeping a secret?", P],
  ["Who looks like they'd be the most likely to become famous, and for what?", P],
  ["If you had to go on a date with one person from this group, who would you choose and why?", G, 'Dating'],
  ["Who looks like they'd be the most likely to have a secret OnlyFans account?", C, 'Sexual content'],
  ["Who looks like they'd exaggerate their achievements on a first date?", C, 'Dating'],
  ["Who looks like they'd be the first to crack under police questioning?", C],
  ["Who looks like they'd have the biggest ego?", P],
  ["Who looks like they'd be the most likely to get a ridiculous tattoo?", C],
  ["Who looks like they'd be the first to complain at a restaurant?", P],
  ["Who looks like they'd have the most embarrassing Spotify Wrapped?", P],
  ["Who looks like they'd be the most likely to accidentally send a text to the wrong person?", P],
  ["Who looks like they'd need the most attention in a relationship?", C, 'Relationships'],
  ["Who looks like they'd be the most likely to get scammed online?", P],
  ["Who looks like they'd be the most useless at assembling IKEA furniture?", P],
  ["Who looks like they'd be the most likely to lie about their age?", C, 'Age'],
  ["Who looks like they'd be the biggest gossip?", P],
  ["Who looks like they'd take the most selfies on holiday?", P],
  ["Who looks like they'd be the most likely to turn up to their own wedding late?", P],
  ["Who looks like they'd be the first to lose their passport overseas?", P],
  ["Who looks like they'd be the most likely to have a midlife crisis?", C, 'Age / personal circumstances'],
  ["Who looks like they'd be the most competitive over absolutely nothing?", P],
  ["Who looks like they'd be the most likely to get rejected from a nightclub?", C],
  ["Who looks like they'd be the most likely to fake an injury to get out of doing something?", P],
  ["Who looks like they'd be the most likely to cry after losing a game of Monopoly?", P],
  ["Who looks like they'd be the most likely to have a ridiculous nickname, and what would it be?", G],
  ["Who looks like they'd be the most likely to become a professional influencer?", P],
  ["Who looks like they'd be the most likely to order chicken nuggets at a fancy restaurant?", P],
  ["Who looks like they'd be the most likely to embarrass their kids?", C, 'Family circumstances'],
  ["If you had to give each person a job in a circus, what would they be?", G],
  ["If this group starred in a reality TV show, what would it be called?", G],
  ["If you had to guess, which two people in this group annoy each other the most?", G, 'Workplace relationships'],
  ["If this group was a family, who would play each family member?", G],
  ["If you had to roast one person in this group based purely on their outfit, what would you say?", G],
];

/** Example categories only — the real menu comes from the venue. No items are seeded. */
export const DRINK_CATEGORIES = ['Cocktails', 'Beer', 'White wine', 'Red wine', 'Sparkling wine', 'Non-alcoholic'];

export const READINESS_ITEMS: { key: string; label: string; auto?: string }[] = [
  { key: 'names', label: 'Final participant name spellings and team allocations' },
  { key: 'logo', label: 'Approved WNDRR logo assets', auto: 'logo' },
  { key: 'hero', label: 'Verified Queen Royal yacht photograph (homepage hero)', auto: 'hero' },
  { key: 'trophy', label: 'Photo of the actual WNDRR Cup trophy', auto: 'trophy' },
  { key: 'abbey', label: 'Approved Abbey Road reference image', auto: 'abbey' },
  { key: 'venue', label: 'Belasco address and directions link verified', auto: 'venue' },
  { key: 'earlybar', label: 'Early bar access confirmed with Belasco (12:30pm)' },
  { key: 'preorder', label: 'Drinks pre-ordering confirmed with the venue' },
  { key: 'menu', label: 'Actual Belasco drinks menu entered', auto: 'menu' },
  { key: 'booths', label: 'CBD photo booth locations verified (optional hints)' },
  { key: 'timings', label: 'Final race timings confirmed' },
  { key: 'weights', label: 'Final judging criteria and weightings' },
  { key: 'tiebreak', label: 'Final tiebreaker rules' },
  { key: 'questions', label: 'NO FILTER question bank reviewed and approved', auto: 'questions' },
  { key: 'storage', label: 'Media storage configured and persisting across redeploys', auto: 'storage' },
  { key: 'invites', label: 'Invitation links sent to all 15 participants' },
  { key: 'rehearsal', label: 'Full dress rehearsal completed on a test event' },
];
