import { useEffect, useMemo, useState, type JSX } from 'react';
import {
  EffectBlockListEditor,
  ElementWeaknessBar,
  SampleBuffPicker,
  type SampleBuffApplyMeta,
} from '@/components/effects';
import {
  AttributeBadge,
  Badge,
  Button,
  Card,
  CardContent,
  SearchInput,
  SpecialtyBadge,
} from '@/components/ui';
import { useOptimizer } from '@/context';
import { CANONICAL_SAMPLE_BUFFS } from '@/data';
import { FORMULA_SYMBOL_DOCS, lintFormula, previewEffectBlock } from '@/engine';
import { ResetIcon } from '@/icons';
import { useMergedCharacters, useUserProfile } from '@/state';
import { TeamScoreBreakdownPanel } from '@/features/teams/TeamScoreBreakdownPanel';
import type {
  AgentInvestment,
  EffectBlock,
  MindscapeLevel,
  SandboxTeamResult,
} from '@/types';

const SAMPLE_BUFF_PRESETS = CANONICAL_SAMPLE_BUFFS.buffs;
const MINDSCAPE_OPTIONS: readonly MindscapeLevel[] = [0, 1, 2, 3, 4, 5, 6];

export function FormulaSandboxPanel(): JSX.Element {
  const { ready, evaluateSandboxTeam } = useOptimizer();
  const { characters, charactersById } = useMergedCharacters();
  const { investments, applyInvestments } = useUserProfile();

  const defaultTrio = useMemo<[string, string, string]>(() => {
    const ids = characters.slice(0, 3).map((c) => c.id);
    return [
      ids[0] ?? 'miyabi',
      ids[1] ?? 'astra-yao',
      ids[2] ?? 'nicole',
    ];
  }, [characters]);

  const [slotIds, setSlotIds] = useState<[string, string, string]>(defaultTrio);
  const [slotInvestments, setSlotInvestments] = useState<
    Record<string, AgentInvestment>
  >({});
  const [preserveSlotOrder, setPreserveSlotOrder] = useState(false);
  const [effects, setEffects] = useState<EffectBlock[]>([
    {
      type: 'statEffect',
      id: 'sandbox-dmg-1',
      label: 'Sample Squad DMG +25%',
      scope: 'team',
      stat: 'dmgBonusPct',
      amount: 25,
    },
  ]);

  const [varQuery, setVarQuery] = useState('');
  const [varScope, setVarScope] = useState<'all' | 'team' | 'perChar'>('all');
  const [result, setResult] = useState<SandboxTeamResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const uniqueSquadCount = new Set(slotIds).size;

  useEffect(() => {
    if (!ready || uniqueSquadCount < 3) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    evaluateSandboxTeam({
      characterIds: slotIds,
      effects,
      slotInvestments: { ...investments, ...slotInvestments },
      applyInvestments,
      preserveSlotOrder,
    })
      .then((res) => {
        if (!cancelled) {
          setResult(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    ready,
    uniqueSquadCount,
    slotIds,
    effects,
    investments,
    slotInvestments,
    applyInvestments,
    preserveSlotOrder,
    evaluateSandboxTeam,
  ]);

  const weaknessState = useMemo(() => {
    const elem = effects.find((e) => e.type === 'elementMod' && e.enabled !== false);
    if (elem && elem.type === 'elementMod') {
      return { weak: elem.weak, resistant: elem.resistant };
    }
    return { weak: [], resistant: [] };
  }, [effects]);

  const handleElementChange = (next: { weak: typeof weaknessState.weak; resistant: typeof weaknessState.resistant }) => {
    setEffects((prev) => {
      const rest = prev.filter((e) => e.type !== 'elementMod');
      if (next.weak.length === 0 && next.resistant.length === 0) {
        return rest;
      }
      return [
        {
          type: 'elementMod',
          id: 'sandbox-elem',
          label: 'Element Weakness / Resistance',
          weak: next.weak,
          resistant: next.resistant,
        },
        ...rest,
      ];
    });
  };

  const handleApplySampleBuff = (
    appliedEffects: EffectBlock[],
    meta: SampleBuffApplyMeta
  ) => {
    setEffects((prev) =>
      meta.mode === 'fullBoss' ? appliedEffects : [...prev, ...appliedEffects]
    );
  };

  const normalizedQuery = varQuery.trim().toLowerCase();
  const filteredTeamVars = useMemo(() => {
    if (!result) return [];
    if (!normalizedQuery) return result.teamVariables;
    return result.teamVariables.filter((v) =>
      v.key.toLowerCase().includes(normalizedQuery)
    );
  }, [result, normalizedQuery]);

  return (
    <div className="space-y-4" data-testid="formula-sandbox-panel">
      {/* Squad Selection & Slot Mindscapes */}
      <Card variant="default" padding="md">
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold tracking-wider text-[var(--text-primary)]">
                Sandbox Squad &amp; Investments
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Test arbitrary 3-agent squads, Mindscapes, and custom EffectBlocks live without altering live profile state.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {loading ? (
                <Badge variant="info" dot>
                  Evaluating
                </Badge>
              ) : null}
              <button
                type="button"
                aria-pressed={!preserveSlotOrder}
                onClick={() => setPreserveSlotOrder((prev) => !prev)}
                className={[
                  'st-touch-adaptive rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors',
                  !preserveSlotOrder
                    ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
                ].join(' ')}
              >
                {preserveSlotOrder ? 'Manual Slot Order' : 'Auto-Order Squad'}
              </button>
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<ResetIcon size={12} />}
                onClick={() => {
                  setSlotInvestments({});
                }}
              >
                Reset Slot Inv
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
            {([0, 1, 2] as const).map((slotIdx) => {
              const cid = slotIds[slotIdx];
              const char = charactersById.get(cid);
              const inv =
                slotInvestments[cid] ??
                investments[cid] ?? {
                  mindscape: char?.rank === 'A' ? 6 : 0,
                  hasSigWEngine: false,
                };
              const mindscape = inv.mindscape ?? (char?.rank === 'A' ? 6 : 0);
              const hasSig = Boolean(inv.hasSigWEngine);

              return (
                <div
                  key={slotIdx}
                  className="space-y-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`sandbox-slot-${slotIdx}`}
                      className="font-mono-num text-xs font-bold text-[var(--text-muted)]"
                    >
                      SLOT {slotIdx + 1}
                    </label>
                    {char ? (
                      <div className="flex items-center gap-1">
                        <AttributeBadge attribute={char.attribute} size="sm" iconOnly />
                        <SpecialtyBadge specialty={char.specialty} size="sm" iconOnly />
                      </div>
                    ) : null}
                  </div>

                  <select
                    id={`sandbox-slot-${slotIdx}`}
                    value={cid}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSlotIds((prev) => {
                        const copy: [string, string, string] = [...prev];
                        copy[slotIdx] = nextId;
                        return copy;
                      });
                    }}
                    className="st-touch-adaptive min-h-[38px] w-full rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                  >
                    {characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.rank} · {c.attribute} {c.specialty})
                      </option>
                    ))}
                  </select>

                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label={`Slot ${slotIdx + 1} Mindscape`}
                      value={mindscape}
                      onChange={(e) => {
                        const lvl = Number(e.target.value) as MindscapeLevel;
                        setSlotInvestments((prev) => ({
                          ...prev,
                          [cid]: { ...inv, mindscape: lvl },
                        }));
                      }}
                      className="font-mono-num min-h-[32px] flex-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
                    >
                      {MINDSCAPE_OPTIONS.map((m) => (
                        <option key={m} value={m}>
                          M{m}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      aria-pressed={hasSig}
                      onClick={() =>
                        setSlotInvestments((prev) => ({
                          ...prev,
                          [cid]: { ...inv, hasSigWEngine: !hasSig },
                        }))
                      }
                      className={[
                        'min-h-[32px] rounded-sm border px-2.5 text-xs font-semibold transition-colors',
                        hasSig
                          ? 'border-[var(--status-info)] bg-[color-mix(in_srgb,var(--status-info)_14%,transparent)] text-[var(--status-info)]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]',
                      ].join(' ')}
                    >
                      {hasSig ? 'W1 Sig' : 'No Sig'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {uniqueSquadCount < 3 ? (
            <div className="rounded-sm border border-[var(--status-warning)] bg-[color-mix(in_srgb,var(--status-warning)_10%,transparent)] px-3 py-2 text-xs text-[var(--status-warning)]">
              Pick 3 distinct agents to evaluate a valid 3-agent squad.
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Sandbox Effect Blocks Composer */}
      <Card variant="default" padding="md">
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold tracking-wider text-[var(--text-primary)]">
              Sandbox Buffs &amp; Boss Modifiers
            </h3>
            <SampleBuffPicker
              buffs={SAMPLE_BUFF_PRESETS}
              onApplyEffects={handleApplySampleBuff}
              initialCategory="stageBuff"
              triggerLabel="Insert Sample Buff / Boss"
            />
          </div>

          <ElementWeaknessBar
            weak={weaknessState.weak}
            resistant={weaknessState.resistant}
            onChange={handleElementChange}
          />

          <EffectBlockListEditor
            title="Sandbox Effect Blocks"
            blocks={effects}
            onChange={setEffects}
            formulaScope="team"
            onLintFormula={lintFormula}
            onPreviewBlock={(b) => previewEffectBlock(b)}
            symbolDocs={FORMULA_SYMBOL_DOCS}
            showCompiledMathToggle
            emptyMessage="Add a Tier 1 Stat Buff or Tier 2 Formula block to evaluate it live."
          />
        </CardContent>
      </Card>

      {error ? (
        <div className="rounded-sm border border-[var(--status-danger)] bg-[color-mix(in_srgb,var(--status-danger)_12%,transparent)] px-3 py-2 text-xs text-[var(--status-danger)]">
          {error}
        </div>
      ) : null}

      {/* Evaluation Results & Per-Block Math */}
      {result ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="xl:col-span-6">
            <TeamScoreBreakdownPanel
              teamId={result.breakdown.teamId >= 0 ? result.breakdown.teamId : null}
              initialBreakdown={result.breakdown}
              highlightedCharacterIds={result.orderedCharacterIds}
            />
          </div>

          <div className="space-y-4 xl:col-span-6">
            <Card variant="default" padding="md">
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold tracking-wider text-[var(--text-primary)]">
                    Evaluated Block Math &amp; AST Lint
                  </h3>
                  <Badge variant="accent" mono>
                    Sum 4: {result.sandboxEffectsScore >= 0 ? '+' : ''}
                    {result.sandboxEffectsScore.toFixed(2)} · {result.computeTimeMs.toFixed(1)} ms
                  </Badge>
                </div>

                {result.effectEvaluations.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No sandbox effect blocks configured.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {result.effectEvaluations.map((ev) => (
                      <div
                        key={ev.index}
                        className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">
                            #{ev.index + 1} · {ev.label || ev.summary || ev.type}
                          </span>
                          <span className="font-mono-num font-bold text-[var(--accent-primary-text)]">
                            {ev.enabled ? `${ev.score >= 0 ? '+' : ''}${ev.score.toFixed(3)}` : 'Disabled'}
                          </span>
                        </div>
                        <code className="block break-all font-mono-num text-[11px] text-[var(--text-secondary)]">
                          {ev.compiledFormula}
                        </code>
                        {ev.diagnostics.length > 0 ? (
                          <div className="space-y-0.5 text-[11px] text-[var(--status-warning)]">
                            {ev.diagnostics.map((d, di) => (
                              <div key={di}>
                                [{d.severity}] {d.message}
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Variable Inspector (Team & PerChar) */}
            <Card variant="default" padding="md">
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold tracking-wider text-[var(--text-primary)]">
                    Team &amp; PerChar Variable Inspector
                  </h3>
                  <div className="flex items-center gap-1">
                    {(['all', 'team', 'perChar'] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setVarScope(s)}
                        className={[
                          'rounded-sm border px-2 py-0.5 text-xs font-semibold',
                          varScope === s
                            ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
                        ].join(' ')}
                      >
                        {s === 'all' ? 'All' : s === 'team' ? 'Team' : 'PerChar'}
                      </button>
                    ))}
                  </div>
                </div>

                <SearchInput
                  value={varQuery}
                  onChange={setVarQuery}
                  placeholder="Filter variables (e.g. Disorder, Crit, damageFocus)..."
                />

                {varScope !== 'perChar' ? (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[var(--text-muted)]">
                      Team Context Variables ({filteredTeamVars.length})
                    </div>
                    <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto pr-1 sm:grid-cols-2">
                      {filteredTeamVars.map((v) => (
                        <div
                          key={v.key}
                          className="flex items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-1 text-xs"
                        >
                          <span className="truncate font-mono-num text-[var(--text-secondary)]">
                            {v.key}
                          </span>
                          <span className="font-mono-num shrink-0 font-semibold text-[var(--text-primary)]">
                            {typeof v.value === 'number'
                              ? Number(v.value.toFixed(3))
                              : String(v.value)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {varScope !== 'team' ? (
                  <div className="space-y-2 border-t border-[var(--border-default)] pt-2">
                    <div className="text-xs font-semibold text-[var(--text-muted)]">
                      Per-Agent Runtime Variables (p1 / p2 / p3)
                    </div>
                    {result.perCharVariables.map((agentVars, idx) => {
                      const vars = normalizedQuery
                        ? agentVars.variables.filter((v) =>
                            v.key.toLowerCase().includes(normalizedQuery)
                          )
                        : agentVars.variables;
                      return (
                        <details
                          key={`${agentVars.characterId}-${idx}`}
                          className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2"
                        >
                          <summary className="cursor-pointer text-xs font-semibold text-[var(--text-primary)]">
                            p{idx + 1}: {agentVars.characterName} ({vars.length} fields)
                          </summary>
                          <div className="mt-2 grid max-h-48 grid-cols-1 gap-1 overflow-y-auto pr-1 sm:grid-cols-2">
                            {vars.map((v) => (
                              <div
                                key={v.key}
                                className="flex items-center justify-between gap-2 rounded-sm bg-[var(--bg-surface)] px-2 py-1 text-xs"
                              >
                                <span className="truncate font-mono-num text-[var(--text-secondary)]">
                                  {v.key}
                                </span>
                                <span className="font-mono-num shrink-0 font-semibold text-[var(--text-primary)]">
                                  {typeof v.value === 'number'
                                    ? Number(v.value.toFixed(3))
                                    : String(v.value)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </details>
                      );
                    })}
                  </div>
                ) : null}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  );
}
