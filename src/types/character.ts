import type { EffectBlock } from './effects';
import type {
  AgentRank,
  AnomalySubtype,
  AssistType,
  Attribute,
  DynamicAttributeMode,
  Specialty,
} from './enums';
import type { AgentInvestment } from './user';

export type AdditionalAbilityField =
  | 'attribute'
  | 'specialty'
  | 'faction'
  | 'assistType';

export interface AdditionalAbilityCondition {
  field: AdditionalAbilityField;
  value: string;
}

export interface AdditionalAbility {
  any: AdditionalAbilityCondition[];
}

export type AgentNumericField =
  | 'fieldTime'
  | 'stunBuildup'
  | 'stunExtension'
  | 'anomalyBuildup'
  | 'focus.shield'
  | 'focus.healing'
  | 'focus.quickAssist'
  | 'focus.chain'
  | 'focus.chainEnablement'
  | 'focus.aftershock'
  | 'focus.exSpecial'
  | 'focus.ultimate'
  | 'focus.ultimateEnablement'
  | 'focus.critRate'
  | 'focus.etherVeil'
  | 'focus.abloom'
  | 'focus.teamSheerForce'
  | 'focus.gashBuildup'
  | 'benefits.hp'
  | 'benefits.atk'
  | 'benefits.def'
  | 'benefits.resShred'
  | 'benefits.defShred'
  | 'benefits.impact'
  | 'benefits.critRate'
  | 'benefits.critDamage'
  | 'benefits.energyRegen'
  | 'benefits.sharpnessRegen';

export type AgentPredicate =
  | {
      kind: 'fieldEquals';
      field: AdditionalAbilityField;
      value: string;
    }
  | {
      kind: 'hasTag';
      tag: string;
    }
  | {
      kind: 'numericCompare';
      field: AgentNumericField;
      op: '>' | '>=' | '<' | '<=' | '==' | '!=';
      value: number;
    }
  | {
      kind: 'and';
      predicates: AgentPredicate[];
    }
  | {
      kind: 'or';
      predicates: AgentPredicate[];
    }
  | {
      kind: 'not';
      predicate: AgentPredicate;
    };

export interface ExtraSynergyRule {
  condition: AgentPredicate;
  bonuses: [number, number];
}

export interface CharacterTraits {
  anomalySubtype?: AnomalySubtype;
  dynamicAttributeMode?: DynamicAttributeMode;
  forceLeadSlot?: boolean;
  ignoreStunWindowForMultiplier?: boolean;
}

export interface DamageBreakdown {
  basicAttack: number;
  dashAttack: number;
  dodgeCounter: number;
  assistFollowup: number;
  specialAttack: number;
  exSpecialAttack: number;
  chainAttack: number;
  ultimate: number;
  anomalyDamage: number;
  otherDamage: number;
}

export interface CharacterFocus {
  shield: number;
  healing: number;
  quickAssist: number;
  chain: number;
  chainEnablement: number;
  aftershock: number;
  exSpecial: number;
  ultimate: number;
  ultimateEnablement: number;
  critRate: number;
  etherVeil: number;
  abloom: number;
  teamSheerForce: number;
  gashBuildup: number;
}

export interface CharacterBenefits {
  hp: number;
  atk: number;
  def: number;
  resShred: number;
  defShred: number;
  damageBonus?: number;
  impact: number;
  critRate: number;
  critDamage: number;
  energyRegen: number;
  sharpnessRegen: number;
}

export type MindscapeTierKey = 1 | 2 | 3 | 4 | 5 | 6;

export type WEngineTierKey = 1 | 2 | 3 | 4 | 5;

export type WEngineRefinementEntryKey = 'W2' | 'W3' | 'W4' | 'W5';

export type PotentialTierKey = 1 | 2 | 3 | 4 | 5 | 6;

export type PotentialEntryKey = `P${PotentialTierKey}`;

export type InvestmentEntryKey =
  | 'sigWEngine'
  | WEngineRefinementEntryKey
  | MindscapeTierKey
  | PotentialEntryKey;

export type WEngineBuildEaseLevel = 'high' | 'moderate';

export interface InvestmentTierModifier {
  summary?: string;
  baseStrengthDelta?: number;
  tagsToAdd?: string[];
  effects?: EffectBlock[];
  buildEase?: WEngineBuildEaseLevel;
  buildEaseNote?: string;
}

export interface InvestmentModifiers {
  sigWEngineName?: string;
  baselineInvestment?: AgentInvestment;
  isFreeInvestment?: boolean;
  mindscapes?: Partial<Record<MindscapeTierKey, InvestmentTierModifier | EffectBlock[]>>;
  wEnginePhases?: Partial<Record<WEngineTierKey, InvestmentTierModifier | EffectBlock[]>>;
  potentials?: Partial<Record<PotentialTierKey, InvestmentTierModifier | EffectBlock[]>>;
  sigWEngine?: InvestmentTierModifier | EffectBlock[];
}

export type InvestmentContributionSign = 1 | -1;

export type InvestmentContributionMode = 'bonus' | 'missing-penalty';

export interface ActiveInvestmentEntry {
  key: InvestmentEntryKey;
  label: string;
  sign: InvestmentContributionSign;
  mode: InvestmentContributionMode;
  modifier: InvestmentTierModifier;
}

export interface Character {
  id: string;
  name: string;
  released: boolean;
  onBanner?: boolean;
  rank: AgentRank;
  specialty: Specialty;
  attribute: Attribute;
  coreStat: string;
  attackType: string;
  faction: string;
  assistType: AssistType;

  additionalAbility: AdditionalAbility;
  extraSynergy?: ExtraSynergyRule;
  traits?: CharacterTraits;

  baseStrength: number;
  tags: string[];
  synergyBonus: EffectBlock[];
  teamSynergy: EffectBlock[];

  fieldTime: number;
  stunBuildup: number;
  stunExtension: number;
  anomalyBuildup: number;

  damageBreakdown: DamageBreakdown;
  focus: CharacterFocus;
  benefits: CharacterBenefits;

  investmentModifiers?: InvestmentModifiers;
}

export function getDerivedDamageFocus(breakdown: DamageBreakdown): number {
  return (
    breakdown.basicAttack +
    breakdown.dashAttack +
    breakdown.dodgeCounter +
    breakdown.assistFollowup +
    breakdown.specialAttack +
    breakdown.exSpecialAttack +
    breakdown.chainAttack +
    breakdown.ultimate +
    breakdown.anomalyDamage +
    breakdown.otherDamage
  );
}

export function getEffectiveDamageBonusBenefit(
  character: Pick<Character, 'damageBreakdown' | 'benefits'>
): number {
  return character.benefits.damageBonus ?? getDerivedDamageFocus(character.damageBreakdown);
}
