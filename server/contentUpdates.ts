// One-time content updates, applied on boot. Each runs once per event (recorded in the audit log) and
// never overwrites admin edits: the menu only fills an empty menu, and question edits only touch
// questions whose text still matches what was reviewed.
import { prisma } from './db';
import { audit } from './audit';
import { settingsOf, updateSettings } from './eventService';
import { parseMenuText } from '../shared/menu';
import { NO_FILTER_SLOTS, YACHT_ADDRESS } from './seedData';

/** Belasco first-drink shortlist, from the venue's Nov '26 drinks list (by the glass / pint / bottle only). */
export const BELASCO_FIRST_DRINK_MENU = `## Cocktails
Fifth Avenue Vesper | Belvedere, Beefeater, Italicus, Lillet, lemon bitters
The Tuscan, Dirty | Four Pillars Olive Leaf gin, Martini Bianco, brine
Pearl Street Gibson | Archie Rose Signature Dry gin, Martini Bianco, pickle brine
Uptown Lemon Drop | Absolut, St Germain, lemon, honey
Mulberry Manhattan | Buffalo Trace, Martini Rosso, fig, orange bitters
Midnight Roast | Wild Turkey Rye, coffee-infused Martini Rosso, Montenegro, Campari
Sicilian Spritz | Davo Plum Aperitivo, Apollon Blood Orange, prosecco
Park Avenue Sour | Bacardi Carta Blanca, Italicus, Averna, demerara, lemon
Fizz Disaronno | Disaronno, Beefeater gin, Green Chartreuse, lemon, soda
The Amalfi Snapper | Malfy gin, tomato, Worcestershire, horseradish, lemon, herbs

## Non-alcoholic cocktails
The Bowery | 0% cocktail: Earl Grey, lapsang, verjus, Lyre's Italian Orange & Aperitif
Melbourne Roast | 0% cocktail: Lyre's Dark Cane, cold-pressed coffee, demerara, cola

## Beer & cider
Stone & Wood Pacific Ale | Tap, pint
Hahn SuperDry | Tap lager, pint
Little Creatures Hazy IPA | Tap, pint
Heineken | Tap lager, pint
Peroni Red | Lager, bottle
Kirin Ichiban | Lager, bottle
La Sirène 'Praline' | Stout, can
Little Creatures Pipsqueak | Apple cider
Hahn SuperDry Mid | Mid-strength lager
James Boag's Premium Light | Light lager

## Non-alcoholic Beer
Heaps Normal Quiet XPA | 0.5% beer

## Sparkling
Dal Zotto Pucino Prosecco | King Valley, VIC
Moët & Chandon Brut Impérial | Champagne, France

## White wine
Leeuwin Estate Siblings Sauvignon Blanc | Margaret River, WA
Gigi by Bandini Pinot Grigio | Friuli, Italy
Monte Tondo Soave Classico | Soave, Italy
In Dreams Chardonnay | Yarra Valley, VIC
Rougeot-Dupin Chablis | Burgundy, France

## Rosé
Shadowfax Rosé | Werribee, VIC
Whispering Angel | Provence, France

## Red wine
Silent Noise Uva di Troia | Riverland, SA, served chilled
Brokenwood Pinot Noir | Beechworth, VIC
Fallen Giants Shiraz | Grampians, VIC
Paolo Scavino Rosso | Nebbiolo blend, Piedmont, Italy
Kendall-Jackson Cabernet Sauvignon | Napa Valley, USA
`;

/** NO FILTER review agreed with Brendan on 7 Dec 2026. */
export const QUESTION_REVIEW = {
  approve: [
    "Who looks like they'd have the worst dating history?",
    "Who looks like they earn the most money?",
    "Who looks like they'd be the biggest tightarse?",
    "Who looks like they'd spend their entire pay in one weekend?",
    "Who looks like they'd be the biggest flirt?",
    "Who looks like they'd exaggerate their achievements on a first date?",
    "Who looks like they'd be the most likely to embarrass their kids?",
  ],
  reword: [
    ["Who looks like they'd still live with their parents?", "Who looks like they'd still get their mum to do their washing?"],
    ["Who looks like they'd need the most attention in a relationship?", "Who looks like they'd need the most attention?"],
  ] as [string, string][],
  drop: [
    "Who looks like they'd be the most likely to marry someone for their money?",
    "If you had to go on a date with one person from this group, who would you choose and why?",
    "Who looks like they'd be the most likely to have a secret OnlyFans account?",
    "Who looks like they'd be the most likely to lie about their age?",
    "Who looks like they'd be the most likely to have a midlife crisis?",
    "If you had to guess, which two people in this group annoy each other the most?",
  ],
};

type Update = { key: string; run: (eventId: string) => Promise<Record<string, unknown> | null> };

