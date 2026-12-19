import type { Fixture, GameState, TableRow } from './types';

export function emptyRow(clubId: number): TableRow {
  return { clubId, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0, form: [] };
}

export function buildTable(clubIds: number[], fixtures: Fixture[], nameOf: (id: number) => string): TableRow[] {
  const rows = new Map<number, TableRow>();
  for (const id of clubIds) rows.set(id, emptyRow(id));
  const played = fixtures.filter((f) => f.result).sort((a, b) => a.day - b.day);
  for (const f of played) {
    const r = f.result!;
    const h = rows.get(f.home) ?? rows.set(f.home, emptyRow(f.home)).get(f.home)!;
    const a = rows.get(f.away) ?? rows.set(f.away, emptyRow(f.away)).get(f.away)!;
    h.p++; a.p++;
    h.gf += r.hg; h.ga += r.ag; a.gf += r.ag; a.ga += r.hg;
    if (r.hg > r.ag) { h.w++; a.l++; h.pts += 3; h.form.push('W'); a.form.push('L'); }
    else if (r.hg < r.ag) { a.w++; h.l++; a.pts += 3; h.form.push('L'); a.form.push('W'); }
    else { h.d++; a.d++; h.pts++; a.pts++; h.form.push('D'); a.form.push('D'); }
  }
  const list = [...rows.values()];
  for (const r of list) r.form = r.form.slice(-5);
  list.sort((x, y) =>
    y.pts - x.pts ||
    (y.gf - y.ga) - (x.gf - x.ga) ||
    y.gf - x.gf ||
    y.w - x.w ||
    nameOf(x.clubId).localeCompare(nameOf(y.clubId)));
  return list;
}

/** Current league table for a tier, from this season's fixtures. */
export function leagueTable(state: GameState, tier: number): TableRow[] {
  const fx = state.fixtures.filter((f) => f.comp === 'league' && f.tier === tier);
  const ids = fx.length
    ? [...new Set(fx.flatMap((f) => [f.home, f.away]))]
    : state.leagues[tier].clubIds;
  return buildTable(ids, fx, (id) => state.clubs[id].name);
}

export function leaguePosition(state: GameState, clubId: number): number {
  const tier = state.clubs[clubId].tier;
  return leagueTable(state, tier).findIndex((r) => r.clubId === clubId) + 1;
}
