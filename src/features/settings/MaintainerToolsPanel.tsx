import { useMemo, useState, type JSX } from 'react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui';
import {
  CANONICAL_CHARACTERS,
  CANONICAL_ROTATIONS,
  LATEST_DATA_VERSION,
} from '@/data';
import {
  diffCanonicalRotations,
  exportMergedRotationsJson,
  exportSingleEndgamePresetJson,
  getDeadlyAssaultPreset,
  resetAllEndgameSessionModes,
  useEndgameSessionState,
  validateEndgamePresetForExport,
  type CoreRotationMode,
} from '@/features/endgame';
import { CheckIcon, CodeIcon, ResetIcon, WarningIcon } from '@/icons';
import {
  diffCanonicalCharacters,
  formatChangelogSnippet,
  validateCharacterSchema,
} from '@/schema';
import { useMergedCharacters, useUserProfile } from '@/state';
import type { Character } from '@/types';

export interface MaintainerSchemaReport {
  totalCount: number;
  validCount: number;
  invalidItems: Array<{
    character: Character;
    errors: string[];
  }>;
}

export function buildMaintainerSchemaReport(
  characters: readonly Character[]
): MaintainerSchemaReport {
  const invalidItems: Array<{ character: Character; errors: string[] }> = [];
  for (const char of characters) {
    const errors = validateCharacterSchema(char);
    if (errors.length > 0) {
      invalidItems.push({ character: char, errors });
    }
  }
  return {
    totalCount: characters.length,
    validCount: characters.length - invalidItems.length,
    invalidItems,
  };
}

export function suggestNextPatchVersion(version: string): string {
  const parts = version
    .trim()
    .split('.')
    .map((p) => Number.parseInt(p, 10));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n) && n >= 0)) {
    return `${parts[0]}.${parts[1]}.${parts[2]! + 1}`;
  }
  return `${version.trim() || '1.0.0'}.1`;
}

function downloadJsonFile(filename: string, content: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  document.body.removeChild(textarea);
  return copied;
}

