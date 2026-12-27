import type {
  FormulaScope,
  FormulaSymbolDoc,
  LintDiagnostic,
} from '@/types';

export type FormulaTokenKind =
  | 'whitespace'
  | 'number'
  | 'string'
  | 'function'
  | 'identifier'
  | 'operator'
  | 'paren'
  | 'unknown';

export interface FormulaToken {
  kind: FormulaTokenKind;
  text: string;
  start: number;
  end: number;
}

export type FormulaChipCategory =
  | 'Math & Logic'
  | 'Uptime & Stun'
  | 'Squad & Counts'
  | 'Benefits & Shred'
  | 'Damage & Focus';

export const FORMULA_CHIP_CATEGORIES: readonly FormulaChipCategory[] = [
  'Math & Logic',
  'Uptime & Stun',
  'Squad & Counts',
  'Benefits & Shred',
  'Damage & Focus',
] as const;

export interface FormulaChipEntry {
  doc: FormulaSymbolDoc;
  category: FormulaChipCategory;
  insertText: string;
  cursorOffset: number;
  pillLabel: string;
}

export const DEFAULT_FORMULA_SYMBOL_DOCS: readonly FormulaSymbolDoc[] = [
  // Math & Logic functions (both)
  {
    name: 'Max',
    scope: 'both',
    kind: 'function',
    signature: 'Max(a, b, ...)',
    description: 'Returns the largest numeric argument.',
    example: 'Max(2, FieldTime)',
  },
  {
    name: 'Min',
    scope: 'both',
    kind: 'function',
    signature: 'Min(a, b, ...)',
    description: 'Caps a value at the smallest numeric argument.',
    example: 'Min(1, NumDefensiveAssist * 0.5)',
  },
  {
    name: 'Sqrt',
    scope: 'both',
    kind: 'function',
    signature: 'Sqrt(x)',
    description: 'Square root of non-negative value x (clamped at 0).',
    example: 'Sqrt(StunUptime)',
  },
  {
    name: 'Abs',
    scope: 'both',
    kind: 'function',
    signature: 'Abs(x)',
    description: 'Returns the absolute value of x.',
    example: 'Abs(x)',
  },
  {
    name: 'Round',
    scope: 'both',
    kind: 'function',
    signature: 'Round(x)',
    description: 'Rounds x to the nearest integer.',
    example: 'Round(x)',
  },
  {
    name: 'PerChar',
    scope: 'team',
    kind: 'function',
    signature: "PerChar('expr')",
    description: 'Sums a per-character sub-expression across all 3 squad members.',
    example: "PerChar('attack * (iceDamage * resShredBenefit * 0.25)')",
  },
  {
    name: 'MaxChar',
    scope: 'team',
    kind: 'function',
    signature: "MaxChar('expr')",
    description: 'Takes the highest value of a per-character expression among squad members.',
    example: "MaxChar('armorer * (defBenefit * 0.075 + fireDamage * 0.35)')",
  },
  {
    name: 'Buff',
    scope: 'team',
    kind: 'function',
    signature: "Buff('attr1, attr2')",
    description: 'Evaluates enemy elemental weakness bonus (with Lumiflux wildcard support; field-time distributes on-field Daze & Anomaly Buildup).',
    example: "Buff('ice, wind')",
  },
  {
    name: 'Nerf',
    scope: 'team',
    kind: 'function',
    signature: "Nerf('attr1, attr2', dmgResPct?)",
    description: 'Evaluates enemy elemental resistance penalty (default 20% DMG RES; pass 40 for 40% DMG RES / 20% Daze & Anomaly RES, with Lumiflux wildcard support; field-time distributes on-field Daze & Anomaly Buildup).',
    example: "Nerf('physical', 40)",
  },
  {
    name: 'Tags.includes',
    scope: 'team',
    kind: 'function',
    signature: "Tags.includes('TagName')",
    description: 'Returns 1 if any squad member has the tag, else 0.',
    example: "Tags.includes('EtherVeil')",
  },
  {
    name: 'tags.includes',
    scope: 'perChar',
    kind: 'function',
    signature: "tags.includes('TagName')",
    description: 'Returns 1 if this squad member has the specified tag, else 0.',
    example: 'tags.includes("Abloom")',
  },

  // Uptime & Stun (team + perChar)
  {
    name: 'StunDamageMultiplier',
    scope: 'team',
    kind: 'function',
    signature: 'StunDamageMultiplier(bonus)',
    description: 'Models a stun-window multiplier increase scaled by team StunUptime and agent traits.',
    example: 'StunDamageMultiplier(0.35)',
  },
  {
    name: 'StunDamageMultiplierOutsideWindow',
    scope: 'team',
    kind: 'function',
    signature: 'StunDamageMultiplierOutsideWindow(bonus)',
    description: 'Models a stun multiplier bonus applied outside the stun window (Ye Shunguang / Sunna rule).',
    example: 'StunDamageMultiplierOutsideWindow(0.3)',
  },
  {
    name: 'AnomalyBuffUptime',
    scope: 'team',
    kind: 'function',
    signature: 'AnomalyBuffUptime(durationSec)',
    description: 'Estimated buff uptime from triggering any Attribute Anomaly.',
    example: 'AnomalyBuffUptime(15)',
  },
  {
    name: 'PerAttributeAnomalyBuffUptime',
    scope: 'team',
    kind: 'function',
    signature: 'PerAttributeAnomalyBuffUptime(durationSec)',
    description: 'Estimated buff uptime per distinct Anomaly attribute triggered.',
    example: 'PerAttributeAnomalyBuffUptime(15)',
  },
  {
    name: 'DisorderBuffUptime',
    scope: 'team',
    kind: 'function',
    signature: 'DisorderBuffUptime(durationSec)',
    description: 'Estimated buff uptime triggered by Disorder procs.',
    example: 'DisorderBuffUptime(15)',
  },
  {
    name: 'EXSpecialBuffUptime',
    scope: 'both',
    kind: 'function',
    signature: 'EXSpecialBuffUptime(durationSec)',
    description: 'Estimated buff uptime triggered by EX Special Attacks.',
    example: 'EXSpecialBuffUptime(15)',
  },
  {
    name: 'UltimateBuffUptime',
    scope: 'both',
    kind: 'function',
    signature: 'UltimateBuffUptime(durationSec)',
    description: 'Estimated buff uptime triggered by Ultimates.',
    example: 'UltimateBuffUptime(20)',
  },
  {
    name: 'StunBuffUptime',
    scope: 'team',
    kind: 'function',
    signature: 'StunBuffUptime(durationSec)',
    description: 'Estimated buff uptime triggered when stunning an enemy.',
    example: 'StunBuffUptime(30)',
  },
  {
    name: 'ChainBuffUptime',
    scope: 'team',
    kind: 'function',
    signature: 'ChainBuffUptime(durationSec)',
    description: 'Estimated buff uptime triggered by Chain Attacks.',
    example: 'ChainBuffUptime(20 / 3)',
  },
  {
    name: 'AbloomBuffUptime',
    scope: 'team',
    kind: 'function',
    signature: 'AbloomBuffUptime(durationSec)',
    description: 'Estimated buff uptime triggered by Abloom procs.',
    example: 'AbloomBuffUptime(15)',
  },
  {
    name: 'ContaminationBuffUptime',
    scope: 'team',
    kind: 'function',
    signature: 'ContaminationBuffUptime(durationSec)',
    description: 'Estimated buff uptime triggered by Contamination procs.',
    example: 'ContaminationBuffUptime(15)',
  },
  {
    name: 'exSpecialBuffUptime',
    scope: 'perChar',
    kind: 'function',
    signature: 'exSpecialBuffUptime(durationSec)',
    description: 'Per-agent estimated uptime from this agent using EX Special Attack.',
    example: 'exSpecialBuffUptime(15)',
  },
  {
    name: 'ultimateBuffUptime',
    scope: 'perChar',
    kind: 'function',
    signature: 'ultimateBuffUptime(durationSec)',
    description: 'Per-agent estimated uptime from this agent using Ultimate.',
    example: 'ultimateBuffUptime(20)',
  },
  {
    name: 'StunUptime',
    scope: 'team',
    kind: 'variable',
    description: 'Aggregate team stun uptime factor.',
    example: 'StunUptime * 0.25',
  },
  {
    name: 'StunBuildup',
    scope: 'team',
    kind: 'variable',
    description: 'Total team daze / stun buildup rating.',
  },
  {
    name: 'StunExtension',
    scope: 'team',
    kind: 'variable',
    description: 'Total stun duration extension contribution.',
  },
  {
    name: 'stunBuildup',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent stun buildup rating.',
  },

  // Squad & Counts
  {
    name: 'FieldTime',
    scope: 'team',
    kind: 'variable',
    description: 'Total team on-field time requirement.',
    example: 'Max(2, FieldTime)',
  },
  {
    name: 'fieldTime',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent on-field time requirement.',
  },
  {
    name: 'NumAttack',
    scope: 'team',
    kind: 'variable',
    description: 'Number of Attack specialty agents in the squad.',
  },
  {
    name: 'NumAnomaly',
    scope: 'team',
    kind: 'variable',
    description: 'Number of Anomaly specialty agents in the squad.',
  },
  {
    name: 'NumStun',
    scope: 'team',
    kind: 'variable',
    description: 'Number of Stun specialty agents in the squad.',
  },
  {
    name: 'NumSupport',
    scope: 'team',
    kind: 'variable',
    description: 'Number of Support specialty agents in the squad.',
  },
  {
    name: 'NumDefense',
    scope: 'team',
    kind: 'variable',
    description: 'Number of Defense specialty agents in the squad.',
  },
  {
    name: 'NumRupture',
    scope: 'team',
    kind: 'variable',
    description: 'Number of Rupture specialty agents in the squad.',
  },
  {
    name: 'NumArmorer',
    scope: 'team',
    kind: 'variable',
    description: 'Number of Armorer specialty agents in the squad.',
  },
  {
    name: 'NumPhysical',
    scope: 'team',
    kind: 'variable',
    description: 'Number of Physical attribute agents in the squad.',
  },
  {
    name: 'NumFire',
    scope: 'team',
    kind: 'variable',
    description: 'Number of Fire attribute agents in the squad.',
  },
  {
    name: 'NumIce',
    scope: 'team',
    kind: 'variable',
    description: 'Number of Ice attribute agents in the squad.',
  },
  {
    name: 'NumElectric',
    scope: 'team',
    kind: 'variable',
    description: 'Number of Electric attribute agents in the squad.',
  },
  {
    name: 'NumEther',
    scope: 'team',
    kind: 'variable',
    description: 'Number of Ether attribute agents in the squad.',
  },
  {
    name: 'NumWind',
    scope: 'team',
    kind: 'variable',
    description: 'Number of Wind attribute agents in the squad.',
  },
  {
    name: 'NumLumiflux',
    scope: 'team',
    kind: 'variable',
    description: 'Number of Lumiflux attribute agents in the squad.',
  },
  {
    name: 'NumDefensiveAssist',
    scope: 'team',
    kind: 'variable',
    description: 'Count of agents with Defensive Assist type.',
    example: '(NumDefensiveAssist >= 2)',
  },
  {
    name: 'NumEvasiveAssist',
    scope: 'team',
    kind: 'variable',
    description: 'Count of agents with Evasive Assist type.',
  },
  {
    name: 'HasAttributeAnomaly',
    scope: 'team',
    kind: 'variable',
    description: '1 if the squad triggers attribute anomalies, else 0.',
  },
  {
    name: 'HasAftershock',
    scope: 'team',
    kind: 'variable',
    description: '1 if the squad has Aftershock capability, else 0.',
  },
  {
    name: 'Tags',
    scope: 'team',
    kind: 'variable',
    description: 'Collection of active tags across the 3-agent squad.',
  },
  {
    name: 'attack',
    scope: 'perChar',
    kind: 'variable',
    description: '1 if this agent is Attack specialty, else 0.',
  },
  {
    name: 'stun',
    scope: 'perChar',
    kind: 'variable',
    description: '1 if this agent is Stun specialty, else 0.',
  },
  {
    name: 'support',
    scope: 'perChar',
    kind: 'variable',
    description: '1 if this agent is Support specialty, else 0.',
  },
  {
    name: 'anomaly',
    scope: 'perChar',
    kind: 'variable',
    description: '1 if this agent is Anomaly specialty, else 0.',
  },
  {
    name: 'defense',
    scope: 'perChar',
    kind: 'variable',
    description: '1 if this agent is Defense specialty, else 0.',
  },
  {
    name: 'rupture',
    scope: 'perChar',
    kind: 'variable',
    description: '1 if this agent is Rupture specialty, else 0.',
  },
  {
    name: 'armorer',
    scope: 'perChar',
    kind: 'variable',
    description: '1 if this agent is Armorer specialty, else 0.',
  },
  {
    name: 'physical',
    scope: 'perChar',
    kind: 'variable',
    description: '1 if this agent is Physical attribute, else 0.',
  },
  {
    name: 'fire',
    scope: 'perChar',
    kind: 'variable',
    description: '1 if this agent is Fire attribute, else 0.',
  },
  {
    name: 'ice',
    scope: 'perChar',
    kind: 'variable',
    description: '1 if this agent is Ice attribute, else 0.',
  },
  {
    name: 'electric',
    scope: 'perChar',
    kind: 'variable',
    description: '1 if this agent is Electric attribute, else 0.',
  },
  {
    name: 'ether',
    scope: 'perChar',
    kind: 'variable',
    description: '1 if this agent is Ether attribute, else 0.',
  },
  {
    name: 'wind',
    scope: 'perChar',
    kind: 'variable',
    description: '1 if this agent is Wind attribute, else 0.',
  },
  {
    name: 'lumiflux',
    scope: 'perChar',
    kind: 'variable',
    description: '1 if this agent is Lumiflux attribute, else 0.',
  },
  {
    name: 'specialty',
    scope: 'perChar',
    kind: 'variable',
    description: 'String specialty name of this agent (e.g. "Attack", "Rupture").',
    example: 'specialty == "Rupture"',
  },
  {
    name: 'attribute',
    scope: 'perChar',
    kind: 'variable',
    description: 'String attribute name of this agent.',
  },
  {
    name: 'name',
    scope: 'perChar',
    kind: 'variable',
    description: 'Display name of this agent.',
    example: 'name == "Aria"',
  },
  {
    name: 'tags',
    scope: 'perChar',
    kind: 'variable',
    description: 'Tag list for this agent.',
  },

  // Benefits & Shred
  {
    name: 'AttackBenefit',
    scope: 'team',
    kind: 'variable',
    description: 'Team ATK% scaling benefit (40% ATK = 1.0).',
  },
  {
    name: 'HPBenefit',
    scope: 'team',
    kind: 'variable',
    description: 'Team HP% scaling benefit (e.g., Rupture agents).',
  },
  {
    name: 'DefenseBenefit',
    scope: 'team',
    kind: 'variable',
    description: 'Team DEF% scaling benefit.',
  },
  {
    name: 'DamageBonusBenefit',
    scope: 'team',
    kind: 'variable',
    description: 'Team DMG Bonus% benefit.',
  },
  {
    name: 'CritRateBenefit',
    scope: 'team',
    kind: 'variable',
    description: 'Team CRIT Rate% benefit.',
  },
  {
    name: 'CritDamageBenefit',
    scope: 'team',
    kind: 'variable',
    description: 'Team CRIT DMG% benefit.',
  },
  {
    name: 'DefenseShredBenefit',
    scope: 'team',
    kind: 'variable',
    description: 'Team DEF Shred / PEN scaling benefit.',
  },
  {
    name: 'ResistanceShredBenefit',
    scope: 'team',
    kind: 'variable',
    description: 'Team Attribute RES Shred scaling benefit.',
  },
  {
    name: 'EnergyRegenBenefit',
    scope: 'team',
    kind: 'variable',
    description: 'Team Energy Regen scaling benefit.',
  },
  {
    name: 'ImpactBenefit',
    scope: 'team',
    kind: 'variable',
    description: 'Team Impact scaling benefit.',
  },
  {
    name: 'SharpnessRegenBenefit',
    scope: 'team',
    kind: 'variable',
    description: 'Team Sharpness Regen scaling benefit.',
  },
  {
    name: 'SharpDamageBonusBenefit',
    scope: 'team',
    kind: 'variable',
    description: 'Team Sharp DMG Bonus benefit.',
  },
  {
    name: 'LacerationDamageBonusBenefit',
    scope: 'team',
    kind: 'variable',
    description: 'Team Laceration DMG Bonus benefit.',
  },
  {
    name: 'ContaminationDamageBonus',
    scope: 'team',
    kind: 'variable',
    description: 'Team Contamination DMG Bonus benefit.',
  },
  {
    name: 'atkBenefit',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent ATK% benefit (note: atkBenefit, not attackBenefit).',
  },
  {
    name: 'hpBenefit',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent HP% benefit.',
  },
  {
    name: 'defBenefit',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent DEF% benefit.',
  },
  {
    name: 'damageBonusBenefit',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent DMG Bonus% benefit.',
  },
  {
    name: 'critRateBenefit',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent CRIT Rate% benefit.',
  },
  {
    name: 'critDamageBenefit',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent CRIT DMG% benefit.',
  },
  {
    name: 'defShredBenefit',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent DEF Shred benefit.',
  },
  {
    name: 'resShredBenefit',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent RES Shred benefit.',
  },
  {
    name: 'energyRegenBenefit',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Energy Regen benefit.',
  },
  {
    name: 'impactBenefit',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Impact benefit.',
  },
  {
    name: 'sharpnessRegenBenefit',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Sharpness Regen benefit.',
  },
  {
    name: 'sharpDamageBonusBenefit',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Sharp DMG Bonus benefit.',
  },
  {
    name: 'lacerationDamageBonusBenefit',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Laceration DMG Bonus benefit.',
  },

  // Damage & Focus
  {
    name: 'TotalAnomalyDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Total team Attribute Anomaly damage focus.',
  },
  {
    name: 'TotalAnomalyBuildup',
    scope: 'team',
    kind: 'variable',
    description: 'Total team Attribute Anomaly buildup rating.',
  },
  {
    name: 'DisorderFocus',
    scope: 'team',
    kind: 'variable',
    description: 'Team Disorder synergy focus.',
  },
  {
    name: 'SheerDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Team Sheer Force / Sheer DMG focus.',
  },
  {
    name: 'AbloomDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Team Abloom DMG focus.',
  },
  {
    name: 'AbloomFocus',
    scope: 'team',
    kind: 'variable',
    description: 'Team Abloom trigger focus.',
  },
  {
    name: 'AftershockDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Team Aftershock DMG focus.',
  },
  {
    name: 'AftershockFocus',
    scope: 'team',
    kind: 'variable',
    description: 'Team Aftershock trigger focus.',
  },
  {
    name: 'BasicAttackDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Team Basic Attack DMG share.',
  },
  {
    name: 'DashAttackDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Team Dash Attack DMG share.',
  },
  {
    name: 'DodgeCounterDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Team Dodge Counter DMG share.',
  },
  {
    name: 'AssistFollowupDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Team Assist Follow-up DMG share.',
  },
  {
    name: 'SpecialAttackDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Team Special Attack DMG share.',
  },
  {
    name: 'EXSpecialAttackDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Team EX Special Attack DMG share.',
  },
  {
    name: 'ChainDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Team Chain Attack DMG share.',
  },
  {
    name: 'UltimateDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Team Ultimate DMG share.',
  },
  {
    name: 'OffFieldDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Team Off-Field DMG share.',
  },
  {
    name: 'PhysicalDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Total Physical DMG share across the team.',
  },
  {
    name: 'FireDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Total Fire DMG share across the team.',
  },
  {
    name: 'IceDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Total Ice DMG share across the team.',
  },
  {
    name: 'ElectricDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Total Electric DMG share across the team.',
  },
  {
    name: 'EtherDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Total Ether DMG share across the team.',
  },
  {
    name: 'WindDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Total Wind DMG share across the team.',
  },
  {
    name: 'LumifluxDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Total Lumiflux DMG share across the team.',
  },
  {
    name: 'PhysicalAnomalyBuildup',
    scope: 'team',
    kind: 'variable',
    description: 'Physical anomaly buildup contribution.',
  },
  {
    name: 'FireAnomalyBuildup',
    scope: 'team',
    kind: 'variable',
    description: 'Fire anomaly buildup contribution.',
  },
  {
    name: 'IceAnomalyBuildup',
    scope: 'team',
    kind: 'variable',
    description: 'Ice anomaly buildup contribution.',
  },
  {
    name: 'ElectricAnomalyBuildup',
    scope: 'team',
    kind: 'variable',
    description: 'Electric anomaly buildup contribution.',
  },
  {
    name: 'EtherAnomalyBuildup',
    scope: 'team',
    kind: 'variable',
    description: 'Ether anomaly buildup contribution.',
  },
  {
    name: 'WindAnomalyBuildup',
    scope: 'team',
    kind: 'variable',
    description: 'Wind anomaly buildup contribution.',
  },
  {
    name: 'LumifluxAnomalyBuildup',
    scope: 'team',
    kind: 'variable',
    description: 'Lumiflux anomaly buildup contribution.',
  },
  {
    name: 'FireAnomalyDamage',
    scope: 'team',
    kind: 'variable',
    description: 'Fire anomaly DMG contribution.',
  },
  {
    name: 'ContaminationAnomalyBuildup',
    scope: 'team',
    kind: 'variable',
    description: 'Contamination anomaly buildup contribution.',
  },
  {
    name: 'ChainFocus',
    scope: 'team',
    kind: 'variable',
    description: 'Team Chain Attack frequency focus.',
  },
  {
    name: 'ChainEnablement',
    scope: 'team',
    kind: 'variable',
    description: 'Team Chain Attack enablement rating.',
  },
  {
    name: 'EXSpecialFocus',
    scope: 'team',
    kind: 'variable',
    description: 'Team EX Special Attack frequency focus.',
  },
  {
    name: 'UltimateFocus',
    scope: 'team',
    kind: 'variable',
    description: 'Team Ultimate frequency focus.',
  },
  {
    name: 'UltimateEnablement',
    scope: 'team',
    kind: 'variable',
    description: 'Team Ultimate enablement rating.',
  },
  {
    name: 'QuickAssistFocus',
    scope: 'team',
    kind: 'variable',
    description: 'Team Quick Assist frequency focus.',
  },
  {
    name: 'ForwardAssistFocus',
    scope: 'team',
    kind: 'variable',
    description: 'Team Forward Assist frequency focus.',
  },
  {
    name: 'BackwardAssistFocus',
    scope: 'team',
    kind: 'variable',
    description: 'Team Backward Assist frequency focus.',
  },
  {
    name: 'HealingFocus',
    scope: 'team',
    kind: 'variable',
    description: 'Team Healing frequency focus.',
  },
  {
    name: 'ShieldFocus',
    scope: 'team',
    kind: 'variable',
    description: 'Team Shield uptime focus.',
  },
  {
    name: 'EtherVeilFocus',
    scope: 'team',
    kind: 'variable',
    description: 'Team Ether Veil focus.',
  },
  {
    name: 'CritRateFocus',
    scope: 'team',
    kind: 'variable',
    description: 'Team CRIT Rate synergy focus.',
  },
  {
    name: 'TeamSheerForce',
    scope: 'team',
    kind: 'variable',
    description: 'Team Sheer Force contribution.',
  },
  {
    name: 'GashBuildup',
    scope: 'team',
    kind: 'variable',
    description: 'Team Gash buildup contribution.',
  },
  {
    name: 'VortexFocus',
    scope: 'team',
    kind: 'variable',
    description: 'Team Vortex focus.',
  },
  {
    name: 'damageFocus',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent total damage focus across all action types.',
  },
  {
    name: 'basicAttack',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Basic Attack damage share.',
  },
  {
    name: 'dashAttack',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Dash Attack damage share.',
  },
  {
    name: 'dodgeCounter',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Dodge Counter damage share.',
  },
  {
    name: 'assistFollowup',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Assist Follow-up damage share.',
  },
  {
    name: 'specialAttack',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Special Attack damage share.',
  },
  {
    name: 'exSpecialAttack',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent EX Special Attack damage share.',
  },
  {
    name: 'chainAttack',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Chain Attack damage share.',
  },
  {
    name: 'ultimate',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Ultimate damage share.',
  },
  {
    name: 'anomalyDamage',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Anomaly damage share.',
  },
  {
    name: 'anomalyBuildup',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Anomaly buildup rating.',
  },
  {
    name: 'aftershockDamage',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Aftershock damage share.',
  },
  {
    name: 'aftershockFocus',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Aftershock trigger focus.',
  },
  {
    name: 'abloomFocus',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Abloom trigger focus.',
  },
  {
    name: 'exSpecialFocus',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent EX Special focus.',
  },
  {
    name: 'chainFocus',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Chain focus.',
  },
  {
    name: 'ultimateFocus',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Ultimate focus.',
  },
  {
    name: 'physicalDamage',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Physical damage share.',
  },
  {
    name: 'fireDamage',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Fire damage share.',
  },
  {
    name: 'iceDamage',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Ice damage share.',
  },
  {
    name: 'electricDamage',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Electric damage share.',
  },
  {
    name: 'etherDamage',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Ether damage share.',
  },
  {
    name: 'windDamage',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Wind damage share.',
  },
  {
    name: 'lumifluxDamage',
    scope: 'perChar',
    kind: 'variable',
    description: 'Per-agent Lumiflux damage share.',
  },
  { name: 'DamageCrowdingFactor', scope: 'team', kind: 'variable', description: 'On-field carry crowding factor (1 or 3 / rawOnFieldDamage).' },
  { name: 'HonedEdgeAnomalyBuildup', scope: 'team', kind: 'variable', description: 'Honed Edge anomaly buildup (Ye Shunguang).' },
  { name: 'AuricInkAnomalyBuildup', scope: 'team', kind: 'variable', description: 'Auric Ink anomaly buildup (Yixuan).' },
  { name: 'FrostAnomalyBuildup', scope: 'team', kind: 'variable', description: 'Frost anomaly buildup (Miyabi).' },
  { name: 'OnFieldDamage', scope: 'team', kind: 'variable', description: 'Sum of damage focus for on-field agents (fieldTime > 0, crowded).' },
  { name: 'TotalDamageFocus', scope: 'team', kind: 'variable', description: 'Total team damage focus (post-crowding).' },
  { name: 'PhysicalAnomalyDamage', scope: 'team', kind: 'variable', description: 'Team Physical Anomaly damage focus.' },
  { name: 'EtherAnomalyDamage', scope: 'team', kind: 'variable', description: 'Team Ether Anomaly damage focus.' },
  { name: 'IceAnomalyDamage', scope: 'team', kind: 'variable', description: 'Team Ice Anomaly damage focus.' },
  { name: 'ElectricAnomalyDamage', scope: 'team', kind: 'variable', description: 'Team Electric Anomaly damage focus.' },
  { name: 'WindAnomalyDamage', scope: 'team', kind: 'variable', description: 'Team Wind Anomaly damage focus.' },
  { name: 'LumifluxAnomalyDamage', scope: 'team', kind: 'variable', description: 'Team Lumiflux Anomaly damage focus.' },
  { name: 'TotalAnomaly', scope: 'team', kind: 'variable', description: 'Sum of active anomaly buildup gauges (>= 2).' },
  { name: 'PhysicalContamination', scope: 'team', kind: 'variable', description: 'Physical Wind Contamination share.' },
  { name: 'EtherContamination', scope: 'team', kind: 'variable', description: 'Ether Wind Contamination share.' },
  { name: 'FireContamination', scope: 'team', kind: 'variable', description: 'Fire Wind Contamination share.' },
  { name: 'IceContamination', scope: 'team', kind: 'variable', description: 'Ice Wind Contamination share.' },
  { name: 'ElectricContamination', scope: 'team', kind: 'variable', description: 'Electric Wind Contamination share.' },
  { name: 'LumifluxContamination', scope: 'team', kind: 'variable', description: 'Lumiflux Wind Contamination share.' },
  { name: 'defensiveAssist', scope: 'perChar', kind: 'variable', description: '1 if assistType is Defensive, else 0.' },
  { name: 'evasiveAssist', scope: 'perChar', kind: 'variable', description: '1 if assistType is Evasive, else 0.' },
  { name: 'stunExtension', scope: 'perChar', kind: 'variable', description: 'Agent stun extension.' },
  { name: 'physicalAnomalyBuildup', scope: 'perChar', kind: 'variable', description: 'Agent Physical anomaly buildup.' },
  { name: 'honedEdgeAnomalyBuildup', scope: 'perChar', kind: 'variable', description: 'Agent Honed Edge anomaly buildup.' },
  { name: 'etherAnomalyBuildup', scope: 'perChar', kind: 'variable', description: 'Agent Ether anomaly buildup.' },
  { name: 'auricInkAnomalyBuildup', scope: 'perChar', kind: 'variable', description: 'Agent Auric Ink anomaly buildup.' },
  { name: 'fireAnomalyBuildup', scope: 'perChar', kind: 'variable', description: 'Agent Fire anomaly buildup.' },
  { name: 'iceAnomalyBuildup', scope: 'perChar', kind: 'variable', description: 'Agent Ice anomaly buildup.' },
  { name: 'frostAnomalyBuildup', scope: 'perChar', kind: 'variable', description: 'Agent Frost anomaly buildup.' },
  { name: 'electricAnomalyBuildup', scope: 'perChar', kind: 'variable', description: 'Agent Electric anomaly buildup.' },
  { name: 'windAnomalyBuildup', scope: 'perChar', kind: 'variable', description: 'Agent Wind anomaly buildup.' },
  { name: 'lumifluxAnomalyBuildup', scope: 'perChar', kind: 'variable', description: 'Agent Lumiflux anomaly buildup.' },
  { name: 'offFieldDamage', scope: 'perChar', kind: 'variable', description: 'Agent off-field damage focus.' },
  { name: 'onFieldDamage', scope: 'perChar', kind: 'variable', description: 'Agent on-field damage focus.' },
  { name: 'sheerDamage', scope: 'perChar', kind: 'variable', description: 'Agent Sheer damage focus.' },
  { name: 'physicalAnomalyDamage', scope: 'perChar', kind: 'variable', description: 'Agent Physical Anomaly damage.' },
  { name: 'etherAnomalyDamage', scope: 'perChar', kind: 'variable', description: 'Agent Ether Anomaly damage.' },
  { name: 'fireAnomalyDamage', scope: 'perChar', kind: 'variable', description: 'Agent Fire Anomaly damage.' },
  { name: 'iceAnomalyDamage', scope: 'perChar', kind: 'variable', description: 'Agent Ice Anomaly damage.' },
  { name: 'electricAnomalyDamage', scope: 'perChar', kind: 'variable', description: 'Agent Electric Anomaly damage.' },
  { name: 'windAnomalyDamage', scope: 'perChar', kind: 'variable', description: 'Agent Wind Anomaly damage.' },
  { name: 'lumifluxAnomalyDamage', scope: 'perChar', kind: 'variable', description: 'Agent Lumiflux Anomaly damage.' },
  { name: 'shieldFocus', scope: 'perChar', kind: 'variable', description: 'Agent shield focus.' },
  { name: 'healingFocus', scope: 'perChar', kind: 'variable', description: 'Agent healing focus.' },
  { name: 'quickAssistFocus', scope: 'perChar', kind: 'variable', description: 'Agent quick assist focus (signed).' },
  { name: 'chainEnablement', scope: 'perChar', kind: 'variable', description: 'Agent chain enablement.' },
  { name: 'ultimateEnablement', scope: 'perChar', kind: 'variable', description: 'Agent ultimate enablement.' },
  { name: 'critRateFocus', scope: 'perChar', kind: 'variable', description: 'Agent CRIT Rate focus.' },
  { name: 'etherVeilFocus', scope: 'perChar', kind: 'variable', description: 'Agent Ether Veil focus.' },
  { name: 'abloomDamage', scope: 'perChar', kind: 'variable', description: 'Agent Abloom damage focus.' },
  { name: 'teamSheerForce', scope: 'perChar', kind: 'variable', description: 'Agent team sheer force.' },
  { name: 'gashBuildup', scope: 'perChar', kind: 'variable', description: 'Agent Gash buildup.' },
];

