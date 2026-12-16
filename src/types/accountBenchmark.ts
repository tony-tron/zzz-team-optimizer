import type { EffectBlock } from './effects';
import type { Specialty } from './enums';

export interface AccountBenchmarkPillarVariant {
  id: string;
  label: string;
  weight: number;
  effects: EffectBlock[];
}

export interface AccountBenchmarkPillar {
  id: string;
  label: string;
  requiresSpecialty?: Specialty;
  enabled: boolean;
  variants: AccountBenchmarkPillarVariant[];
}

export interface AccountBenchmarkTrait {
  id: string;
  label: string;
  enabled: boolean;
  everyNSlots: number;
  effects: EffectBlock[];
}

export type AccountBenchmarkGauntletMode = 'standard' | 'highPrecision';

export interface AccountBenchmarkConfig {
  resistancesPerSlot: number;
  benchmarkSpan: number;
  overkillSlope: number;
  gauntletMode?: AccountBenchmarkGauntletMode;
  pillars: AccountBenchmarkPillar[];
  traits?: AccountBenchmarkTrait[];
}

export interface AccountStrengthCellReadiness {
  id: string;
  label: string;
  score: number;
  slotCount: number;
  rawAvgStrength: number;
  benchAvgStrength: number;
}

export interface AccountStrengthRotationSummary {
  id: string;
  name: string;
  gauntletGroup?: string;
  slotNames: [string, string, string];
  sortScore: number;
  benchSortScore: number;
  utilityScore: number;
}

export interface AccountStrengthSummary {
  overallScore: number;
  elements: AccountStrengthCellReadiness[];
  pillars: AccountStrengthCellReadiness[];
  rotations: AccountStrengthRotationSummary[];
  rotationCount: number;
  slotCount: number;
  gauntletMode?: AccountBenchmarkGauntletMode;
}