export function MaintainerToolsPanel(): JSX.Element {
  const { exportOverridesAsJson, exportMergedCharactersAsJson } = useUserProfile();
  const { characters } = useMergedCharacters();
  const { presetsByMode, presetsById } = useEndgameSessionState();

  const [targetVersion, setTargetVersion] = useState<string>(() =>
    suggestNextPatchVersion(LATEST_DATA_VERSION)
  );
  const [targetDate, setTargetDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [selectedExportMode, setSelectedExportMode] =
    useState<CoreRotationMode | 'custom' | 'deadly-assault-adversity'>('deadly-assault');
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [showSchemaDetails, setShowSchemaDetails] = useState<boolean>(false);

  const canonicalDiff = useMemo(
    () => diffCanonicalCharacters(CANONICAL_CHARACTERS, characters),
    [characters]
  );

  const rotationsDiff = useMemo(
    () => diffCanonicalRotations(CANONICAL_ROTATIONS, presetsByMode, presetsById),
    [presetsByMode, presetsById]
  );

  const adversityPreset = useMemo(
    () =>
      presetsById['deadly-assault-adversity'] ??
      getDeadlyAssaultPreset('adversity', CANONICAL_ROTATIONS.rotations),
    [presetsById]
  );

  const rotationValidationErrors = useMemo(() => {
    const modesToCheck: readonly (CoreRotationMode | 'custom')[] = [
      'shiyu-frontier-4',
      'shiyu-frontier-5',
      'deadly-assault',
      'custom',
    ];
    const baseErrors = modesToCheck.flatMap((m) =>
      validateEndgamePresetForExport(presetsByMode[m])
    );
    const advErrors = adversityPreset
      ? validateEndgamePresetForExport(adversityPreset)
      : [];
    return [...baseErrors, ...advErrors];
  }, [presetsByMode, adversityPreset]);

  const mergedRotationsJson = useMemo(
    () =>
      exportMergedRotationsJson(
        CANONICAL_ROTATIONS,
        presetsByMode,
        targetDate.trim() || undefined,
        presetsById
      ),
    [presetsByMode, presetsById, targetDate]
  );

  const selectedPresetJson = useMemo(() => {
    if (selectedExportMode === 'deadly-assault-adversity') {
      return adversityPreset
        ? exportSingleEndgamePresetJson(adversityPreset)
        : '';
    }
    return exportSingleEndgamePresetJson(presetsByMode[selectedExportMode]);
  }, [presetsByMode, selectedExportMode, adversityPreset]);

  const changelogSnippetJson = useMemo(() => {
    const snippet = formatChangelogSnippet(
      canonicalDiff,
      targetVersion.trim() || suggestNextPatchVersion(LATEST_DATA_VERSION),
      targetDate.trim() || undefined
    );
    return JSON.stringify(snippet, null, 2);
  }, [canonicalDiff, targetVersion, targetDate]);

  const schemaReport = useMemo(
    () => buildMaintainerSchemaReport(characters),
    [characters]
  );

  const handleCopy = async (label: string, text: string) => {
    const ok = await copyText(text);
    setCopyFeedback(
      ok
        ? `Copied ${label} to clipboard.`
        : `Clipboard unavailable — use Download for ${label}.`
    );
    setTimeout(() => {
      setCopyFeedback((prev) =>
        prev && prev.includes(label) ? null : prev
      );
    }, 3000);
  };

  return (
    <Card
      variant="default"
      padding="md"
      hazardAccent
      data-testid="maintainer-tools-panel"
    >
      <CardHeader
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant={
                schemaReport.invalidItems.length === 0 ? 'success' : 'danger'
              }
              mono
              icon={
                schemaReport.invalidItems.length === 0 ? (
                  <CheckIcon size={12} />
                ) : (
                  <WarningIcon size={12} />
                )
              }
            >
              Schema: {schemaReport.validCount}/{schemaReport.totalCount} Valid
            </Badge>
            <Badge variant="outline" mono>
              {canonicalDiff.affectedCharacterIds.length} Modified
            </Badge>
          </div>
        }
      >
        <div className="flex items-center gap-2">
          <CodeIcon size={17} className="text-[var(--accent-primary-text)]" />
          <CardTitle>Maintainer Tools · Git-First Update Path</CardTitle>
        </div>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          Test agent balance changes in-app, validate all {schemaReport.totalCount}{' '}
          canonical invariants, inspect field/formula diffs, and export{' '}
          <code className="font-mono-num">data/characters.json</code> +{' '}
          <code className="font-mono-num">data/changelog.json</code> PR snippets.
        </p>
      </CardHeader>

      <CardContent className="mt-4 space-y-4">
        {/* Export Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              downloadJsonFile(
                `zzz-overrides-patch-v${LATEST_DATA_VERSION}.json`,
                exportOverridesAsJson()
              )
            }
          >
            Export Overrides Patch JSON
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleCopy('Overrides Patch JSON', exportOverridesAsJson())}
          >
            Copy Overrides Patch
          </Button>

          <Button
            variant="primary"
            size="sm"
            onClick={() =>
              downloadJsonFile('characters.json', exportMergedCharactersAsJson())
            }
          >
            Export Merged Characters JSON
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              void handleCopy(
                'Merged Characters JSON',
                exportMergedCharactersAsJson()
              )
            }
          >
            Copy Merged Characters JSON
          </Button>
        </div>

        {copyFeedback ? (
          <div
            role="status"
            className="rounded-sm border border-[color-mix(in_srgb,var(--status-info)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-info)_12%,transparent)] px-3 py-2 text-xs text-[var(--status-info)]"
          >
            {copyFeedback}
          </div>
        ) : null}

        {/* Schema Validation Check across all 64 agents */}
        <section className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {schemaReport.invalidItems.length === 0 ? (
                <CheckIcon
                  size={15}
                  className="text-[var(--status-success)]"
                />
              ) : (
                <WarningIcon
                  size={15}
                  className="text-[var(--status-danger)]"
                />
              )}
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Roster Schema Check
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowSchemaDetails((prev) => !prev)}
              className="text-xs font-medium text-[var(--accent-primary-text)] hover:underline"
            >
              {showSchemaDetails ? 'Hide Details' : 'Inspect Results'}
            </button>
          </div>

          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {schemaReport.invalidItems.length === 0
              ? `All ${schemaReport.totalCount} agents pass kebab-case ID, 0.25 baseStrength step, fieldTime <= 2.0, enum, predicate, and EffectBlock checks.`
              : `${schemaReport.invalidItems.length} of ${schemaReport.totalCount} agents reported schema errors.`}
          </p>

          {(showSchemaDetails || schemaReport.invalidItems.length > 0) && (
            <div className="mt-2.5 max-h-52 space-y-2 overflow-y-auto rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 text-xs">
              {schemaReport.invalidItems.length === 0 ? (
                <div className="font-mono-num text-[var(--status-success)]">
                  PASS · {schemaReport.totalCount}/{schemaReport.totalCount} canonical
                  + merged characters verified cleanly.
                </div>
              ) : (
                schemaReport.invalidItems.map(({ character, errors }) => (
                  <div
                    key={character.id}
                    className="rounded-sm border border-[color-mix(in_srgb,var(--status-danger)_40%,transparent)] bg-[color-mix(in_srgb,var(--status-danger)_10%,transparent)] p-2"
                  >
                    <div className="font-semibold text-[var(--status-danger)]">
                      {character.name} ({character.id})
                    </div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[var(--text-primary)]">
                      {errors.map((err, idx) => (
                        <li key={idx} className="font-mono-num">
                          {err}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </div>
          )}
        </section>

        {/* Live Canonical Diff Viewer */}
        <section className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
              Canonical Data Diff
            </h4>
            <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-xs">
              <Badge variant="default" mono>
                +{canonicalDiff.addedCharacterIds.length} added
              </Badge>
              <Badge
                variant={
                  canonicalDiff.modifiedCharacterIds.length > 0
                    ? 'accent'
                    : 'default'
                }
                mono
              >
                ~{canonicalDiff.modifiedCharacterIds.length} modified
              </Badge>
              <Badge variant="default" mono>
                -{canonicalDiff.removedCharacterIds.length} removed
              </Badge>
            </div>
          </div>

          {canonicalDiff.changesByCharacter.length === 0 ? (
            <p className="mt-2 text-xs text-[var(--text-secondary)]">
              No local overrides differ from canonical{' '}
              <code className="font-mono-num">v{LATEST_DATA_VERSION}</code>. Edit any
              agent in the Roster tab to preview balance PR diffs and changelog
              entries here.
            </p>
          ) : (
            <div className="mt-2.5 max-h-64 space-y-2 overflow-y-auto">
              {canonicalDiff.changesByCharacter.map((item) => (
                <div
                  key={item.characterId}
                  className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-display font-bold text-[var(--text-primary)]">
                      {item.characterName}
                    </span>
                    <Badge variant="accent" mono>
                      {item.changeType} · {item.fieldChanges.length} fields
                    </Badge>
                  </div>
                  <ul className="mt-1.5 space-y-1">
                    {item.fieldChanges.map((fc) => (
                      <li
                        key={fc.fieldPath}
                        className="font-mono-num rounded-sm bg-[var(--bg-subtle)] px-2 py-1 text-xs text-[var(--text-secondary)] break-words"
                      >
                        <span className="font-semibold text-[var(--accent-primary-text)]">
                          {fc.fieldPath}
                        </span>
                        {': '}
                        <span>{fc.summary.replace(`${fc.fieldPath}: `, '')}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Endgame Rotations Export (data/rotations.json) */}
        <section
          data-testid="maintainer-rotations-export"
          className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
              Endgame Rotations Export (
              <code className="font-mono-num">data/rotations.json</code>)
            </h4>
            <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-xs">
              <Badge
                variant={rotationsDiff.hasChanges ? 'accent' : 'default'}
                mono
              >
                {rotationsDiff.modifiedPresetIds.length} Modified
              </Badge>
              {rotationValidationErrors.length > 0 ? (
                <Badge variant="danger" mono>
                  {rotationValidationErrors.length} Error
                  {rotationValidationErrors.length === 1 ? '' : 's'}
                </Badge>
              ) : (
                <Badge variant="success" mono>
                  Valid
                </Badge>
              )}
            </div>
          </div>

          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {rotationsDiff.hasChanges
              ? `Local stage overrides differ from canonical data in: ${rotationsDiff.modifiedPresetIds.join(', ')}. Ephemeral pins and bans are stripped automatically.`
              : 'Stage overrides are persisted in localStorage across reloads. Edit any Endgame stage to export merged JSON for '}
            {!rotationsDiff.hasChanges ? (
              <>
                <code className="font-mono-num">data/rotations.json</code>.
              </>
            ) : null}
          </p>

          {rotationValidationErrors.length > 0 && (
            <div className="mt-2 rounded-sm border border-[color-mix(in_srgb,var(--status-danger)_40%,transparent)] bg-[color-mix(in_srgb,var(--status-danger)_10%,transparent)] p-2 text-xs text-[var(--status-danger)]">
              <ul className="list-disc space-y-0.5 pl-4 font-mono-num">
                {rotationValidationErrors.map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <select
              aria-label="Select endgame mode preset to copy"
              value={selectedExportMode}
              onChange={(e) =>
                setSelectedExportMode(
                  e.target.value as
                    | CoreRotationMode
                    | 'custom'
                    | 'deadly-assault-adversity'
                )
              }
              className="min-h-[34px] rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
            >
              <option value="deadly-assault">Deadly Assault (Trial)</option>
              <option value="deadly-assault-adversity">
                Deadly Assault (Adversity)
              </option>
              <option value="shiyu-frontier-5">Shiyu Frontier 5</option>
              <option value="shiyu-frontier-4">Shiyu Frontier 4</option>
              <option value="custom">Custom</option>
            </select>

            <Button
              variant="primary"
              size="sm"
              onClick={() =>
                downloadJsonFile('rotations.json', mergedRotationsJson)
              }
            >
              Export Merged rotations.json
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void handleCopy('Merged rotations.json', mergedRotationsJson)
              }
            >
              Copy Merged rotations.json
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                void handleCopy(
                  `${selectedExportMode} Preset JSON`,
                  selectedPresetJson
                )
              }
            >
              Copy Selected Preset JSON
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={!rotationsDiff.hasChanges}
              leftIcon={<ResetIcon size={13} />}
              onClick={() => resetAllEndgameSessionModes()}
            >
              Reset Stage Overrides
            </Button>
          </div>

          <pre className="font-mono-num mt-2.5 max-h-48 overflow-auto rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 text-xs leading-relaxed text-[var(--text-primary)]">
            {selectedPresetJson}
          </pre>
        </section>

        {/* Auto-Generated Changelog Snippet Box */}
        <section className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
              Changelog Entry Generator
            </h4>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                void handleCopy('Changelog Snippet', changelogSnippetJson)
              }
            >
              Copy Changelog JSON
            </Button>
          </div>

          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="block text-xs">
              <span className="font-medium text-[var(--text-secondary)]">
                Target Version
              </span>
              <input
                type="text"
                value={targetVersion}
                onChange={(e) => setTargetVersion(e.target.value)}
                placeholder="3.2.12"
                className="font-mono-num mt-1 w-full rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-[var(--text-secondary)]">
                Release Date
              </span>
              <input
                type="text"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                placeholder="YYYY-MM-DD"
                className="font-mono-num mt-1 w-full rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
              />
            </label>
          </div>

          <pre className="font-mono-num mt-2.5 max-h-56 overflow-auto rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 text-xs leading-relaxed text-[var(--text-primary)]">
            {changelogSnippetJson}
          </pre>
        </section>
      </CardContent>
    </Card>
  );
}
