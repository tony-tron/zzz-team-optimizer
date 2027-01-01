import type {
  AgentInvestment,
  Attribute,
  Character,
  CompactTeamSummary,
  EffectBlock,
  EndgameBreakdownContext,
  EndgameBuffOptionEvaluation,
  EndgameEffectEvaluation,
  EndgameStageBreakdown,
  EngineComputeStats,
  EngineOverrides,
  Specialty,
  TeamAgentInvestmentBreakdown,
  TeamFilterQuery,
  TeamQueryResult,
  TeamScoreBreakdown,
} from '@/types';
import {
  cloneMask,
  createMask,
  hasBit,
  intersects,
  isSubset,
  maskFromIndices,
  setBit,
  wordsForCount,
} from './bitset';
import {
  resolveEngineConstant,
  type CalibrationOverrides,
} from './calibration';
import {
  buildBossStunProfileFormula,
  compileEffectBlocks,
  previewEffectBlock,
  type CompileEffectOptions,
} from './effectCompiler';
import {
  buildCharRuntimeParams,
  clearFormulaCacheContext,
  createFormulaCacheContext,
  defaultInvestmentForCharacter,
  evalAgentPredicate,
  formatInvestmentSummaryLabel,
  getEffectiveAgentInvestment,
  isAdditionalAbilityActive,
  isFreeInvestmentCharacter,
  orderTeamIndices,
  TeamInstance,
  type CharRuntimeParams,
  type FormulaCacheContext,
} from './team';

