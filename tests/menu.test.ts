import { describe, expect, it } from 'vitest';
import { parseMenuText } from '../shared/menu';

describe('pasted drinks menu', () => {
  it('reads headings, names and descriptions', () => {
    const r = parseMenuText('## Cocktails\nFifth Avenue Vesper | Belvedere, Beefeater\n\nBeer:\nHeineken — Lager\nPeroni Red');
    expect(r).toEqual({ ok: true, categories: [
      { name: 'Cocktails', items: [{ name: 'Fifth Avenue Vesper', description: 'Belvedere, Beefeater' }] },
      { name: 'Beer', items: [{ name: 'Heineken', description: 'Lager' }, { name: 'Peroni Red', description: null }] },
    ] });
  });
  it('keeps hyphens and pipes-without-spaces inside names', () => {
    const r = parseMenuText('## Wine\nRougeot-Dupin | Chablis');
    expect(r.ok && r.categories[0].items[0]).toEqual({ name: 'Rougeot-Dupin', description: 'Chablis' });
  });
  it('needs a heading first and at least one drink', () => {
    expect(parseMenuText('Heineken').ok).toBe(false);
    expect(parseMenuText('## Empty').ok).toBe(false);
  });
});
