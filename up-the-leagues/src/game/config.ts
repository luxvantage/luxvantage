// Tunable numbers. Most balance work in stage 7 happens in this file.

export const TIER_COUNT = 5;
export const CLUBS_PER_TIER = 20;
export const MATCHDAYS = 38;

/** tier 0 = top */
export const TIER_NAMES = ['Top Flight', 'Division One', 'Division Two', 'Division Three', 'National Division'];
export const TIER_SHORT = ['TF', 'D1', 'D2', 'D3', 'ND'];

export interface TierConfig {
  /** mean overall of a typical first-team player */
  ratingMean: number;
  capacity: [number, number];
  balance: [number, number];
  reputation: [number, number];
  facilities: [number, number];
}

export const TIERS: TierConfig[] = [
  { ratingMean: 75, capacity: [28000, 72000], balance: [25_000_000, 140_000_000], reputation: [68, 95], facilities: [6, 10] },
  { ratingMean: 67, capacity: [16000, 36000], balance: [5_000_000, 28_000_000], reputation: [52, 72], facilities: [4, 8] },
  { ratingMean: 60, capacity: [8000, 22000], balance: [1_200_000, 7_000_000], reputation: [38, 58], facilities: [3, 6] },
  { ratingMean: 53, capacity: [4000, 12000], balance: [300_000, 1_800_000], reputation: [25, 44], facilities: [2, 5] },
  { ratingMean: 45, capacity: [1500, 6000], balance: [60_000, 450_000], reputation: [10, 30], facilities: [1, 3] },
];

export const SQUAD_TEMPLATE: Record<string, number> = { GK: 3, LB: 2, CB: 4, RB: 2, CDM: 2, CM: 3, LM: 1, RM: 1, CAM: 1, LW: 1, RW: 1, CF: 1, ST: 2 };
export const MIN_SQUAD = 22;
export const MAX_SQUAD = 30;

/** Match engine (quick sim) tuning */
export const MATCH = {
  baseGoals: 1.3,
  strengthFactor: 0.06,
  midfieldFactor: 0.025,
  homeAdvantage: 1.12,
  awayFactor: 0.9,
};

export const PROMOTION_AUTO = 2;
export const PLAYOFF_PLACES = [3, 4, 5, 6];
export const RELEGATION = 3;