export function roundToQuarter(value: number): number {
  const rounded = Math.round(value * 4) / 4;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function roundToCent(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function roundToMillis(value: number): number {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function evaluateEffectBlocksBreakdown(
  blocks: readonly EffectBlock[],
  team: TeamInstance,
  compileOptions?: CompileEffectOptions
): {
  evaluations: EndgameEffectEvaluation[];
  rawTotal: number;
  roundedTotal: number;
} {
  let rawTotal = 0;
  const evaluations: EndgameEffectEvaluation[] = blocks.map((block, index) => {
    const enabled = block.enabled !== false;
    const preview = previewEffectBlock(block, compileOptions);
    const rawVal = enabled
      ? compileEffectBlocks([block], compileOptions)(team)
      : 0;
    const rawScore = Object.is(rawVal, -0) ? 0 : rawVal;
    const score = roundToMillis(rawScore);
    rawTotal += rawScore;
    return {
      index,
      ...(block.id !== undefined ? { id: block.id } : {}),
      ...(block.label !== undefined ? { label: block.label } : {}),
      type: block.type,
      enabled,
      rawScore,
      score,
      compiledFormula: preview.compiledFormula,
      summary: preview.summary,
    };
  });

  return {
    evaluations,
    rawTotal,
    roundedTotal: roundToMillis(rawTotal),
  };
}

export function computeEndgameStageBreakdown(
  team: TeamInstance,
  baseStrength: number,
  stageContext: EndgameBreakdownContext,
  calibrationOverrides?: CalibrationOverrides
): EndgameStageBreakdown {
  const { slot } = stageContext;
  const resistantDmgPct = slot.resistantDmgPct === 40 ? 40 : 20;
  const stunDurationSec =
    typeof slot.stunDurationSec === 'number' &&
    Number.isFinite(slot.stunDurationSec) &&
    slot.stunDurationSec > 0
      ? slot.stunDurationSec
      : 12;
  const stunDmgMultPct =
    typeof slot.stunDmgMultPct === 'number' &&
    Number.isFinite(slot.stunDmgMultPct)
      ? slot.stunDmgMultPct
      : 150;
  const dazeBarPct =
    typeof slot.dazeBarPct === 'number' &&
    Number.isFinite(slot.dazeBarPct) &&
    slot.dazeBarPct > 0
      ? slot.dazeBarPct
      : 100;

  const weakRaw =
    slot.weak.length > 0
      ? compileEffectBlocks(
          [{ type: 'elementMod', weak: slot.weak, resistant: [] }],
          { calibrationOverrides }
        )(team)
      : 0;
  const resistantRaw =
    slot.resistant.length > 0
      ? compileEffectBlocks(
          [
            {
              type: 'elementMod',
              weak: [],
              resistant: slot.resistant,
              resistantDmgPct,
            },
          ],
          { calibrationOverrides }
        )(team)
      : 0;
  const elementRaw = weakRaw + resistantRaw;

  const weakBonus = roundToMillis(weakRaw);
  const resistantPenalty = roundToMillis(resistantRaw);
  const elementMatchupTotal = roundToMillis(elementRaw);

  const stunProfileRaw = team.evalBossStunProfile(
    stunDurationSec,
    stunDmgMultPct,
    dazeBarPct
  );
  const stunProfileDelta = roundToMillis(stunProfileRaw);
  const stunProfileFormula = buildBossStunProfileFormula(
    stunDurationSec,
    stunDmgMultPct,
    dazeBarPct
  );

  const stageEffectsEval = evaluateEffectBlocksBreakdown(slot.effects, team, {
    calibrationOverrides,
    bossStunProfile: { stunDurationSec, stunDmgMultPct },
  });
  const slotBonus = roundToMillis(
    elementRaw + stunProfileRaw + stageEffectsEval.rawTotal
  );

  const buffOptionEvals: EndgameBuffOptionEvaluation[] = (
    stageContext.buffOptions ?? []
  ).map((opt) => {
    const optEval = evaluateEffectBlocksBreakdown(opt.effects, team, {
      calibrationOverrides,
    });
    const rawScore = optEval.roundedTotal;
    const clampedScore = rawScore > 0 ? rawScore : 0;
    const isChosen =
      stageContext.chosenBuffOptionId !== undefined &&
      opt.id === stageContext.chosenBuffOptionId;
    return {
      id: opt.id,
      name: opt.name,
      ...(opt.description !== undefined ? { description: opt.description } : {}),
      isChosen,
      rawScore,
      clampedScore,
      effects: optEval.evaluations,
    };
  });

  const chosenOpt = buffOptionEvals.find((o) => o.isChosen);
  const chosenBuffBonus = chosenOpt ? chosenOpt.clampedScore : 0;
  const effectiveStrength = roundToMillis(
    baseStrength + slotBonus + chosenBuffBonus
  );

  return {
    slotId: slot.id,
    slotName: slot.name,
    ...(slot.bossName !== undefined ? { bossName: slot.bossName } : {}),
    weak: [...slot.weak],
    resistant: [...slot.resistant],
    resistantDmgPct,
    stunDurationSec,
    stunDmgMultPct,
    dazeBarPct,
    stunProfileDelta,
    stunProfileFormula,
    weakBonus,
    resistantPenalty,
    elementMatchupTotal,
    stageEffects: stageEffectsEval.evaluations,
    stageEffectsTotal: stageEffectsEval.roundedTotal,
    slotBonus,
    ...(chosenOpt
      ? {
          chosenBuffOptionId: chosenOpt.id,
          chosenBuffOptionName: chosenOpt.name,
        }
      : stageContext.chosenBuffOptionId !== undefined
        ? { chosenBuffOptionId: stageContext.chosenBuffOptionId }
        : {}),
    chosenBuffBonus,
    buffOptions: buffOptionEvals,
    effectiveStrength,
  };
}

export function roundHalfAwayToQuarter(value: number): number {
  const sign = value < 0 ? -1 : 1;
  const rounded = (sign * Math.round(Math.abs(value) * 4)) / 4;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function evaluateExtraSynergy(
  agent: Character,
  teammates: readonly [Character, Character]
): number {
  const rule = agent.extraSynergy;
  if (!rule) return 0;
  let matches = 0;
  if (evalAgentPredicate(rule.condition, teammates[0])) matches++;
  if (evalAgentPredicate(rule.condition, teammates[1])) matches++;
  if (matches === 0) return 0;
  if (matches === 1) return rule.bonuses[0];
  return rule.bonuses[0] + rule.bonuses[1];
}

export function computeSum5Penalties(
  totalDamageFocus: number,
  totalFieldTime: number,
  engineOverrides?: EngineOverrides
): {
  damageFocusPenalty: number;
  fieldTimePenalty: number;
  sum5Penalties: number;
} {
  const damageFocusFloor = resolveEngineConstant(
    'damageFocusPenaltyFloor',
    engineOverrides
  );
  const fieldTimeIntercept = resolveEngineConstant(
    'fieldTimePenaltyIntercept',
    engineOverrides
  );
  const fieldTimeSlope = resolveEngineConstant(
    'fieldTimePenaltySlope',
    engineOverrides
  );
  const damageFocusPenalty = roundToCent(
    Math.min(0, totalDamageFocus - damageFocusFloor)
  );
  const fieldTimePenalty =
    totalFieldTime <= 0
      ? -1
      : roundToCent(
          Math.min(0, fieldTimeIntercept - totalFieldTime * fieldTimeSlope)
        );
  return {
    damageFocusPenalty,
    fieldTimePenalty,
    sum5Penalties: roundToCent(damageFocusPenalty + fieldTimePenalty),
  };
}

export function computeTeamScoreBreakdown(
  trio: readonly [CharRuntimeParams, CharRuntimeParams, CharRuntimeParams],
  universalEffects: readonly EffectBlock[] = [],
  options?: {
    teamId?: number;
    cacheCtx?: FormulaCacheContext;
    rosterSize?: number;
    highlightedIds?: ReadonlySet<string>;
    includeTeamStats?: boolean;
    universalEvaluator?: (team: TeamInstance) => number;
    calibrationOverrides?: CalibrationOverrides;
    engineOverrides?: EngineOverrides;
    stageContext?: EndgameBreakdownContext;
  }
): TeamScoreBreakdown {
  const cacheCtx = options?.cacheCtx ?? createFormulaCacheContext();
  const rosterSize = options?.rosterSize ?? 3;
  const team = new TeamInstance(
    trio[0],
    trio[1],
    trio[2],
    cacheCtx,
    rosterSize,
    options?.engineOverrides
  );

  const c0 = trio[0].character;
  const c1 = trio[1].character;
  const c2 = trio[2].character;

  // Sum 1: Base Strength (roundToCent)
  const sum1ByAgent: [number, number, number] = [
    c0.baseStrength,
    c1.baseStrength,
    c2.baseStrength,
  ];
  const sum1BaseStrength = roundToCent(
    sum1ByAgent[0] + sum1ByAgent[1] + sum1ByAgent[2]
  );

  // Sum 2: Additional Ability Synergy (roundToCent)
  const sum2Activated: [boolean, boolean, boolean] = [
    isAdditionalAbilityActive(c0, [c1, c2]),
    isAdditionalAbilityActive(c1, [c0, c2]),
    isAdditionalAbilityActive(c2, [c0, c1]),
  ];
  const sum2RawByAgent: [number, number, number] = [
    sum2Activated[0] ? trio[0].evalSynergyBonus(team) : 0,
    sum2Activated[1] ? trio[1].evalSynergyBonus(team) : 0,
    sum2Activated[2] ? trio[2].evalSynergyBonus(team) : 0,
  ];
  const sum2Synergy = roundToCent(
    sum2RawByAgent[0] + sum2RawByAgent[1] + sum2RawByAgent[2]
  );

  // Sum 3a: Character Extra Synergy (respecting investment tagsToAdd via effectiveCharacter)
  const ec0 = trio[0].effectiveCharacter;
  const ec1 = trio[1].effectiveCharacter;
  const ec2 = trio[2].effectiveCharacter;
  const sum3aByAgent: [number, number, number] = [
    evaluateExtraSynergy(ec0, [ec1, ec2]),
    evaluateExtraSynergy(ec1, [ec0, ec2]),
    evaluateExtraSynergy(ec2, [ec0, ec1]),
  ];
  const sum3aCharacterExtraSynergy = roundToCent(
    sum3aByAgent[0] + sum3aByAgent[1] + sum3aByAgent[2]
  );

  // Sum 3b: Team Synergy (roundToCent)
  const sum3bRawByAgent: [number, number, number] = [
    trio[0].evalTeamSynergy(team),
    trio[1].evalTeamSynergy(team),
    trio[2].evalTeamSynergy(team),
  ];
  const sum3bTeamSynergy = roundToCent(
    sum3bRawByAgent[0] + sum3bRawByAgent[1] + sum3bRawByAgent[2]
  );
  const sum3ExtraSynergy = roundToCent(
    sum3aCharacterExtraSynergy + sum3bTeamSynergy
  );

  // Sum 4: Universal Buff (roundToCent)
  const evalUniversal =
    options?.universalEvaluator ??
    compileEffectBlocks(universalEffects, {
      calibrationOverrides: options?.calibrationOverrides,
    });
  const sum4UniversalBuff = roundToCent(evalUniversal(team));

  // Sum 5: Actual TotalDamageFocus (derived) & FieldTime penalties (roundToCent)
  const totalDamageFocus =
    trio[0].damageFocus + trio[1].damageFocus + trio[2].damageFocus;
  const totalFieldTime =
    trio[0].fieldTime + trio[1].fieldTime + trio[2].fieldTime;
  const { damageFocusPenalty, fieldTimePenalty, sum5Penalties } =
    computeSum5Penalties(
      totalDamageFocus,
      totalFieldTime,
      options?.engineOverrides
    );

  // Sum 6: Mindscapes & Signature W-Engines (roundToCent per agent & total)
  const sumInvestmentByAgent: [number, number, number] = [
    trio[0].hasActiveInvestment ? roundToCent(trio[0].evalInvestment(team)) : 0,
    trio[1].hasActiveInvestment ? roundToCent(trio[1].evalInvestment(team)) : 0,
    trio[2].hasActiveInvestment ? roundToCent(trio[2].evalInvestment(team)) : 0,
  ];
  const sumInvestment = roundToCent(
    sumInvestmentByAgent[0] + sumInvestmentByAgent[1] + sumInvestmentByAgent[2]
  );

  const buildAgentInvestmentDetail = (
    param: CharRuntimeParams,
    totalDelta: number
  ): TeamAgentInvestmentBreakdown => {
    const inv = param.resolvedInvestment;
    const hasPotentials = inv.baseline.potential !== undefined;
    const isModified =
      inv.effective.mindscape !== inv.baseline.mindscape ||
      inv.effective.wEnginePhase !== inv.baseline.wEnginePhase ||
      inv.effective.hasSigWEngine !== inv.baseline.hasSigWEngine ||
      inv.effective.potential !== inv.baseline.potential ||
      inv.activeEntries.length > 0;
    return {
      characterId: param.character.id,
      rank: inv.rank,
      baselineMindscape: inv.baseline.mindscape,
      baselineWEnginePhase: inv.baseline.wEnginePhase,
      baselineHasSigWEngine: inv.baseline.hasSigWEngine,
      ...(hasPotentials ? { baselinePotential: inv.baseline.potential } : {}),
      mindscape: inv.effective.mindscape,
      wEnginePhase: inv.effective.wEnginePhase,
      hasSigWEngine: inv.effective.hasSigWEngine,
      ...(hasPotentials
        ? { potential: inv.effective.potential, hasPotentials: true }
        : {}),
      isModified,
      summaryLabel: formatInvestmentSummaryLabel(
        inv.rank,
        inv.effective,
        inv.baseline
      ),
      totalDelta,
      entries: param.evalInvestmentEntries(team),
    };
  };

  const investmentDetailsByAgent: [
    TeamAgentInvestmentBreakdown,
    TeamAgentInvestmentBreakdown,
    TeamAgentInvestmentBreakdown,
  ] = [
    buildAgentInvestmentDetail(trio[0], sumInvestmentByAgent[0]),
    buildAgentInvestmentDetail(trio[1], sumInvestmentByAgent[1]),
    buildAgentInvestmentDetail(trio[2], sumInvestmentByAgent[2]),
  ];

  const totalStrength = roundToCent(
    sum1BaseStrength +
      sum2Synergy +
      sum3ExtraSynergy +
      sum4UniversalBuff +
      sum5Penalties +
      sumInvestment
  );

  let highlightedCount = 0;
  if (options?.highlightedIds) {
    if (options.highlightedIds.has(c0.id)) highlightedCount++;
    if (options.highlightedIds.has(c1.id)) highlightedCount++;
    if (options.highlightedIds.has(c2.id)) highlightedCount++;
  }

  return {
    teamId: options?.teamId ?? 0,
    characterIds: [c0.id, c1.id, c2.id],
    totalStrength,

    sum1BaseStrength,
    sum1ByAgent,

    sum2Synergy,
    sum2Activated,
    sum2RawByAgent,

    sum3ExtraSynergy,
    sum3aCharacterExtraSynergy,
    sum3aByAgent,
    sum3bTeamSynergy,
    sum3bRawByAgent,

    sum4UniversalBuff,

    sum5Penalties,
    damageFocusPenalty,
    fieldTimePenalty,
    totalDamageFocus,
    totalFieldTime,

    sumInvestment,
    sumInvestmentByAgent,
    investmentDetailsByAgent,

    damageCrowdingFactor: team.DamageCrowdingFactor,
    highlightedCount,
    ...(options?.stageContext
      ? {
          endgameStage: computeEndgameStageBreakdown(
            team,
            totalStrength,
            options.stageContext,
            options.calibrationOverrides
          ),
        }
      : {}),
    ...(options?.includeTeamStats
      ? { teamStats: team.toStatsSnapshot() }
      : {}),
  };
}

export interface OptimizerEngineInitOptions {
  investments?: Readonly<Record<string, AgentInvestment>>;
  applyInvestments?: boolean;
  calibrationOverrides?: CalibrationOverrides;
  engineOverrides?: EngineOverrides;
}

export class OptimizerEngine {
  private characters: Character[] = [];
  private charParams: CharRuntimeParams[] = [];
  private charIndexById = new Map<string, number>();
  private wordCount = 1;

  private builtMask: Uint32Array = createMask(1);
  private releasedMask: Uint32Array = createMask(1);
  private allMask: Uint32Array = createMask(1);
  private attributeMasks = new Map<Attribute, Uint32Array>();
  private specialtyMasks = new Map<Specialty, Uint32Array>();
  private searchHaystacks: string[] = [];

  private universalEffects: EffectBlock[] = [];
  private universalEvaluator: (team: TeamInstance) => number = () => 0;
  private metaStrengthThreshold = 12;
  private investments: Readonly<Record<string, AgentInvestment>> = {};
  private applyInvestments = true;
  private calibrationOverrides?: CalibrationOverrides;
  private engineOverrides?: EngineOverrides;

  private readonly cacheCtx: FormulaCacheContext = createFormulaCacheContext();
  private mutationVersion = 0;

  private totalCombinations = 0;
  private teamCharIndices: Uint16Array = new Uint16Array(0);
  private teamMasksFlat: Uint32Array = new Uint32Array(0);
  private teamStrengths: Float64Array = new Float64Array(0);
  private charTeamIds: Int32Array[] = [];
  private sortedValidTeamIds: Int32Array = new Int32Array(0);
  private sortedValidStrengths: Float64Array = new Float64Array(0);
  private sortedValidMasksFlat: Uint32Array = new Uint32Array(0);
  private sortedValidCharIndices: Uint16Array = new Uint16Array(0);

  private trialM0W1ParamsVersion = -1;
  private trialM0W1CharParams: CharRuntimeParams[] | null = null;
  private trialM0W1CacheCtx: FormulaCacheContext | null = null;
  private trialM0W1ScoresVersion = -1;
  private trialM0W1TeamStrengths: Float64Array | null = null;
  private trialM0W1SortedValidTeamIds: Int32Array | null = null;

  init(
    characters: readonly Character[],
    builtIds: readonly string[],
    universalEffects: readonly EffectBlock[] = [],
    metaStrengthThreshold = 12,
    options?: OptimizerEngineInitOptions
  ): EngineComputeStats {
    const t0 = performance.now();
    this.mutationVersion++;
    this.characters = characters.slice();
    const n = this.characters.length;
    this.wordCount = wordsForCount(n);

    this.investments = options?.investments ? { ...options.investments } : {};
    this.applyInvestments = options?.applyInvestments ?? true;
    this.calibrationOverrides = options?.calibrationOverrides;
    this.engineOverrides = options?.engineOverrides;

    this.charIndexById.clear();
    this.charParams = new Array(n);
    this.searchHaystacks = new Array(n);
    for (let i = 0; i < n; i++) {
      const char = this.characters[i]!;
      this.charIndexById.set(char.id, i);
      this.charParams[i] = buildCharRuntimeParams(char, i, {
        investment: this.investments[char.id],
        applyInvestments: this.applyInvestments,
        calibrationOverrides: this.calibrationOverrides,
        engineOverrides: this.engineOverrides,
      });
      this.searchHaystacks[i] = `${char.name.toLowerCase()} ${char.id.toLowerCase()}`;
    }

    clearFormulaCacheContext(this.cacheCtx);
    this.universalEffects = universalEffects.slice();
    this.universalEvaluator = compileEffectBlocks(this.universalEffects, {
      calibrationOverrides: this.calibrationOverrides,
    });
    this.metaStrengthThreshold = metaStrengthThreshold;

    this.rebuildStaticMasks();
    this.setBuiltIds(builtIds);

    const totalCombinations = n >= 3 ? (n * (n - 1) * (n - 2)) / 6 : 0;
    this.totalCombinations = totalCombinations;
    this.teamCharIndices = new Uint16Array(totalCombinations * 3);
    this.teamMasksFlat = new Uint32Array(totalCombinations * this.wordCount);
    this.teamStrengths = new Float64Array(totalCombinations);

    const perCharTeamCounts = new Int32Array(n);
    const maxTeamsPerChar = n >= 3 ? ((n - 1) * (n - 2)) / 2 : 0;
    this.charTeamIds = Array.from(
      { length: n },
      () => new Int32Array(maxTeamsPerChar)
    );

    let teamId = 0;
    for (let i = 0; i < n - 2; i++) {
      const iWord = i >>> 5;
      const iBit = 1 << (i & 31);
      for (let j = i + 1; j < n - 1; j++) {
        const jWord = j >>> 5;
        const jBit = 1 << (j & 31);
        for (let k = j + 1; k < n; k++) {
          const kWord = k >>> 5;
          const kBit = 1 << (k & 31);

          const maskOffset = teamId * this.wordCount;
          this.teamMasksFlat[maskOffset + iWord]! |= iBit;
          this.teamMasksFlat[maskOffset + jWord]! |= jBit;
          this.teamMasksFlat[maskOffset + kWord]! |= kBit;

          this.charTeamIds[i]![perCharTeamCounts[i]++] = teamId;
          this.charTeamIds[j]![perCharTeamCounts[j]++] = teamId;
          this.charTeamIds[k]![perCharTeamCounts[k]++] = teamId;

          this.scoreAndStoreTeam(teamId, i, j, k);
          teamId++;
        }
      }
    }

    this.rebuildSortedValidTeamIds();
    const computeTimeMs = performance.now() - t0;

    return {
      totalCharacters: n,
      totalCombinations,
      validTeamsCount: this.sortedValidTeamIds.length,
      computeTimeMs,
    };
  }

  private scoreAndStoreTeam(
    teamId: number,
    i: number,
    j: number,
    k: number
  ): void {
    const ordered = orderTeamIndices([i, j, k], this.charParams);
    const baseOffset = teamId * 3;
    this.teamCharIndices[baseOffset] = ordered[0];
    this.teamCharIndices[baseOffset + 1] = ordered[1];
    this.teamCharIndices[baseOffset + 2] = ordered[2];

    const p0 = this.charParams[ordered[0]]!;
    const p1 = this.charParams[ordered[1]]!;
    const p2 = this.charParams[ordered[2]]!;

    const strength = this.computeFastStrength(p0, p1, p2);
    this.teamStrengths[teamId] = strength;
  }

  private computeFastStrength(
    p0: CharRuntimeParams,
    p1: CharRuntimeParams,
    p2: CharRuntimeParams
  ): number {
    const team = new TeamInstance(
      p0,
      p1,
      p2,
      this.cacheCtx,
      this.characters.length,
      this.engineOverrides
    );
    return this.computeFastStrengthForTeam(team, p0, p1, p2);
  }

  private computeFastStrengthForTeam(
    team: TeamInstance,
    p0: CharRuntimeParams,
    p1: CharRuntimeParams,
    p2: CharRuntimeParams
  ): number {
    const c0 = p0.character;
    const c1 = p1.character;
    const c2 = p2.character;

    const sum1 = roundToCent(c0.baseStrength + c1.baseStrength + c2.baseStrength);

    let sum2Raw = 0;
    if (isAdditionalAbilityActive(c0, [c1, c2])) {
      sum2Raw += p0.evalSynergyBonus(team);
    }
    if (isAdditionalAbilityActive(c1, [c0, c2])) {
      sum2Raw += p1.evalSynergyBonus(team);
    }
    if (isAdditionalAbilityActive(c2, [c0, c1])) {
      sum2Raw += p2.evalSynergyBonus(team);
    }
    const sum2 = roundToCent(sum2Raw);

    const ec0 = p0.effectiveCharacter;
    const ec1 = p1.effectiveCharacter;
    const ec2 = p2.effectiveCharacter;
    const sum3a = roundToCent(
      evaluateExtraSynergy(ec0, [ec1, ec2]) +
        evaluateExtraSynergy(ec1, [ec0, ec2]) +
        evaluateExtraSynergy(ec2, [ec0, ec1])
    );

    const sum3b = roundToCent(
      p0.evalTeamSynergy(team) +
        p1.evalTeamSynergy(team) +
        p2.evalTeamSynergy(team)
    );
    const sum3 = roundToCent(sum3a + sum3b);

    const sum4 = roundToCent(this.universalEvaluator(team));

    const totalDamageFocus = p0.damageFocus + p1.damageFocus + p2.damageFocus;
    const totalFieldTime = p0.fieldTime + p1.fieldTime + p2.fieldTime;
    const { sum5Penalties: sum5 } = computeSum5Penalties(
      totalDamageFocus,
      totalFieldTime,
      this.engineOverrides
    );

    let sumInv = 0;
    if (
      p0.hasActiveInvestment ||
      p1.hasActiveInvestment ||
      p2.hasActiveInvestment
    ) {
      const inv0 = p0.hasActiveInvestment ? roundToCent(p0.evalInvestment(team)) : 0;
      const inv1 = p1.hasActiveInvestment ? roundToCent(p1.evalInvestment(team)) : 0;
      const inv2 = p2.hasActiveInvestment ? roundToCent(p2.evalInvestment(team)) : 0;
      sumInv = roundToCent(inv0 + inv1 + inv2);
    }

    return roundToCent(sum1 + sum2 + sum3 + sum4 + sum5 + sumInv);
  }

  private rebuildStaticMasks(): void {
    const n = this.characters.length;
    this.allMask = createMask(this.wordCount);
    this.releasedMask = createMask(this.wordCount);
    this.attributeMasks.clear();
    this.specialtyMasks.clear();

    for (let i = 0; i < n; i++) {
      const char = this.characters[i]!;
      setBit(this.allMask, i);
      if (char.released) {
        setBit(this.releasedMask, i);
      }

      let attrMask = this.attributeMasks.get(char.attribute);
      if (!attrMask) {
        attrMask = createMask(this.wordCount);
        this.attributeMasks.set(char.attribute, attrMask);
      }
      setBit(attrMask, i);

      let specMask = this.specialtyMasks.get(char.specialty);
      if (!specMask) {
        specMask = createMask(this.wordCount);
        this.specialtyMasks.set(char.specialty, specMask);
      }
      setBit(specMask, i);
    }
  }

  private rebuildSortedValidTeamIds(): void {
    const validCount = this.totalCombinations;
    const validIds = new Int32Array(validCount);
    for (let t = 0; t < validCount; t++) {
      validIds[t] = t;
    }

    const strengths = this.teamStrengths;
    validIds.sort((a, b) => {
      const diff = strengths[b]! - strengths[a]!;
      return diff !== 0 ? diff : a - b;
    });

    this.sortedValidTeamIds = validIds;

    const wc = this.wordCount;
    const sortedStrengths = new Float64Array(validCount);
    const sortedMasks = new Uint32Array(validCount * wc);
    const sortedChars = new Uint16Array(validCount * 3);
    const srcMasks = this.teamMasksFlat;
    const srcChars = this.teamCharIndices;

    for (let pos = 0; pos < validCount; pos++) {
      const tid = validIds[pos]!;
      sortedStrengths[pos] = strengths[tid]!;
      const mSrc = tid * wc;
      const mDst = pos * wc;
      for (let w = 0; w < wc; w++) {
        sortedMasks[mDst + w] = srcMasks[mSrc + w]!;
      }
      const cSrc = tid * 3;
      const cDst = pos * 3;
      sortedChars[cDst] = srcChars[cSrc]!;
      sortedChars[cDst + 1] = srcChars[cSrc + 1]!;
      sortedChars[cDst + 2] = srcChars[cSrc + 2]!;
    }

    this.sortedValidStrengths = sortedStrengths;
    this.sortedValidMasksFlat = sortedMasks;
    this.sortedValidCharIndices = sortedChars;
  }

  updateCharacter(updatedChar: Character): EngineComputeStats {
    const t0 = performance.now();
    const idx = this.charIndexById.get(updatedChar.id);
    if (idx === undefined) {
      const builtIds: string[] = [];
      for (let i = 0; i < this.characters.length; i++) {
        if (hasBit(this.builtMask, i)) {
          builtIds.push(this.characters[i]!.id);
        }
      }
      return this.init(
        [...this.characters, updatedChar],
        builtIds,
        this.universalEffects,
        this.metaStrengthThreshold,
        {
          investments: this.investments,
          applyInvestments: this.applyInvestments,
          calibrationOverrides: this.calibrationOverrides,
        }
      );
    }

    this.mutationVersion++;
    this.characters[idx] = updatedChar;
    this.charParams[idx] = buildCharRuntimeParams(updatedChar, idx, {
      investment: this.investments[updatedChar.id],
      applyInvestments: this.applyInvestments,
      calibrationOverrides: this.calibrationOverrides,
    });
    this.searchHaystacks[idx] = `${updatedChar.name.toLowerCase()} ${updatedChar.id.toLowerCase()}`;
    clearFormulaCacheContext(this.cacheCtx);
    this.rebuildStaticMasks();

    const affectedTeams = this.charTeamIds[idx]!;
    for (let m = 0; m < affectedTeams.length; m++) {
      const teamId = affectedTeams[m]!;
      const baseOffset = teamId * 3;
      let a = this.teamCharIndices[baseOffset]!;
      let b = this.teamCharIndices[baseOffset + 1]!;
      let c = this.teamCharIndices[baseOffset + 2]!;
      if (a > b) { const tmp = a; a = b; b = tmp; }
      if (b > c) { const tmp = b; b = c; c = tmp; }
      if (a > b) { const tmp = a; a = b; b = tmp; }
      this.scoreAndStoreTeam(teamId, a, b, c);
    }

    this.rebuildSortedValidTeamIds();
    const computeTimeMs = performance.now() - t0;

    return {
      totalCharacters: this.characters.length,
      totalCombinations: this.totalCombinations,
      validTeamsCount: this.sortedValidTeamIds.length,
      computeTimeMs,
    };
  }

  setUniversalEffects(universalEffects: readonly EffectBlock[]): EngineComputeStats {
    const t0 = performance.now();
    this.mutationVersion++;
    this.universalEffects = universalEffects.slice();
    this.universalEvaluator = compileEffectBlocks(this.universalEffects, {
      calibrationOverrides: this.calibrationOverrides,
    });

    for (let t = 0; t < this.totalCombinations; t++) {
      const baseOffset = t * 3;
      const p0 = this.charParams[this.teamCharIndices[baseOffset]!]!;
      const p1 = this.charParams[this.teamCharIndices[baseOffset + 1]!]!;
      const p2 = this.charParams[this.teamCharIndices[baseOffset + 2]!]!;
      this.teamStrengths[t] = this.computeFastStrength(p0, p1, p2);
    }

    this.rebuildSortedValidTeamIds();
    const computeTimeMs = performance.now() - t0;

    return {
      totalCharacters: this.characters.length,
      totalCombinations: this.totalCombinations,
      validTeamsCount: this.sortedValidTeamIds.length,
      computeTimeMs,
    };
  }

  setInvestments(
    investments: Readonly<Record<string, AgentInvestment>>,
    applyInvestments = true
  ): EngineComputeStats {
    const t0 = performance.now();
    const prevInvestments = this.investments;
    const prevApply = this.applyInvestments;

    const changedIndices: number[] = [];
    for (let i = 0; i < this.characters.length; i++) {
      const char = this.characters[i]!;
      const before = getEffectiveAgentInvestment(char, prevInvestments, prevApply);
      const after = getEffectiveAgentInvestment(char, investments, applyInvestments);
      if (
        before.mindscape !== after.mindscape ||
        before.wEnginePhase !== after.wEnginePhase ||
        before.hasSigWEngine !== after.hasSigWEngine ||
        before.potential !== after.potential
      ) {
        changedIndices.push(i);
      }
    }

    this.investments = { ...investments };
    this.applyInvestments = applyInvestments;

    if (changedIndices.length === 0) {
      return {
        totalCharacters: this.characters.length,
        totalCombinations: this.totalCombinations,
        validTeamsCount: this.sortedValidTeamIds.length,
        computeTimeMs: performance.now() - t0,
      };
    }

    this.mutationVersion++;
    for (let k = 0; k < changedIndices.length; k++) {
      const idx = changedIndices[k]!;
      const char = this.characters[idx]!;
      this.charParams[idx] = buildCharRuntimeParams(char, idx, {
        investment: this.investments[char.id],
        applyInvestments: this.applyInvestments,
        calibrationOverrides: this.calibrationOverrides,
      });
    }

    clearFormulaCacheContext(this.cacheCtx);

    const visited = new Uint8Array(this.totalCombinations);
    for (let k = 0; k < changedIndices.length; k++) {
      const idx = changedIndices[k]!;
      const affectedTeams = this.charTeamIds[idx]!;
      for (let m = 0; m < affectedTeams.length; m++) {
        const teamId = affectedTeams[m]!;
        if (visited[teamId]) continue;
        visited[teamId] = 1;
        const baseOffset = teamId * 3;
        let a = this.teamCharIndices[baseOffset]!;
        let b = this.teamCharIndices[baseOffset + 1]!;
        let c = this.teamCharIndices[baseOffset + 2]!;
        if (a > b) { const tmp = a; a = b; b = tmp; }
        if (b > c) { const tmp = b; b = c; c = tmp; }
        if (a > b) { const tmp = a; a = b; b = tmp; }
        this.scoreAndStoreTeam(teamId, a, b, c);
      }
    }

    this.rebuildSortedValidTeamIds();
    const computeTimeMs = performance.now() - t0;

    return {
      totalCharacters: this.characters.length,
      totalCombinations: this.totalCombinations,
      validTeamsCount: this.sortedValidTeamIds.length,
      computeTimeMs,
    };
  }

  getInvestments(): Readonly<Record<string, AgentInvestment>> {
    return this.investments;
  }

  getApplyInvestments(): boolean {
    return this.applyInvestments;
  }

  getCalibrationOverrides(): CalibrationOverrides | undefined {
    return this.calibrationOverrides;
  }

  getEngineOverrides(): EngineOverrides | undefined {
    return this.engineOverrides;
  }

  getUniversalEffects(): readonly EffectBlock[] {
    return this.universalEffects;
  }

  getMetaStrengthThreshold(): number {
    return this.metaStrengthThreshold;
  }

  getBuiltIds(): string[] {
    const ids: string[] = [];
    for (let i = 0; i < this.characters.length; i++) {
      if (hasBit(this.builtMask, i)) {
        ids.push(this.characters[i]!.id);
      }
    }
    return ids;
  }

  setBuiltIds(builtIds: readonly string[]): {
    builtCount: number;
    computeTimeMs: number;
  } {
    const t0 = performance.now();
    const mask = createMask(this.wordCount);
    let builtCount = 0;
    for (let i = 0; i < builtIds.length; i++) {
      const idx = this.charIndexById.get(builtIds[i]!);
      if (idx !== undefined && !hasBit(mask, idx)) {
        setBit(mask, idx);
        builtCount++;
      }
    }
    this.builtMask = mask;
    return {
      builtCount,
      computeTimeMs: performance.now() - t0,
    };
  }

  setMetaStrengthThreshold(threshold: number): void {
    this.metaStrengthThreshold = threshold;
  }

  getTeamBreakdown(
    teamId: number,
    includeTeamStats = false,
    highlightedCharacterIds?: readonly string[],
    stageContext?: EndgameBreakdownContext
  ): TeamScoreBreakdown | null {
    if (teamId < 0 || teamId >= this.totalCombinations) return null;
    const baseOffset = teamId * 3;
    const i0 = this.teamCharIndices[baseOffset]!;
    const i1 = this.teamCharIndices[baseOffset + 1]!;
    const i2 = this.teamCharIndices[baseOffset + 2]!;
    const highlightedIds = highlightedCharacterIds
      ? new Set(highlightedCharacterIds)
      : undefined;

    const useTrialM0W1 = stageContext?.trialInvestmentMode === 'm0w1';
    const trialSnap = useTrialM0W1 ? this.ensureTrialM0W1Params() : null;
    const activeParams = trialSnap ? trialSnap.charParams : this.charParams;
    const activeCacheCtx = trialSnap ? trialSnap.cacheCtx : this.cacheCtx;

    return computeTeamScoreBreakdown(
      [activeParams[i0]!, activeParams[i1]!, activeParams[i2]!],
      this.universalEffects,
      {
        teamId,
        cacheCtx: activeCacheCtx,
        rosterSize: this.characters.length,
        highlightedIds,
        includeTeamStats,
        universalEvaluator: this.universalEvaluator,
        calibrationOverrides: this.calibrationOverrides,
        engineOverrides: this.engineOverrides,
        ...(stageContext ? { stageContext } : {}),
      }
    );
  }

  queryTeams(query: TeamFilterQuery): TeamQueryResult {
    const t0 = performance.now();
    const metaThreshold = this.metaStrengthThreshold;

    const poolMask = cloneMask(this.allMask);
    if (query.onlyIncludeBuilt) {
      for (let w = 0; w < this.wordCount; w++) {
        poolMask[w]! &= this.builtMask[w]!;
      }
    }
    if (query.onlyIncludeReleased) {
      for (let w = 0; w < this.wordCount; w++) {
        poolMask[w]! &= this.releasedMask[w]!;
      }
    }
    const allowedMask = cloneMask(poolMask);
    if (query.excludeCharacterIds && query.excludeCharacterIds.length > 0) {
      for (let i = 0; i < query.excludeCharacterIds.length; i++) {
        const idx = this.charIndexById.get(query.excludeCharacterIds[i]!);
        if (idx !== undefined) {
          allowedMask[idx >>> 5]! &= ~(1 << (idx & 31));
        }
      }
    }

    let includeMask: Uint32Array | null = null;
    if (query.includeCharacterIds && query.includeCharacterIds.length > 0) {
      if (query.includeCharacterIds.length > 3) {
        return {
          totalMatchingTeams: 0,
          metaTeamsCount: 0,
          metaStrengthThreshold: metaThreshold,
          teams: [],
          computeTimeMs: performance.now() - t0,
        };
      }
      includeMask = createMask(this.wordCount);
      for (let i = 0; i < query.includeCharacterIds.length; i++) {
        const idx = this.charIndexById.get(query.includeCharacterIds[i]!);
        if (idx === undefined) {
          return {
            totalMatchingTeams: 0,
            metaTeamsCount: 0,
            metaStrengthThreshold: metaThreshold,
            teams: [],
            computeTimeMs: performance.now() - t0,
          };
        }
        setBit(includeMask, idx);
      }
      if (!isSubset(includeMask, allowedMask)) {
        return {
          totalMatchingTeams: 0,
          metaTeamsCount: 0,
          metaStrengthThreshold: metaThreshold,
          teams: [],
          computeTimeMs: performance.now() - t0,
        };
      }
    }

    let attrMask: Uint32Array | null = null;
    if (query.attributes && query.attributes.length > 0) {
      attrMask = createMask(this.wordCount);
      let anyAttr = false;
      for (let i = 0; i < query.attributes.length; i++) {
        const m = this.attributeMasks.get(query.attributes[i]!);
        if (m) {
          for (let w = 0; w < this.wordCount; w++) {
            attrMask[w]! |= m[w]!;
          }
          anyAttr = true;
        }
      }
      if (!anyAttr) {
        return {
          totalMatchingTeams: 0,
          metaTeamsCount: 0,
          metaStrengthThreshold: metaThreshold,
          teams: [],
          computeTimeMs: performance.now() - t0,
        };
      }
    }

    let specMask: Uint32Array | null = null;
    if (query.specialties && query.specialties.length > 0) {
      specMask = createMask(this.wordCount);
      let anySpec = false;
      for (let i = 0; i < query.specialties.length; i++) {
        const m = this.specialtyMasks.get(query.specialties[i]!);
        if (m) {
          for (let w = 0; w < this.wordCount; w++) {
            specMask[w]! |= m[w]!;
          }
          anySpec = true;
        }
      }
      if (!anySpec) {
        return {
          totalMatchingTeams: 0,
          metaTeamsCount: 0,
          metaStrengthThreshold: metaThreshold,
          teams: [],
          computeTimeMs: performance.now() - t0,
        };
      }
    }

    let searchMasks: Uint32Array[] | null = null;
    if (query.searchQuery && query.searchQuery.trim().length > 0) {
      const tokens = query.searchQuery
        .trim()
        .toLowerCase()
        .split(/[\s,]+/)
        .filter(Boolean);
      if (tokens.length > 0) {
        searchMasks = [];
        for (let ti = 0; ti < tokens.length; ti++) {
          const tok = tokens[ti]!;
          const m = createMask(this.wordCount);
          let matchedAny = false;
          for (let c = 0; c < this.characters.length; c++) {
            if (this.searchHaystacks[c]!.includes(tok)) {
              setBit(m, c);
              matchedAny = true;
            }
          }
          if (!matchedAny) {
            return {
              totalMatchingTeams: 0,
              metaTeamsCount: 0,
              metaStrengthThreshold: metaThreshold,
              teams: [],
              computeTimeMs: performance.now() - t0,
            };
          }
          searchMasks.push(m);
        }
      }
    }

    let highlightMask: Uint32Array | null = null;
    if (
      query.highlightedCharacterIds &&
      query.highlightedCharacterIds.length > 0
    ) {
      highlightMask = createMask(this.wordCount);
      for (let i = 0; i < query.highlightedCharacterIds.length; i++) {
        const idx = this.charIndexById.get(query.highlightedCharacterIds[i]!);
        if (idx !== undefined) setBit(highlightMask, idx);
      }
    }

    const sortHighlighted = Boolean(query.sortHighlightedToTop && highlightMask);
    const minStrength = query.minStrength;
    const offset = Math.max(0, query.offset);
    const limit = Math.max(0, query.limit);
    const pageCap = offset + limit;

    const validIds = this.sortedValidTeamIds;
    const validLen = validIds.length;
    const wordCount = this.wordCount;
    const masksFlat = this.sortedValidMasksFlat;
    const strengths = this.sortedValidStrengths;
    const teamChars = this.sortedValidCharIndices;

    // Binary search descending strengths for minStrength cutoff & metaThreshold cutoff
    const endPos =
      minStrength !== undefined
        ? lowerBoundDescending(strengths, validLen, minStrength)
        : validLen;
    const metaEndPos = Math.min(
      endPos,
      lowerBoundDescending(strengths, validLen, metaThreshold)
    );

    let totalMatchingTeams = 0;
    let metaTeamsCount = 0;

    const directPage: CompactTeamSummary[] = [];
    const buckets: [number[], number[], number[], number[]] = [[], [], [], []];
    const bucketRanks: [number[], number[], number[], number[]] = [[], [], [], []];
    const bucketCounts = [0, 0, 0, 0];

    const recordMatch = (pos: number, hlCount: number, overallRank: number): void => {
      if (pos < metaEndPos) metaTeamsCount++;
      if (sortHighlighted) {
        bucketCounts[hlCount]!++;
        if (buckets[hlCount]!.length < pageCap) {
          buckets[hlCount]!.push(pos);
          bucketRanks[hlCount]!.push(overallRank);
        }
      } else if (totalMatchingTeams >= offset && directPage.length < limit) {
        const cOff = pos * 3;
        directPage.push({
          teamId: validIds[pos]!,
          characterIds: [
            this.characters[teamChars[cOff]!]!.id,
            this.characters[teamChars[cOff + 1]!]!.id,
            this.characters[teamChars[cOff + 2]!]!.id,
          ],
          totalStrength: strengths[pos]!,
          overallRank,
          ...(highlightMask !== null ? { highlightedCount: hlCount } : {}),
        });
      }
      totalMatchingTeams++;
    };

    if (wordCount === 2) {
      const counts = scanWord2(
        endPos,
        metaEndPos,
        masksFlat,
        poolMask,
        allowedMask,
        includeMask,
        attrMask,
        specMask,
        searchMasks,
        highlightMask,
        sortHighlighted,
        offset,
        limit,
        pageCap,
        buckets,
        bucketRanks,
        bucketCounts,
        directPage,
        validIds,
        teamChars,
        strengths,
        this.characters
      );
      totalMatchingTeams = counts.total;
      metaTeamsCount = counts.meta;
    } else if (wordCount === 1) {
      const pool0 = poolMask[0]!;
      const allow0 = allowedMask[0]!;
      const hasInc = includeMask !== null;
      const inc0 = hasInc ? includeMask![0]! : 0;
      const hasAttr = attrMask !== null;
      const attr0 = hasAttr ? attrMask![0]! : 0;
      const hasSpec = specMask !== null;
      const spec0 = hasSpec ? specMask![0]! : 0;
      const hasSearch = searchMasks !== null;
      const hasHl = highlightMask !== null;
      const hl0 = hasHl ? highlightMask![0]! : 0;
      let poolRank = 0;

      for (let pos = 0; pos < endPos; pos++) {
        const m0 = masksFlat[pos]!;
        if ((m0 & ~pool0) !== 0) continue;
        poolRank++;
        if ((m0 & ~allow0) !== 0) continue;
        if (hasInc && (inc0 & ~m0) !== 0) continue;
        if (hasAttr && (m0 & attr0) === 0) continue;
        if (hasSpec && (m0 & spec0) === 0) continue;

        if (hasSearch) {
          let matchedAllTokens = true;
          for (let sm = 0; sm < searchMasks!.length; sm++) {
            if ((m0 & searchMasks![sm]![0]!) === 0) {
              matchedAllTokens = false;
              break;
            }
          }
          if (!matchedAllTokens) continue;
        }

        let hlCount = 0;
        if (hasHl) {
          let u0 = m0 & hl0;
          while (u0 !== 0) {
            u0 &= u0 - 1;
            hlCount++;
          }
        }
        recordMatch(pos, hlCount, poolRank);
      }
    } else {
      let poolRank = 0;
      for (let pos = 0; pos < endPos; pos++) {
        const mOffset = pos * wordCount;
        let inPool = true;
        for (let w = 0; w < wordCount; w++) {
          const mw = masksFlat[mOffset + w]!;
          if (mw !== 0 && (mw & ~poolMask[w]!) !== 0) {
            inPool = false;
            break;
          }
        }
        if (!inPool) continue;
        poolRank++;

        let allowed = true;
        for (let w = 0; w < wordCount; w++) {
          const mw = masksFlat[mOffset + w]!;
          if (mw !== 0 && (mw & ~allowedMask[w]!) !== 0) {
            allowed = false;
            break;
          }
        }
        if (!allowed) continue;

        if (includeMask !== null) {
          let hasAll = true;
          for (let w = 0; w < wordCount; w++) {
            const iw = includeMask[w]!;
            if (iw !== 0 && (iw & ~masksFlat[mOffset + w]!) !== 0) {
              hasAll = false;
              break;
            }
          }
          if (!hasAll) continue;
        }

        if (attrMask !== null) {
          let hasAttr = false;
          for (let w = 0; w < wordCount; w++) {
            if ((masksFlat[mOffset + w]! & attrMask[w]!) !== 0) {
              hasAttr = true;
              break;
            }
          }
          if (!hasAttr) continue;
        }

        if (specMask !== null) {
          let hasSpec = false;
          for (let w = 0; w < wordCount; w++) {
            if ((masksFlat[mOffset + w]! & specMask[w]!) !== 0) {
              hasSpec = true;
              break;
            }
          }
          if (!hasSpec) continue;
        }

        if (searchMasks !== null) {
          let matchedAllTokens = true;
          for (let sm = 0; sm < searchMasks.length; sm++) {
            const smMask = searchMasks[sm]!;
            let matchedToken = false;
            for (let w = 0; w < wordCount; w++) {
              if ((masksFlat[mOffset + w]! & smMask[w]!) !== 0) {
                matchedToken = true;
                break;
              }
            }
            if (!matchedToken) {
              matchedAllTokens = false;
              break;
            }
          }
          if (!matchedAllTokens) continue;
        }

        let hlCount = 0;
        if (highlightMask !== null) {
          const cOff = pos * 3;
          if (hasBit(highlightMask, teamChars[cOff]!)) hlCount++;
          if (hasBit(highlightMask, teamChars[cOff + 1]!)) hlCount++;
          if (hasBit(highlightMask, teamChars[cOff + 2]!)) hlCount++;
        }
        recordMatch(pos, hlCount, poolRank);
      }
    }

    if (!sortHighlighted) {
      return {
        totalMatchingTeams,
        metaTeamsCount,
        metaStrengthThreshold: metaThreshold,
        teams: directPage,
        computeTimeMs: performance.now() - t0,
      };
    }

    // Collect [offset .. offset + limit) from buckets 3 -> 2 -> 1 -> 0
    const pagedTeams: CompactTeamSummary[] = [];
    let skipped = 0;
    for (let h = 3; h >= 0 && pagedTeams.length < limit; h--) {
      const bucketCount = bucketCounts[h]!;
      const bucket = buckets[h]!;
      const ranks = bucketRanks[h]!;
      if (skipped + bucketCount <= offset) {
        skipped += bucketCount;
        continue;
      }
      const startInBucket = Math.max(0, offset - skipped);
      skipped += startInBucket;
      for (
        let b = startInBucket;
        b < bucket.length && pagedTeams.length < limit;
        b++
      ) {
        const pos = bucket[b]!;
        const cOff = pos * 3;
        pagedTeams.push({
          teamId: validIds[pos]!,
          characterIds: [
            this.characters[teamChars[cOff]!]!.id,
            this.characters[teamChars[cOff + 1]!]!.id,
            this.characters[teamChars[cOff + 2]!]!.id,
          ],
          totalStrength: strengths[pos]!,
          overallRank: ranks[b]!,
          highlightedCount: h,
        });
      }
    }

    return {
      totalMatchingTeams,
      metaTeamsCount,
      metaStrengthThreshold: metaThreshold,
      teams: pagedTeams,
      computeTimeMs: performance.now() - t0,
    };
  }

  // Expose internal snapshot accessors for TierList, WhoToBuild, and DistinctTeams
  getRosterSize(): number {
    return this.characters.length;
  }

  getMutationVersion(): number {
    return this.mutationVersion;
  }

  getTotalCombinations(): number {
    return this.totalCombinations;
  }

  getWordCount(): number {
    return this.wordCount;
  }

  getCharacters(): readonly Character[] {
    return this.characters;
  }

  getCharParams(): readonly CharRuntimeParams[] {
    return this.charParams;
  }

  getCharIndex(characterId: string): number {
    return this.charIndexById.get(characterId) ?? -1;
  }

  getBuiltMask(): Uint32Array {
    return this.builtMask;
  }

  getReleasedMask(): Uint32Array {
    return this.releasedMask;
  }

  getAllMask(): Uint32Array {
    return this.allMask;
  }

  getFormulaCacheContext(): FormulaCacheContext {
    return this.cacheCtx;
  }

  getTeamStrengths(): Float64Array {
    return this.teamStrengths;
  }

  getTeamCharIndices(): Uint16Array {
    return this.teamCharIndices;
  }

  getTeamMasksFlat(): Uint32Array {
    return this.teamMasksFlat;
  }

  getSortedValidTeamIds(): Int32Array {
    return this.sortedValidTeamIds;
  }

  getCharTeamIds(charIdx: number): Int32Array {
    return this.charTeamIds[charIdx] ?? new Int32Array(0);
  }

  computeTeamStrengthWithOverrideParam(
    teamId: number,
    overrideCharIdx: number,
    overrideParam: CharRuntimeParams,
    localCacheCtx: FormulaCacheContext
  ): { strength: number; team: TeamInstance } {
    const off = teamId * 3;
    const i0 = this.teamCharIndices[off]!;
    const i1 = this.teamCharIndices[off + 1]!;
    const i2 = this.teamCharIndices[off + 2]!;
    const p0 = i0 === overrideCharIdx ? overrideParam : this.charParams[i0]!;
    const p1 = i1 === overrideCharIdx ? overrideParam : this.charParams[i1]!;
    const p2 = i2 === overrideCharIdx ? overrideParam : this.charParams[i2]!;
    const team = new TeamInstance(
      p0,
      p1,
      p2,
      localCacheCtx,
      this.characters.length,
      this.engineOverrides
    );
    const strength = this.computeFastStrengthForTeam(team, p0, p1, p2);
    return { strength, team };
  }

  computeTeamStrengthWithCustomParams(
    teamId: number,
    customParamsByCharIdx: ReadonlyArray<CharRuntimeParams | undefined>,
    localCacheCtx: FormulaCacheContext
  ): { strength: number; team: TeamInstance } {
    const off = teamId * 3;
    const i0 = this.teamCharIndices[off]!;
    const i1 = this.teamCharIndices[off + 1]!;
    const i2 = this.teamCharIndices[off + 2]!;
    const p0 = customParamsByCharIdx[i0] ?? this.charParams[i0]!;
    const p1 = customParamsByCharIdx[i1] ?? this.charParams[i1]!;
    const p2 = customParamsByCharIdx[i2] ?? this.charParams[i2]!;
    const team = new TeamInstance(
      p0,
      p1,
      p2,
      localCacheCtx,
      this.characters.length,
      this.engineOverrides
    );
    const strength = this.computeFastStrengthForTeam(team, p0, p1, p2);
    return { strength, team };
  }

  getFilteredValidTeamIds(options: {
    onlyIncludeBuilt: boolean;
    onlyIncludeReleased: boolean;
    overrideBuiltMask?: Uint32Array;
    allowedMask?: Uint32Array;
    minStrength?: number;
    trialInvestmentMode?: 'm0w1';
  }): Int32Array {
    const built = options.overrideBuiltMask ?? this.builtMask;
    const allowed = cloneMask(this.allMask);
    if (options.onlyIncludeBuilt) {
      for (let w = 0; w < this.wordCount; w++) {
        allowed[w]! &= built[w]!;
      }
    }
    if (options.onlyIncludeReleased) {
      for (let w = 0; w < this.wordCount; w++) {
        allowed[w]! &= this.releasedMask[w]!;
      }
    }
    if (options.allowedMask) {
      for (let w = 0; w < this.wordCount; w++) {
        allowed[w]! &= options.allowedMask[w]!;
      }
    }

    const useTrial = options.trialInvestmentMode === 'm0w1';
    const trialSnap = useTrial ? this.ensureTrialM0W1Scores() : null;
    const validIds = trialSnap ? trialSnap.sortedValidTeamIds : this.sortedValidTeamIds;
    const strengths = trialSnap ? trialSnap.teamStrengths : this.teamStrengths;
    const len = validIds.length;
    const minStr = options.minStrength;
    const masksFlat = this.teamMasksFlat;
    const wordCount = this.wordCount;

    const out: number[] = [];
    for (let pos = 0; pos < len; pos++) {
      const teamId = validIds[pos]!;
      if (minStr !== undefined && strengths[teamId]! < minStr) {
        break;
      }
      const mOff = teamId * wordCount;
      let ok = true;
      for (let w = 0; w < wordCount; w++) {
        const mw = masksFlat[mOff + w]!;
        if (mw !== 0 && (mw & ~allowed[w]!) !== 0) {
          ok = false;
          break;
        }
      }
      if (ok) out.push(teamId);
    }
    return Int32Array.from(out);
  }

  private ensureTrialM0W1Params(): {
    charParams: CharRuntimeParams[];
    cacheCtx: FormulaCacheContext;
  } {
    if (
      this.trialM0W1ParamsVersion === this.mutationVersion &&
      this.trialM0W1CharParams &&
      this.trialM0W1CacheCtx
    ) {
      return {
        charParams: this.trialM0W1CharParams,
        cacheCtx: this.trialM0W1CacheCtx,
      };
    }
    const n = this.characters.length;
    const trialParams = new Array<CharRuntimeParams>(n);
    for (let i = 0; i < n; i++) {
      const char = this.characters[i]!;
      const baseline = defaultInvestmentForCharacter(char);
      const trialInv: AgentInvestment =
        char.rank === 'S' && !isFreeInvestmentCharacter(char)
          ? {
              mindscape: 0,
              wEnginePhase: 1,
              hasSigWEngine: true,
              ...(baseline.potential !== undefined
                ? { potential: baseline.potential }
                : {}),
            }
          : baseline;
      trialParams[i] = buildCharRuntimeParams(char, i, {
        investment: trialInv,
        applyInvestments: true,
        calibrationOverrides: this.calibrationOverrides,
        engineOverrides: this.engineOverrides,
      });
    }
    const cacheCtx = createFormulaCacheContext();
    this.trialM0W1CharParams = trialParams;
    this.trialM0W1CacheCtx = cacheCtx;
    this.trialM0W1ParamsVersion = this.mutationVersion;
    return { charParams: trialParams, cacheCtx };
  }

  private ensureTrialM0W1Scores(): {
    teamStrengths: Float64Array;
    sortedValidTeamIds: Int32Array;
  } {
    if (
      this.trialM0W1ScoresVersion === this.mutationVersion &&
      this.trialM0W1TeamStrengths &&
      this.trialM0W1SortedValidTeamIds
    ) {
      return {
        teamStrengths: this.trialM0W1TeamStrengths,
        sortedValidTeamIds: this.trialM0W1SortedValidTeamIds,
      };
    }
    const { charParams, cacheCtx } = this.ensureTrialM0W1Params();
    const total = this.totalCombinations;
    const strengths = new Float64Array(total);
    const validIds = new Int32Array(total);
    const rosterSize = this.characters.length;
    for (let teamId = 0; teamId < total; teamId++) {
      const off = teamId * 3;
      const p0 = charParams[this.teamCharIndices[off]!]!;
      const p1 = charParams[this.teamCharIndices[off + 1]!]!;
      const p2 = charParams[this.teamCharIndices[off + 2]!]!;
      const team = new TeamInstance(
        p0,
        p1,
        p2,
        cacheCtx,
        rosterSize,
        this.engineOverrides
      );
      strengths[teamId] = this.computeFastStrengthForTeam(team, p0, p1, p2);
      validIds[teamId] = teamId;
    }
    validIds.sort((a, b) => {
      const diff = strengths[b]! - strengths[a]!;
      return diff !== 0 ? diff : a - b;
    });
    this.trialM0W1TeamStrengths = strengths;
    this.trialM0W1SortedValidTeamIds = validIds;
    this.trialM0W1ScoresVersion = this.mutationVersion;
    return { teamStrengths: strengths, sortedValidTeamIds: validIds };
  }

  getTrialM0W1TeamStrengths(): Float64Array {
    return this.ensureTrialM0W1Scores().teamStrengths;
  }

  buildTrialM0W1TeamInstance(teamId: number): TeamInstance {
    const { charParams, cacheCtx } = this.ensureTrialM0W1Params();
    const off = teamId * 3;
    return new TeamInstance(
      charParams[this.teamCharIndices[off]!]!,
      charParams[this.teamCharIndices[off + 1]!]!,
      charParams[this.teamCharIndices[off + 2]!]!,
      cacheCtx,
      this.characters.length,
      this.engineOverrides
    );
  }

  buildTeamInstance(teamId: number): TeamInstance {
    const off = teamId * 3;
    return new TeamInstance(
      this.charParams[this.teamCharIndices[off]!]!,
      this.charParams[this.teamCharIndices[off + 1]!]!,
      this.charParams[this.teamCharIndices[off + 2]!]!,
      this.cacheCtx,
      this.characters.length,
      this.engineOverrides
    );
  }

  buildMaskFromIds(ids: readonly string[]): Uint32Array {
    const indices: number[] = [];
    for (const id of ids) {
      const idx = this.charIndexById.get(id);
      if (idx !== undefined) indices.push(idx);
    }
    return maskFromIndices(indices, this.wordCount);
  }
}

function lowerBoundDescending(
  arr: Float64Array,
  len: number,
  threshold: number
): number {
  let lo = 0;
  let hi = len;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid]! >= threshold) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

function scanWord2(
  endPos: number,
  metaEndPos: number,
  masksFlat: Uint32Array,
  poolMask: Uint32Array,
  allowedMask: Uint32Array,
  includeMask: Uint32Array | null,
  attrMask: Uint32Array | null,
  specMask: Uint32Array | null,
  searchMasks: Uint32Array[] | null,
  highlightMask: Uint32Array | null,
  sortHighlighted: boolean,
  offset: number,
  limit: number,
  pageCap: number,
  buckets: [number[], number[], number[], number[]],
  bucketRanks: [number[], number[], number[], number[]],
  bucketCounts: number[],
  directPage: CompactTeamSummary[],
  validIds: Int32Array,
  teamChars: Uint16Array,
  strengths: Float64Array,
  characters: readonly Character[]
): { total: number; meta: number } {
  const pool0 = poolMask[0]!;
  const pool1 = poolMask[1]!;
  const allow0 = allowedMask[0]!;
  const allow1 = allowedMask[1]!;
  const hasInc = includeMask !== null;
  const inc0 = hasInc ? includeMask[0]! : 0;
  const inc1 = hasInc ? includeMask[1]! : 0;
  const hasAttr = attrMask !== null;
  const attr0 = hasAttr ? attrMask[0]! : 0;
  const attr1 = hasAttr ? attrMask[1]! : 0;
  const hasSpec = specMask !== null;
  const spec0 = hasSpec ? specMask[0]! : 0;
  const spec1 = hasSpec ? specMask[1]! : 0;
  const hasSearch = searchMasks !== null;
  const searchLen = hasSearch ? searchMasks.length : 0;
  const hasHl = highlightMask !== null;
  const hl0 = hasHl ? highlightMask[0]! : 0;
  const hl1 = hasHl ? highlightMask[1]! : 0;

  let poolRank = 0;
  let total = 0;
  let meta = 0;

  for (let pos = 0; pos < endPos; pos++) {
    const p2 = pos << 1;
    const m0 = masksFlat[p2]!;
    const m1 = masksFlat[p2 + 1]!;

    if ((m0 & ~pool0) !== 0 || (m1 & ~pool1) !== 0) continue;
    poolRank++;
    if ((m0 & ~allow0) !== 0 || (m1 & ~allow1) !== 0) continue;
    if (hasInc && ((inc0 & ~m0) !== 0 || (inc1 & ~m1) !== 0)) continue;
    if (hasAttr && (m0 & attr0) === 0 && (m1 & attr1) === 0) continue;
    if (hasSpec && (m0 & spec0) === 0 && (m1 & spec1) === 0) continue;

    if (hasSearch) {
      let ok = true;
      for (let sm = 0; sm < searchLen; sm++) {
        const smMask = searchMasks![sm]!;
        if ((m0 & smMask[0]!) === 0 && (m1 & smMask[1]!) === 0) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
    }

    if (pos < metaEndPos) meta++;

    let hlCount = 0;
    if (hasHl) {
      let u0 = m0 & hl0;
      let u1 = m1 & hl1;
      if (u0 !== 0 || u1 !== 0) {
        while (u0 !== 0) {
          u0 &= u0 - 1;
          hlCount++;
        }
        while (u1 !== 0) {
          u1 &= u1 - 1;
          hlCount++;
        }
      }
    }

    if (sortHighlighted) {
      bucketCounts[hlCount]!++;
      if (buckets[hlCount]!.length < pageCap) {
        buckets[hlCount]!.push(pos);
        bucketRanks[hlCount]!.push(poolRank);
      }
    } else if (total >= offset && directPage.length < limit) {
      const cOff = pos * 3;
      directPage.push({
        teamId: validIds[pos]!,
        characterIds: [
          characters[teamChars[cOff]!]!.id,
          characters[teamChars[cOff + 1]!]!.id,
          characters[teamChars[cOff + 2]!]!.id,
        ],
        totalStrength: strengths[pos]!,
        overallRank: poolRank,
        ...(hasHl ? { highlightedCount: hlCount } : {}),
      });
    }

    total++;
  }

  return { total, meta };
}

export function createOptimizerEngine(): OptimizerEngine {
  return new OptimizerEngine();
}

export { cloneMask, hasBit, intersects, isSubset };
