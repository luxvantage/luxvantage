import type { Rng } from './rng';

/** Double round robin (circle method). Returns rounds of [home, away] pairs. */
export function doubleRoundRobin(rng: Rng, clubIds: number[]): [number, number][][] {
  const teams = rng.shuffle([...clubIds]);
  if (teams.length % 2 === 1) teams.push(-1);
  const n = teams.length;
  const first: [number, number][][] = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs: [number, number][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = teams[i];
      const b = teams[n - 1 - i];
      if (a === -1 || b === -1) continue;
      const flip = i === 0 ? r % 2 === 1 : (i + r) % 2 === 1;
      pairs.push(flip ? [b, a] : [a, b]);
    }
    first.push(pairs);
    // rotate all but the first
    teams.splice(1, 0, teams.pop()!);
  }
  const second = first.map((round) => round.map(([h, a]) => [a, h] as [number, number]));
  return [...first, ...second];
}

/** day index (0 = 1 July of `season`) -> Date */
export function dayToDate(season: number, day: number): Date {
  return new Date(Date.UTC(season, 6, 1 + day));
}

export function dateToDay(season: number, date: Date): number {
  return Math.round((date.getTime() - Date.UTC(season, 6, 1)) / 86_400_000);
}

export function seasonLength(season: number): number {
  return dateToDay(season, new Date(Date.UTC(season + 1, 6, 1)));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function formatDate(season: number, day: number, withWeekday = false): string {
  const d = dayToDate(season, day);
  const s = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return withWeekday ? `${WEEKDAYS[d.getUTCDay()]} ${s}` : s;
}

export function formatShortDate(season: number, day: number): string {
  const d = dayToDate(season, day);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export const seasonLabel = (season: number) => `${season}/${String((season + 1) % 100).padStart(2, '0')}`;