const UPDATES: Update[] = [
  {
    key: 'belasco-menu-2026-12',
    async run(eventId) {
      if (await prisma.drinkMenuItem.count({ where: { eventId } })) return null; // admins already entered a menu
      const parsed = parseMenuText(BELASCO_FIRST_DRINK_MENU);
      if (!parsed.ok) throw new Error(parsed.error);
      await prisma.$transaction(async (tx) => {
        await tx.drinkCategory.deleteMany({ where: { eventId } }); // empty categories only (no items exist)
        let sort = 0;
        for (const c of parsed.categories) {
          const cat = await tx.drinkCategory.create({ data: { eventId, name: c.name, sortOrder: ++sort } });
          await tx.drinkMenuItem.createMany({ data: c.items.map((it, i) => ({ eventId, categoryId: cat.id, name: it.name, description: it.description, available: true, sortOrder: i + 1 })) });
        }
      });
      return { categories: parsed.categories.length, items: parsed.categories.reduce((n, c) => n + c.items.length, 0) };
    },
  },
  {
    key: 'no-filter-review-2026-12',
    async run(eventId) {
      const r = QUESTION_REVIEW;
      const approved = await prisma.question.updateMany({ where: { eventId, text: { in: r.approve } }, data: { active: true, approved: true } });
      let reworded = 0;
      for (const [from, to] of r.reword) {
        reworded += (await prisma.question.updateMany({ where: { eventId, text: from }, data: { text: to, active: true, flagged: false, flagReason: null, approved: false } })).count;
      }
      const dropped = await prisma.question.updateMany({ where: { eventId, text: { in: r.drop } }, data: { active: false, approved: false, replaceable: false } });
      return { approved: approved.count, reworded, dropped: dropped.count };
    },
  },
  {
    key: 'belasco-menu-order-2026-12',
    async run(eventId) {
      // Non-alcoholic (0% cocktails + Heaps Normal) sits straight under Cocktails.
      const cats = await prisma.drinkCategory.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' } });
      const cocktails = cats.find((c) => c.name.toLowerCase() === 'cocktails');
      const na = cats.find((c) => c.name.toLowerCase() === 'non-alcoholic');
      if (!cocktails || !na) return null;
      const order = cats.filter((c) => c.id !== na.id);
      order.splice(order.indexOf(cocktails) + 1, 0, na);
      await prisma.$transaction(order.map((c, i) => prisma.drinkCategory.update({ where: { id: c.id }, data: { sortOrder: i + 1 } })));
      return { order: order.map((c) => c.name) };
    },
  },
  {
    // v2: v1 skipped the live event because its section had been renamed in Admin ("Non-alcoholic Cocktails").
    // Finds Heaps Normal wherever it is and keeps admins' section names.
    key: 'belasco-menu-na-beer-v2-2026-12',
    async run(eventId) {
      const cats = await prisma.drinkCategory.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' }, include: { items: true } });
      const from = cats.find((c) => c.items.some((i) => /heaps normal/i.test(i.name)));
      const heaps = from?.items.find((i) => /heaps normal/i.test(i.name));
      const beer = cats.find((c) => c.name.trim().toLowerCase() === 'beer & cider');
      if (from && /^non-alcoholic beer$/i.test(from.name.trim())) {
        // Already moved (v1 ran here): just match the capitalisation Brendan chose on the live menu.
        const renames: [string, string][] = [['non-alcoholic beer', 'Non-alcoholic Beer'], ['non-alcoholic cocktails', 'Non-alcoholic Cocktails']];
        let renamed = 0;
        for (const [lower, name] of renames) {
          const c = cats.find((x) => x.name.trim().toLowerCase() === lower && x.name !== name);
          if (c) { await prisma.drinkCategory.update({ where: { id: c.id }, data: { name } }); renamed++; }
        }
        return renamed ? { renamed } : null;
      }
      if (!from || !heaps || !beer) return null;
      await prisma.$transaction(async (tx) => {
        const naBeer = cats.find((c) => /^non-alcoholic beer$/i.test(c.name.trim())) ?? (await tx.drinkCategory.create({ data: { eventId, name: 'Non-alcoholic Beer', sortOrder: 0 } }));
        await tx.drinkMenuItem.update({ where: { id: heaps.id }, data: { categoryId: naBeer.id, sortOrder: 1 } });
        if (from.name.trim().toLowerCase() === 'non-alcoholic') await tx.drinkCategory.update({ where: { id: from.id }, data: { name: 'Non-alcoholic cocktails' } });
        const order = cats.map((c) => c.id).filter((id) => id !== naBeer.id);
        order.splice(order.indexOf(beer.id) + 1, 0, naBeer.id);
        for (const [i, id] of order.entries()) await tx.drinkCategory.update({ where: { id }, data: { sortOrder: i + 1 } });
      });
      const after = await prisma.drinkCategory.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' }, include: { _count: { select: { items: true } } } });
      return { order: after.map((c) => `${c.name} (${c._count.items})`) };
    },
  },
  {
    // Dry run 10 Dec: Recreate the Campaign doesn't need the Instagram link — just the screenshot + recreation.
    key: 'campaign-no-link-2026-12',
    async run(eventId) {
      const c = await prisma.challenge.findFirst({ where: { eventId, code: 'M03' } });
      const slots = (c?.slots ?? []) as { key: string }[];
      if (!c || !slots.some((x) => x.key === 'instagram_url')) return null;
      const left = slots.filter((x) => x.key !== 'instagram_url');
      const requirements = ((c.requirements ?? []) as string[]).filter((r) => !/link to the original/i.test(r));
      await prisma.challenge.update({
        where: { id: c.id },
        data: { slots: left as never, requirements: requirements as never, submissionLabel: c.submissionLabel === 'Link + 2 photos' ? '2 photos' : c.submissionLabel },
      });
      return { slots: left.map((x) => x.key), requirements: requirements.length };
    },
  },
  {
    // Dry run 10 Dec: no in-between (transition) rounds — the next challenge starts as soon as a round ends.
    key: 'no-transition-2026-12',
    async run(eventId) {
      const e = await prisma.event.findUniqueOrThrow({ where: { id: eventId } });
      const was = settingsOf(e).race.transitionMinutes;
      if (!was) return null;
      await updateSettings(eventId, { race: { transitionMinutes: 0 } });
      return { transitionMinutes: { from: was, to: 0 } };
    },
  },
  {
    // Dry run 10 Dec: NO FILTER takes a separate video for each question instead of one long video.
    key: 'no-filter-video-per-question-2026-12',
    async run(eventId) {
      const c = await prisma.challenge.findFirst({ where: { eventId, code: 'M04' } });
      const slots = (c?.slots ?? []) as { key: string }[];
      if (!c || slots.some((x) => /^q\d$/.test(x.key))) return null;
      const requirements = ((c.requirements ?? []) as string[]).map((r) => (/one continuous video/i.test(r) ? 'Film each answer as its own short video — one upload per question.' : r));
      await prisma.challenge.update({ where: { id: c.id }, data: { slots: NO_FILTER_SLOTS as never, requirements: requirements as never, submissionLabel: c.submissionLabel === 'Video' ? 'Videos' : c.submissionLabel } });
      return { slots: NO_FILTER_SLOTS.map((x) => x.key) };
    },
  },
  {
    // Dry run 10 Dec: one race clock for all challenges, counting down to 12:30pm (no per-challenge limit).
    // Pins the value on the event. (The default settings also carry finishBy '12:30', so events without their own value already use it.)
    // Never written while a race is running — that event retries on the next boot.
    key: 'race-finish-by-1230-2026-12',
    async run(eventId) {
      const race = await prisma.raceState.findUnique({ where: { eventId } });
      if (race && (race.status === 'ACTIVE' || race.status === 'PAUSED')) throw new Error('race running — will retry on next boot');
      const e = await prisma.event.findUniqueOrThrow({ where: { id: eventId } });
      if (settingsOf(e).race.finishBy) return null;
      await updateSettings(eventId, { race: { finishBy: '12:30' } });
      return { finishBy: '12:30' };
    },
  },
  {
    // Yacht boarding address confirmed by Brendan from the booking (10 Dec): 88 NewQuay Promenade, Docklands.
    // Updates every itinerary item at the Queen Royal (or still on the old Harbour Esplanade address).
    key: 'yacht-address-88-newquay-2026-12',
    async run(eventId) {
      const items = await prisma.itineraryItem.findMany({ where: { eventId, OR: [{ locationName: { contains: 'Queen Royal', mode: 'insensitive' } }, { address: { contains: 'Harbour Esplanade', mode: 'insensitive' } }] } });
      const todo = items.filter((i) => i.address !== YACHT_ADDRESS);
      if (!todo.length) return null;
      const directionsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(YACHT_ADDRESS)}`;
      await prisma.itineraryItem.updateMany({ where: { id: { in: todo.map((i) => i.id) } }, data: { address: YACHT_ADDRESS, directionsUrl } });
      return { items: todo.map((i) => `${i.title} (was: ${i.address ?? 'no address'})`) };
    },
  },
];

export async function applyContentUpdates() {
  const events = await prisma.event.findMany({ select: { id: true, slug: true } });
  for (const u of UPDATES) {
    for (const e of events) {
      const done = await prisma.auditLog.findFirst({ where: { eventId: e.id, action: 'content.update', entityId: u.key } });
      if (done) continue;
      try {
        const result = await u.run(e.id);
        await audit(null, e.id, 'content.update', 'ContentUpdate', u.key, result ?? { skipped: 'already had content' });
        console.log(`[content] ${u.key} → ${e.slug}: ${JSON.stringify(result ?? { skipped: true })}`);
      } catch (err) {
        console.error(`[content] ${u.key} failed for ${e.slug}`, err);
      }
    }
  }
}