const THREE_CHAR_OPERATORS = ['===', '!=='] as const;
const TWO_CHAR_OPERATORS = ['>=', '<=', '==', '!=', '&&', '||'] as const;
const ONE_CHAR_OPERATORS = new Set(['+', '-', '*', '/', '>', '<', '?', ':', '!']);
const PAREN_CHARS = new Set(['(', ')', '[', ']', ',']);

export function tokenizeFormula(expression: string): FormulaToken[] {
  const tokens: FormulaToken[] = [];
  let i = 0;
  const len = expression.length;

  while (i < len) {
    const ch = expression[i]!;

    // Whitespace
    if (/\s/.test(ch)) {
      const start = i;
      while (i < len && /\s/.test(expression[i]!)) {
        i++;
      }
      tokens.push({
        kind: 'whitespace',
        text: expression.slice(start, i),
        start,
        end: i,
      });
      continue;
    }

    // String literal ('...' or "...")
    if (ch === "'" || ch === '"') {
      const start = i;
      const quote = ch;
      i++;
      while (i < len) {
        if (expression[i] === '\\' && i + 1 < len) {
          i += 2;
          continue;
        }
        if (expression[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      tokens.push({
        kind: 'string',
        text: expression.slice(start, i),
        start,
        end: i,
      });
      continue;
    }

    // Number literal (supports 123, 0.25, .2)
    if (
      /[0-9]/.test(ch) ||
      (ch === '.' && i + 1 < len && /[0-9]/.test(expression[i + 1]!))
    ) {
      const start = i;
      let sawDot = ch === '.';
      i++;
      while (i < len) {
        const cur = expression[i]!;
        if (/[0-9]/.test(cur)) {
          i++;
        } else if (cur === '.' && !sawDot) {
          sawDot = true;
          i++;
        } else {
          break;
        }
      }
      tokens.push({
        kind: 'number',
        text: expression.slice(start, i),
        start,
        end: i,
      });
      continue;
    }

    // Identifier or dotted function (e.g. Tags.includes)
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < len && /[A-Za-z0-9_.]/.test(expression[i]!)) {
        i++;
      }
      const text = expression.slice(start, i);
      let lookahead = i;
      while (lookahead < len && expression[lookahead] === ' ') {
        lookahead++;
      }
      const isFunctionCall = expression[lookahead] === '(';
      tokens.push({
        kind: isFunctionCall ? 'function' : 'identifier',
        text,
        start,
        end: i,
      });
      continue;
    }

    // Multi-char operators
    const three = expression.slice(i, i + 3);
    if ((THREE_CHAR_OPERATORS as readonly string[]).includes(three)) {
      tokens.push({
        kind: 'operator',
        text: three,
        start: i,
        end: i + 3,
      });
      i += 3;
      continue;
    }

    const two = expression.slice(i, i + 2);
    if ((TWO_CHAR_OPERATORS as readonly string[]).includes(two)) {
      tokens.push({
        kind: 'operator',
        text: two,
        start: i,
        end: i + 2,
      });
      i += 2;
      continue;
    }

    if (ONE_CHAR_OPERATORS.has(ch)) {
      tokens.push({
        kind: 'operator',
        text: ch,
        start: i,
        end: i + 1,
      });
      i++;
      continue;
    }

    if (PAREN_CHARS.has(ch)) {
      tokens.push({
        kind: 'paren',
        text: ch,
        start: i,
        end: i + 1,
      });
      i++;
      continue;
    }

    // Unknown single character
    tokens.push({
      kind: 'unknown',
      text: ch,
      start: i,
      end: i + 1,
    });
    i++;
  }

  return tokens;
}

export function categorizeFormulaSymbol(doc: FormulaSymbolDoc): FormulaChipCategory {
  const lower = doc.name.toLowerCase();
  if (
    doc.name === 'Max' ||
    doc.name === 'Min' ||
    doc.name === 'Sqrt' ||
    doc.name === 'Abs' ||
    doc.name === 'Round' ||
    doc.name === 'PerChar' ||
    doc.name === 'MaxChar' ||
    doc.name === 'Buff' ||
    doc.name === 'Nerf' ||
    lower === 'tags.includes'
  ) {
    return 'Math & Logic';
  }
  if (
    lower.includes('uptime') ||
    lower.includes('stundamagemultiplier') ||
    lower.includes('stunbuildup') ||
    lower.includes('stunextension')
  ) {
    return 'Uptime & Stun';
  }
  if (
    lower.endsWith('benefit') ||
    doc.name === 'ContaminationDamageBonus'
  ) {
    return 'Benefits & Shred';
  }
  if (
    doc.name === 'FieldTime' ||
    doc.name === 'fieldTime' ||
    doc.name.startsWith('Num') ||
    doc.name.startsWith('Has') ||
    lower === 'tags' ||
    new Set([
      'attack',
      'stun',
      'support',
      'anomaly',
      'defense',
      'rupture',
      'armorer',
      'physical',
      'fire',
      'ice',
      'electric',
      'ether',
      'wind',
      'lumiflux',
      'defensiveassist',
      'evasiveassist',
      'specialty',
      'attribute',
      'faction',
      'name',
    ]).has(lower)
  ) {
    return 'Squad & Counts';
  }
  return 'Damage & Focus';
}

export function getChipInsertPayload(doc: FormulaSymbolDoc): {
  insertText: string;
  cursorOffset: number;
  pillLabel: string;
} {
  if (doc.kind === 'variable') {
    return {
      insertText: doc.name,
      cursorOffset: doc.name.length,
      pillLabel: doc.name,
    };
  }

  if (doc.name === 'Max' || doc.name === 'Min') {
    const insertText = `${doc.name}(, )`;
    return {
      insertText,
      cursorOffset: doc.name.length + 1,
      pillLabel: `${doc.name}( , )`,
    };
  }

  if (
    doc.name === 'PerChar' ||
    doc.name === 'MaxChar' ||
    doc.name === 'Buff' ||
    doc.name === 'Nerf' ||
    doc.name === 'Tags.includes' ||
    doc.name === 'tags.includes'
  ) {
    const insertText = `${doc.name}('')`;
    return {
      insertText,
      cursorOffset: doc.name.length + 2,
      pillLabel: `${doc.name}('')`,
    };
  }

  const insertText = `${doc.name}()`;
  return {
    insertText,
    cursorOffset: doc.name.length + 1,
    pillLabel: `${doc.name}( )`,
  };
}

export function buildFormulaChipCatalog(
  symbolDocs: readonly FormulaSymbolDoc[] = DEFAULT_FORMULA_SYMBOL_DOCS,
  scope?: FormulaScope
): FormulaChipEntry[] {
  const seen = new Set<string>();
  const entries: FormulaChipEntry[] = [];

  for (const doc of symbolDocs) {
    if (scope && doc.scope !== 'both' && doc.scope !== scope) {
      continue;
    }
    const key = `${doc.scope}:${doc.kind}:${doc.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const payload = getChipInsertPayload(doc);
    entries.push({
      doc,
      category: categorizeFormulaSymbol(doc),
      ...payload,
    });
  }

  return entries;
}

function isInsideStringLiteral(expression: string, cursorPos: number): boolean {
  let quote: string | null = null;
  for (let i = 0; i < cursorPos && i < expression.length; i++) {
    const ch = expression[i]!;
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    }
  }
  return quote !== null;
}

export function insertFormulaChip(
  expression: string,
  selectionStart: number,
  selectionEnd: number,
  snippet: string,
  cursorOffsetInSnippet: number = snippet.length
): { nextValue: string; nextCursor: number } {
  const safeStart = Math.max(0, Math.min(selectionStart, expression.length));
  const safeEnd = Math.max(safeStart, Math.min(selectionEnd, expression.length));
  const before = expression.slice(0, safeStart);
  const after = expression.slice(safeEnd);

  let prefixGlue = '';
  let suffixGlue = '';

  if (safeStart === safeEnd && before.length > 0) {
    const trimmedBefore = before.replace(/\s+$/, '');
    const lastChar = trimmedBefore[trimmedBefore.length - 1];
    const insideQuote = isInsideStringLiteral(expression, safeStart);

    if (
      lastChar &&
      !/[+\-*/(,?:&|!=\[<]/.test(lastChar) &&
      !(insideQuote && (lastChar === "'" || lastChar === '"'))
    ) {
      // Preceded by a complete operand: insert `+` separator cleanly
      const trailingSpace = before.endsWith(' ') ? '' : ' ';
      prefixGlue = `${trailingSpace}+ `;
    }
  }

  if (after.length > 0) {
    const nextChar = after.replace(/^\s+/, '')[0];
    if (
      nextChar &&
      !/[+\-*/),?:&|=!\]>]/.test(nextChar) &&
      !(isInsideStringLiteral(expression, safeStart) && (nextChar === "'" || nextChar === '"'))
    ) {
      suffixGlue = after.startsWith(' ') ? '' : ' ';
    }
  }

  const nextValue = `${before}${prefixGlue}${snippet}${suffixGlue}${after}`;
  const nextCursor = before.length + prefixGlue.length + cursorOffsetInSnippet;
  return { nextValue, nextCursor };
}

export function getIdentifierPrefixAtCursor(
  expression: string,
  cursorPos: number
): { prefix: string; start: number; end: number } | null {
  const safeCursor = Math.max(0, Math.min(cursorPos, expression.length));
  let start = safeCursor;
  while (start > 0 && /[A-Za-z0-9_.]/.test(expression[start - 1]!)) {
    start--;
  }
  if (start === safeCursor) return null;
  const prefix = expression.slice(start, safeCursor);
  if (!/^[A-Za-z_]/.test(prefix)) return null;
  return { prefix, start, end: safeCursor };
}

export function replaceIdentifierAtCursor(
  expression: string,
  cursorPos: number,
  snippet: string,
  cursorOffsetInSnippet: number = snippet.length
): { nextValue: string; nextCursor: number } {
  const hit = getIdentifierPrefixAtCursor(expression, cursorPos);
  if (!hit) {
    return insertFormulaChip(expression, cursorPos, cursorPos, snippet, cursorOffsetInSnippet);
  }
  const before = expression.slice(0, hit.start);
  const after = expression.slice(hit.end);
  const nextValue = `${before}${snippet}${after}`;
  const nextCursor = hit.start + cursorOffsetInSnippet;
  return { nextValue, nextCursor };
}

export function filterAutocompleteChips(
  chips: readonly FormulaChipEntry[],
  query: string,
  scope: FormulaScope,
  limit = 12
): FormulaChipEntry[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return [];

  const scoped = chips.filter(
    (entry) => entry.doc.scope === 'both' || entry.doc.scope === scope
  );

  const exactPrefix: FormulaChipEntry[] = [];
  const substringMatch: FormulaChipEntry[] = [];
  const descMatch: FormulaChipEntry[] = [];

  for (const entry of scoped) {
    const nameLower = entry.doc.name.toLowerCase();
    if (nameLower.startsWith(trimmed)) {
      exactPrefix.push(entry);
    } else if (nameLower.includes(trimmed)) {
      substringMatch.push(entry);
    } else if (entry.doc.description.toLowerCase().includes(trimmed)) {
      descMatch.push(entry);
    }
  }

  return [...exactPrefix, ...substringMatch, ...descMatch].slice(0, limit);
}

const KNOWN_WRONG_SCOPE_HINTS: Record<string, string> = {
  attackBenefit: 'atkBenefit',
  AttackBenefit: 'atkBenefit',
  atkBenefit: 'AttackBenefit',
  HPBenefit: 'hpBenefit',
  hpBenefit: 'HPBenefit',
  DefenseBenefit: 'defBenefit',
  defBenefit: 'DefenseBenefit',
  DamageBonusBenefit: 'damageBonusBenefit',
  damageBonusBenefit: 'DamageBonusBenefit',
  CritRateBenefit: 'critRateBenefit',
  critRateBenefit: 'CritRateBenefit',
  CritDamageBenefit: 'critDamageBenefit',
  critDamageBenefit: 'CritDamageBenefit',
  DefenseShredBenefit: 'defShredBenefit',
  defShredBenefit: 'DefenseShredBenefit',
  ResistanceShredBenefit: 'resShredBenefit',
  resShredBenefit: 'ResistanceShredBenefit',
  EnergyRegenBenefit: 'energyRegenBenefit',
  energyRegenBenefit: 'EnergyRegenBenefit',
  TotalAnomalyBuildup: 'anomalyBuildup',
  TotalAnomalyDamage: 'anomalyDamage',
  FieldTime: 'fieldTime',
  fieldTime: 'FieldTime',
  Tags: 'tags',
  tags: 'Tags',
  'Tags.includes': 'tags.includes',
  'tags.includes': 'Tags.includes',
  exSpecialBuffUptime: 'EXSpecialBuffUptime',
  ultimateBuffUptime: 'UltimateBuffUptime',
};

const COMPARISON_OPS = new Set(['>=', '<=', '>', '<', '==', '!=', '===', '!==']);
const ADDITIVE_OPS = new Set(['+', '-']);
const BINARY_OPS_NEEDING_RHS = new Set([
  '+',
  '-',
  '*',
  '/',
  '>=',
  '<=',
  '>',
  '<',
  '==',
  '!=',
  '===',
  '!==',
  '&&',
  '||',
  '?',
  ':',
]);

function isOperandToken(token: FormulaToken | undefined): boolean {
  if (!token) return false;
  return (
    token.kind === 'number' ||
    token.kind === 'string' ||
    token.kind === 'identifier' ||
    token.text === ')' ||
    token.text === ']'
  );
}

function lintSingleScopeExpression(
  expression: string,
  scope: FormulaScope,
  symbolDocs: readonly FormulaSymbolDoc[],
  offsetDelta: number
): LintDiagnostic[] {
  const diagnostics: LintDiagnostic[] = [];
  if (!expression.trim()) return diagnostics;

  const teamVars = new Set<string>();
  const teamFuncs = new Set<string>();
  const perCharVars = new Set<string>();
  const perCharFuncs = new Set<string>();

  for (const doc of symbolDocs) {
    if (doc.scope === 'team' || doc.scope === 'both') {
      (doc.kind === 'function' ? teamFuncs : teamVars).add(doc.name);
    }
    if (doc.scope === 'perChar' || doc.scope === 'both') {
      (doc.kind === 'function' ? perCharFuncs : perCharVars).add(doc.name);
    }
  }

  const activeVars = scope === 'team' ? teamVars : perCharVars;
  const activeFuncs = scope === 'team' ? teamFuncs : perCharFuncs;
  const oppositeVars = scope === 'team' ? perCharVars : teamVars;
  const oppositeFuncs = scope === 'team' ? perCharFuncs : teamFuncs;

  const tokens = tokenizeFormula(expression);
  const nonWs = tokens.filter((t) => t.kind !== 'whitespace');

  // 1. Unknown characters & unclosed quotes
  for (const tok of nonWs) {
    if (tok.kind === 'unknown') {
      diagnostics.push({
        severity: 'error',
        code: 'SYNTAX_ERROR',
        message: `Unexpected character "${tok.text}".`,
        start: offsetDelta + tok.start,
        end: offsetDelta + tok.end,
      });
    } else if (tok.kind === 'string') {
      const first = tok.text[0];
      const last = tok.text[tok.text.length - 1];
      if (tok.text.length < 2 || first !== last) {
        diagnostics.push({
          severity: 'error',
          code: 'SYNTAX_ERROR',
          message: 'Unclosed string literal.',
          start: offsetDelta + tok.start,
          end: offsetDelta + tok.end,
        });
      }
    }
  }

  // 2. Balanced parens and brackets
  const parenStack: FormulaToken[] = [];
  for (const tok of nonWs) {
    if (tok.text === '(' || tok.text === '[') {
      parenStack.push(tok);
    } else if (tok.text === ')' || tok.text === ']') {
      const top = parenStack[parenStack.length - 1];
      const expected = tok.text === ')' ? '(' : '[';
      if (!top || top.text !== expected) {
        diagnostics.push({
          severity: 'error',
          code: 'SYNTAX_ERROR',
          message: `Unmatched closing "${tok.text}".`,
          start: offsetDelta + tok.start,
          end: offsetDelta + tok.end,
        });
      } else {
        parenStack.pop();
      }
    }
  }
  for (const unclosed of parenStack) {
    diagnostics.push({
      severity: 'error',
      code: 'SYNTAX_ERROR',
      message: `Unclosed "${unclosed.text}".`,
      start: offsetDelta + unclosed.start,
      end: offsetDelta + unclosed.end,
    });
  }

  // 3. Trailing / consecutive operator syntax errors & literal / 0
  if (nonWs.length > 0) {
    const first = nonWs[0]!;
    if (
      first.kind === 'operator' &&
      first.text !== '-' &&
      first.text !== '+' &&
      first.text !== '!'
    ) {
      diagnostics.push({
        severity: 'error',
        code: 'SYNTAX_ERROR',
        message: `Expression cannot start with operator "${first.text}".`,
        start: offsetDelta + first.start,
        end: offsetDelta + first.end,
      });
    }
    const last = nonWs[nonWs.length - 1]!;
    if (last.kind === 'operator' && BINARY_OPS_NEEDING_RHS.has(last.text)) {
      diagnostics.push({
        severity: 'error',
        code: 'SYNTAX_ERROR',
        message: `Trailing operator "${last.text}" is missing an operand.`,
        start: offsetDelta + last.start,
        end: offsetDelta + last.end,
      });
    }
  }

  for (let i = 0; i < nonWs.length - 1; i++) {
    const cur = nonWs[i]!;
    const nxt = nonWs[i + 1]!;
    if (
      cur.kind === 'operator' &&
      nxt.kind === 'operator' &&
      nxt.text !== '-' &&
      nxt.text !== '+' &&
      nxt.text !== '!'
    ) {
      diagnostics.push({
        severity: 'error',
        code: 'SYNTAX_ERROR',
        message: `Unexpected operator sequence "${cur.text} ${nxt.text}".`,
        start: offsetDelta + nxt.start,
        end: offsetDelta + nxt.end,
      });
    }
    if (cur.text === '/' && nxt.kind === 'number' && Number(nxt.text) === 0) {
      diagnostics.push({
        severity: 'warning',
        code: 'POTENTIAL_DIV_BY_ZERO',
        message: 'Division by literal 0.',
        start: offsetDelta + cur.start,
        end: offsetDelta + nxt.end,
      });
    }
  }

  // 4. Identifier & function scope validation + sub-expression PerChar/MaxChar linting
  for (let i = 0; i < nonWs.length; i++) {
    const tok = nonWs[i]!;
    if (tok.kind === 'function') {
      if (!activeFuncs.has(tok.text)) {
        if (oppositeFuncs.has(tok.text) || tok.text in KNOWN_WRONG_SCOPE_HINTS) {
          const hint = KNOWN_WRONG_SCOPE_HINTS[tok.text];
          diagnostics.push({
            severity: 'error',
            code: 'WRONG_SCOPE_IDENTIFIER',
            message: `Function "${tok.text}" is not valid in ${scope} scope${hint ? ` — use "${hint}"` : ''}.`,
            start: offsetDelta + tok.start,
            end: offsetDelta + tok.end,
            suggestion: hint,
          });
        } else {
          diagnostics.push({
            severity: 'error',
            code: 'UNKNOWN_FUNCTION',
            message: `Unknown function "${tok.text}" in ${scope} scope.`,
            start: offsetDelta + tok.start,
            end: offsetDelta + tok.end,
          });
        }
      }

      // Recurse into PerChar('...') / MaxChar('...')
      if (
        scope === 'team' &&
        (tok.text === 'PerChar' || tok.text === 'MaxChar')
      ) {
        const openParen = nonWs[i + 1];
        const argTok = nonWs[i + 2];
        if (openParen?.text === '(' && argTok?.kind === 'string' && argTok.text.length >= 2) {
          const inner = argTok.text.slice(1, -1);
          const innerDiagnostics = lintSingleScopeExpression(
            inner,
            'perChar',
            symbolDocs,
            offsetDelta + argTok.start + 1
          );
          diagnostics.push(...innerDiagnostics);
        }
      }
    } else if (tok.kind === 'identifier') {
      if (!activeVars.has(tok.text)) {
        if (
          oppositeVars.has(tok.text) ||
          tok.text in KNOWN_WRONG_SCOPE_HINTS
        ) {
          const hint = KNOWN_WRONG_SCOPE_HINTS[tok.text];
          diagnostics.push({
            severity: 'error',
            code: 'WRONG_SCOPE_IDENTIFIER',
            message: `"${tok.text}" is not valid in ${scope} scope${hint ? ` — use "${hint}"` : ''}.`,
            start: offsetDelta + tok.start,
            end: offsetDelta + tok.end,
            suggestion: hint,
          });
        } else {
          diagnostics.push({
            severity: 'error',
            code: 'UNKNOWN_IDENTIFIER',
            message: `Unknown identifier "${tok.text}" in ${scope} scope.`,
            start: offsetDelta + tok.start,
            end: offsetDelta + tok.end,
          });
        }
      }
    }
  }

  // 5. Precedence check: additive (+/-) at same paren depth as unparenthesized comparison
  // Example: `CritDamageBenefit*0.6 + NumDefensiveAssist >= 2`
  let depth = 0;
  interface DepthState {
    hasAdditiveBeforeCmp: boolean;
    segmentStartIdx: number;
  }
  const depthStack: Map<number, DepthState> = new Map();
  const getDepthState = (d: number): DepthState => {
    let st = depthStack.get(d);
    if (!st) {
      st = { hasAdditiveBeforeCmp: false, segmentStartIdx: 0 };
      depthStack.set(d, st);
    }
    return st;
  };
  getDepthState(0);

  for (let i = 0; i < nonWs.length; i++) {
    const tok = nonWs[i]!;
    if (tok.text === '(' || tok.text === '[') {
      depth++;
      depthStack.set(depth, { hasAdditiveBeforeCmp: false, segmentStartIdx: i + 1 });
      continue;
    }
    if (tok.text === ')' || tok.text === ']') {
      depthStack.delete(depth);
      depth = Math.max(0, depth - 1);
      continue;
    }

    const st = getDepthState(depth);

    if (tok.text === ',' || tok.text === '?' || tok.text === ':' || tok.text === '&&' || tok.text === '||') {
      st.hasAdditiveBeforeCmp = false;
      st.segmentStartIdx = i + 1;
      continue;
    }

    if (ADDITIVE_OPS.has(tok.text) && isOperandToken(nonWs[i - 1])) {
      st.hasAdditiveBeforeCmp = true;
      st.segmentStartIdx = i + 1;
      continue;
    }

    if (COMPARISON_OPS.has(tok.text)) {
      // Find end of RHS comparison operand at same depth
      let rhsEndIdx = i + 1;
      let innerDepth = 0;
      while (rhsEndIdx < nonWs.length) {
        const t = nonWs[rhsEndIdx]!;
        if (t.text === '(' || t.text === '[') {
          innerDepth++;
        } else if (t.text === ')' || t.text === ']') {
          if (innerDepth === 0) break;
          innerDepth--;
        } else if (
          innerDepth === 0 &&
          (ADDITIVE_OPS.has(t.text) ||
            t.text === '?' ||
            t.text === ':' ||
            t.text === ',' ||
            t.text === '&&' ||
            t.text === '||')
        ) {
          break;
        }
        rhsEndIdx++;
      }

      const lhsTok = nonWs[st.segmentStartIdx];
      const rhsTok = nonWs[rhsEndIdx - 1];

      // Check if an additive operator exists after this comparison before lower-precedence boundary
      let hasAdditiveAfterCmp = false;
      if (rhsEndIdx < nonWs.length && ADDITIVE_OPS.has(nonWs[rhsEndIdx]!.text)) {
        hasAdditiveAfterCmp = true;
      }

      if ((st.hasAdditiveBeforeCmp || hasAdditiveAfterCmp) && lhsTok && rhsTok) {
        const cmpSlice = expression.slice(lhsTok.start, rhsTok.end);
        diagnostics.push({
          severity: 'warning',
          code: 'PRECEDENCE_ADD_COMPARISON',
          message: `Addition binds tighter than "${tok.text}". Wrap "${cmpSlice}" in parentheses so it evaluates before adding.`,
          start: offsetDelta + lhsTok.start,
          end: offsetDelta + rhsTok.end,
          suggestion: `(${cmpSlice})`,
        });
      }
      st.hasAdditiveBeforeCmp = false;
    }
  }

  // 6. Precedence check: additive (+/-) before unparenthesized ternary (? :)
  // Example: `0.2 + (NumAttack >= 2) ? 0.5 : 0` -> `0.2 + ((NumAttack >= 2) ? 0.5 : 0)`
  depth = 0;
  const ternaryDepthAdditiveStart = new Map<number, number>();
  for (let i = 0; i < nonWs.length; i++) {
    const tok = nonWs[i]!;
    if (tok.text === '(' || tok.text === '[') {
      depth++;
      ternaryDepthAdditiveStart.delete(depth);
      continue;
    }
    if (tok.text === ')' || tok.text === ']') {
      ternaryDepthAdditiveStart.delete(depth);
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (tok.text === ',') {
      ternaryDepthAdditiveStart.delete(depth);
      continue;
    }
    if (ADDITIVE_OPS.has(tok.text) && isOperandToken(nonWs[i - 1])) {
      ternaryDepthAdditiveStart.set(depth, i + 1);
      continue;
    }
    if (tok.text === '?') {
      const condStartIdx = ternaryDepthAdditiveStart.get(depth);
      if (condStartIdx !== undefined && condStartIdx < i) {
        // Find matching ':' and end of false branch at same depth
        let innerD = 0;
        let ternaryDepth = 1;
        let endIdx = i + 1;
        while (endIdx < nonWs.length) {
          const t = nonWs[endIdx]!;
          if (t.text === '(' || t.text === '[') innerD++;
          else if (t.text === ')' || t.text === ']') {
            if (innerD === 0) break;
            innerD--;
          } else if (innerD === 0) {
            if (t.text === '?') ternaryDepth++;
            else if (t.text === ':') ternaryDepth--;
            else if (ternaryDepth <= 0 && (t.text === ',' || ADDITIVE_OPS.has(t.text))) {
              break;
            }
          }
          endIdx++;
        }
        const startTok = nonWs[condStartIdx];
        const endTok = nonWs[endIdx - 1];
        if (startTok && endTok && ternaryDepth <= 0) {
          const ternarySlice = expression.slice(startTok.start, endTok.end);
          diagnostics.push({
            severity: 'warning',
            code: 'PRECEDENCE_ADD_TERNARY',
            message: `Addition binds tighter than ternary "?:". Wrap "${ternarySlice}" in parentheses.`,
            start: offsetDelta + startTok.start,
            end: offsetDelta + endTok.end,
            suggestion: `(${ternarySlice})`,
          });
        }
      }
      ternaryDepthAdditiveStart.delete(depth);
    }
  }

  return diagnostics;
}

export function lintFormulaFallback(
  expression: string,
  scope: FormulaScope = 'team',
  symbolDocs: readonly FormulaSymbolDoc[] = DEFAULT_FORMULA_SYMBOL_DOCS
): LintDiagnostic[] {
  return lintSingleScopeExpression(expression, scope, symbolDocs, 0);
}

export function applyDiagnosticSuggestion(
  expression: string,
  diagnostic: LintDiagnostic
): string {
  if (!diagnostic.suggestion) return expression;

  const start = Math.max(0, Math.min(diagnostic.start, expression.length));
  const end = Math.max(start, Math.min(diagnostic.end, expression.length));

  // If external linter supplies the full rewritten expression even with a sub-range span
  if (
    (start > 0 || end < expression.length) &&
    diagnostic.suggestion.startsWith(expression.slice(0, start)) &&
    diagnostic.suggestion.endsWith(expression.slice(end)) &&
    diagnostic.suggestion.length >= expression.length
  ) {
    return diagnostic.suggestion;
  }

  return `${expression.slice(0, start)}${diagnostic.suggestion}${expression.slice(end)}`;
}
