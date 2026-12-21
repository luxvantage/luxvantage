import type { FormationId, Position } from './types';

export interface FormationSlot {
  pos: Position;
  /** 0 = left touchline, 100 = right touchline */
  x: number;
  /** 0 = own goal line, 100 = opponent goal line */
  y: number;
  label: string;
}

const GK: FormationSlot = { pos: 'GK', x: 50, y: 4, label: 'GK' };

const s = (pos: Position, x: number, y: number, label?: string): FormationSlot => ({ pos, x, y, label: label ?? pos });

export const FORMATIONS: Record<FormationId, FormationSlot[]> = {
  '4-4-2': [GK, s('LB', 12, 24), s('CB', 37, 20), s('CB', 63, 20), s('RB', 88, 24),
    s('LM', 12, 52), s('CM', 38, 48), s('CM', 62, 48), s('RM', 88, 52), s('ST', 38, 76), s('ST', 62, 76)],
  '4-3-3': [GK, s('LB', 12, 24), s('CB', 37, 20), s('CB', 63, 20), s('RB', 88, 24),
    s('CM', 30, 48), s('CDM', 50, 40), s('CM', 70, 48), s('LW', 15, 72), s('ST', 50, 80), s('RW', 85, 72)],
  '4-2-3-1': [GK, s('LB', 12, 24), s('CB', 37, 20), s('CB', 63, 20), s('RB', 88, 24),
    s('CDM', 38, 40), s('CDM', 62, 40), s('LW', 15, 64), s('CAM', 50, 62), s('RW', 85, 64), s('ST', 50, 82)],
  '3-5-2': [GK, s('CB', 28, 21), s('CB', 50, 18), s('CB', 72, 21),
    s('LM', 8, 50, 'LWB'), s('CM', 33, 46), s('CDM', 50, 38), s('CM', 67, 46), s('RM', 92, 50, 'RWB'), s('ST', 38, 77), s('CF', 62, 74)],
  '3-4-3': [GK, s('CB', 28, 21), s('CB', 50, 18), s('CB', 72, 21),
    s('LM', 10, 50), s('CM', 38, 46), s('CM', 62, 46), s('RM', 90, 50), s('LW', 18, 74), s('ST', 50, 80), s('RW', 82, 74)],
  '5-3-2': [GK, s('LB', 8, 30, 'LWB'), s('CB', 30, 20), s('CB', 50, 18), s('CB', 70, 20), s('RB', 92, 30, 'RWB'),
    s('CM', 30, 50), s('CM', 50, 45), s('CM', 70, 50), s('ST', 38, 76), s('CF', 62, 74)],
  '4-1-4-1': [GK, s('LB', 12, 24), s('CB', 37, 20), s('CB', 63, 20), s('RB', 88, 24),
    s('CDM', 50, 36), s('LM', 12, 56), s('CM', 38, 52), s('CM', 62, 52), s('RM', 88, 56), s('ST', 50, 80)],
  '4-5-1': [GK, s('LB', 12, 24), s('CB', 37, 20), s('CB', 63, 20), s('RB', 88, 24),
    s('LM', 12, 52), s('CM', 32, 46), s('CAM', 50, 56), s('CM', 68, 46), s('RM', 88, 52), s('ST', 50, 78)],
  '4-4-1-1': [GK, s('LB', 12, 24), s('CB', 37, 20), s('CB', 63, 20), s('RB', 88, 24),
    s('LM', 12, 50), s('CM', 38, 46), s('CM', 62, 46), s('RM', 88, 50), s('CF', 50, 66), s('ST', 50, 82)],
};

export const FORMATION_IDS = Object.keys(FORMATIONS) as FormationId[];
