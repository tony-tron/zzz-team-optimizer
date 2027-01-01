import charactersJson from '@data/characters.json';
import rotationsJson from '@data/rotations.json';
import sampleBuffsJson from '@data/sampleBuffs.json';
import changelogJson from '@data/changelog.json';
import eventsJson from '@data/events.json';
import type {
  ChangelogCatalog,
  Character,
  LimitedEventDefinition,
  LimitedEventsCatalog,
  RotationsCatalog,
  SampleBuffsCatalog,
  TierListParams,
} from '@/types';

export const CANONICAL_CHARACTERS = charactersJson as Character[];
export const CANONICAL_ROTATIONS = rotationsJson as RotationsCatalog;
export const CANONICAL_SAMPLE_BUFFS = sampleBuffsJson as SampleBuffsCatalog;
export const CANONICAL_CHANGELOG = changelogJson as ChangelogCatalog;
export const CANONICAL_EVENTS = eventsJson as LimitedEventsCatalog;

export const LATEST_DATA_VERSION: string = CANONICAL_CHANGELOG.latestVersion;

export function getActiveLimitedEvents(
  events: readonly LimitedEventDefinition[] = CANONICAL_EVENTS.events,
  referenceDateIso?: string
): LimitedEventDefinition[] {
  const today =
    referenceDateIso && /^\d{4}-\d{2}-\d{2}$/.test(referenceDateIso)
      ? referenceDateIso
      : new Date().toISOString().slice(0, 10);
  return events.filter((ev) => ev.startDate <= today && today <= ev.endDate);
}

export const CHARACTERS_BY_ID: ReadonlyMap<string, Character> = new Map(
  CANONICAL_CHARACTERS.map((character) => [character.id, character])
);

export const DEFAULT_TIER_LIST_PARAMS: TierListParams = {
  metaStrengthThreshold: 12,
  metaThresholdMode: 'auto',
  metaAutoTopPercent: 0.01,
  tierScoreStrongerWeight: 0.9,
  topTeamMode: 'rank',
  topTeamRank: 3,
  topTeamAggregation: 'mean',
  metaFlexibilityCurve: 'sqrt',
  wheelchairPenaltyWeight: 0.25,
  wheelchairPenaltyTolerance: 0.5,
  topXPercentStrongestTeam: 0.005,
  onlyIncludeBuilt: false,
  onlyIncludeReleased: false,
  breakpoints: [
    { minScore: 0.9, tier: 'Tier 0' },
    { minScore: 0.85, tier: 'Tier 0.5' },
    { minScore: 0.8, tier: 'Tier 1' },
    { minScore: 0.75, tier: 'Tier 1.5' },
    { minScore: 0.7, tier: 'Tier 2' },
    { minScore: 0.6, tier: 'Tier 3' },
    { minScore: 0, tier: 'Tier 4' },
  ],
};

export { DEFAULT_ACCOUNT_BENCHMARK_CONFIG } from './accountBenchmark';
