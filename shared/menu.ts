// Parses a pasted drinks menu. Pure, so it is unit tested and shared.
export interface ParsedCategory { name: string; items: { name: string; description: string | null }[] }

/** "## Category" (or "Category:") headings, then one drink per line as "Name | description" (also " — " / " – "). */
export function parseMenuText(text: string): { ok: true; categories: ParsedCategory[] } | { ok: false; error: string } {
  const cats: ParsedCategory[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const heading = line.match(/^#+\s*(.+)$/) ?? line.match(/^([^|]+):$/);
    if (heading) { cats.push({ name: heading[1].trim().slice(0, 60), items: [] }); continue; }
    if (!cats.length) return { ok: false, error: `Put a category heading (e.g. “## Cocktails”) before “${line.slice(0, 40)}”.` };
    const [name, ...rest] = line.split(/\s+[|—–]\s+/);
    if (name.trim().length > 80) return { ok: false, error: `Drink name too long (80 max): “${name.slice(0, 40)}…”` };
    const description = rest.join(', ').trim();
    cats[cats.length - 1].items.push({ name: name.trim(), description: description ? description.slice(0, 200) : null });
  }
  const categories = cats.filter((c) => c.items.length);
  if (!categories.length) return { ok: false, error: 'Nothing to import — add a category heading and at least one drink.' };
  return { ok: true, categories };
}
