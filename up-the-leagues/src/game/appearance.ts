import { Rng } from './rng';

// Visual identity of a person, generated deterministically from a seed (player id,
// manager id …) so everyone always looks the same. Plain data: the 3D layer reads it.

export type HeadShape = 'round' | 'tall' | 'wide' | 'egg' | 'square';
export type HairStyle = 'bald' | 'buzz' | 'short' | 'curly' | 'mohawk' | 'afro' | 'sidepart' | 'tuft';
export type FacialHair = 'none' | 'stubble' | 'beard' | 'goatee' | 'moustache';
export type Headwear = 'none' | 'beanie' | 'headband';
export type Casual = 'hoodie' | 'coat' | 'training' | 'tee';
export type Mood = 'happy' | 'neutral' | 'unhappy';

export interface Appearance {
  seed: number;
  skin: string;
  headShape: HeadShape;
  hair: HairStyle;
  hairColor: string;
  facialHair: FacialHair;
  headwear: Headwear;
  headwearColor: string;
  casual: Casual;
  casualColor: string;
  casualAccent: string;
  trousers: string;
  shoes: string;
  /** 0.9 – 1.1 */
  height: number;
  /** eye spacing tweak, -1..1 */
  eyeSpread: number;
  noseSize: number;
  earSize: number;
  /** how heavy the eyelids are (0.15 sleepy-ish … 0.45 very droopy) */
  lidDroop: number;
}

export const SKIN_TONES = ['#f6d7c3', '#efc3a4', '#e0ac85', '#c98e62', '#a86f45', '#8a5634', '#6b3f25', '#4f2d1b'];
const HAIR_COLOURS = ['#1d1612', '#2e211a', '#4a3121', '#6d4a2d', '#a5713f', '#d6a85a', '#e8d29a', '#8c8c8c', '#b5391f'];
const CLOTH_COLOURS = ['#2b2d42', '#1f3b57', '#3a3a3a', '#5b2a2a', '#2f4f3a', '#6b5b3e', '#d35400', '#8e44ad', '#16a085', '#c0392b', '#f1c40f', '#7f8c8d', '#ecf0f1', '#2c3e50'];
const TROUSERS = ['#22252b', '#2d3748', '#3b3b3b', '#4a4036', '#1b2a41'];
const SHOES = ['#f5f5f5', '#1a1a1a', '#c0392b', '#2f80ed', '#f2c94c'];

export function appearanceFromSeed(seed: number): Appearance {
  const rng = Rng.fromSeed((seed * 2654435761) >>> 0);
  const skinIdx = rng.int(0, SKIN_TONES.length - 1);
  const darkSkin = skinIdx >= 4;
  const hair = rng.weighted<HairStyle>(['bald', 'buzz', 'short', 'curly', 'mohawk', 'afro', 'sidepart', 'tuft'], [5, 5, 4, 2, 1, darkSkin ? 3 : 0.5, 2, 2]);
  const hairColor = darkSkin ? rng.pick(HAIR_COLOURS.slice(0, 3)) : rng.pick(HAIR_COLOURS);
  return {
    seed,
    skin: SKIN_TONES[skinIdx],
    headShape: rng.weighted<HeadShape>(['round', 'tall', 'wide', 'egg', 'square'], [4, 2, 2, 2, 2]),
    hair,
    hairColor,
    facialHair: rng.weighted<FacialHair>(['none', 'stubble', 'beard', 'goatee', 'moustache'], [5, 4, 2, 1, 1]),
    headwear: rng.weighted<Headwear>(['none', 'beanie', 'headband'], [8, 2, 1]),
    headwearColor: rng.pick(CLOTH_COLOURS),
    casual: rng.weighted<Casual>(['hoodie', 'coat', 'training', 'tee'], [4, 2, 3, 2]),
    casualColor: rng.pick(CLOTH_COLOURS),
    casualAccent: rng.pick(CLOTH_COLOURS),
    trousers: rng.pick(TROUSERS),
    shoes: rng.pick(SHOES),
    height: 0.92 + rng.next() * 0.16,
    eyeSpread: rng.range(-1, 1),
    noseSize: 0.8 + rng.next() * 0.5,
    earSize: 0.8 + rng.next() * 0.4,
    lidDroop: 0.18 + rng.next() * 0.25,
  };
}

/** You: a bald manager in a dark hoodie. */
export function managerAppearance(seed = 7): Appearance {
  return {
    ...appearanceFromSeed(seed),
    hair: 'bald',
    headwear: 'none',
    casual: 'hoodie',
    casualColor: '#1e2126',
    casualAccent: '#3a3f47',
    trousers: '#1b1d21',
    shoes: '#1a1a1a',
    facialHair: 'stubble',
    hairColor: '#2e211a',
    height: 1.02,
  };
}

export function moodFromMorale(morale: number): Mood {
  if (morale >= 70) return 'happy';
  if (morale < 40) return 'unhappy';
  return 'neutral';
}
