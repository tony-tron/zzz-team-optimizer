import { useRef, useState, type ChangeEvent, type JSX } from 'react';
import { ConflictDiffCard } from '@/components/effects';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  SegmentedControl,
  ThemeToggle,
  WhatsNewModal,
  countUnreadChangelogEntries,
} from '@/components/ui';
import { useActionFeedback, useOptimizer } from '@/context';
import { CANONICAL_CHANGELOG, LATEST_DATA_VERSION } from '@/data';
import {
  CheckIcon,
  CloudCheckIcon,
  CloudOffIcon,
  ConflictDiffIcon,
  ResetIcon,
  SettingsIcon,
  SparklesIcon,
  SyncIcon,
  WarningIcon,
} from '@/icons';
import { cloneValue } from '@/schema';
import { useAuthSync, useMergedCharacters, useUserProfile } from '@/state';
import { AuthModal } from './AuthModal';
import { LabPanel } from './LabPanel';
import { MaintainerToolsPanel } from './MaintainerToolsPanel';
import { promptPwaInstall, usePwaInstallStatus } from './pwaInstallStore';

export type ConfigSectionId = 'general' | 'lab' | 'maintainer';

export interface SettingsViewProps {
  onOpenAuthModal?: () => void;
  onOpenWhatsNew?: () => void;
  initialSection?: ConfigSectionId;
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

export function SettingsView({
  onOpenAuthModal,
  onOpenWhatsNew,
  initialSection,
}: SettingsViewProps): JSX.Element {
  const {
    profile,
    migrationWarnings,
    theme,
    resolvedTheme,
    setTheme,
    builtIds,
    setBuiltIds,
    investments,
    resetAllInvestments,
    resetAllCharacterOverrides,
    isTierListParamsCustomized,
    resetTierListParams,
    keepOverrideConflict,
    acceptUpstreamConflict,
    restoreProfileFields,
    importProfileFromJson,
    exportProfileAsJson,
    markChangelogSeen,
  } = useUserProfile();

  const { characters, customizedFieldsByChar, allConflicts, conflictCount } =
    useMergedCharacters();
  const authSync = useAuthSync();
  const {
    openCharacterDetail,
    stats,
    ready,
    settingsSection: contextSection,
    setSettingsSection: setContextSection,
  } = useOptimizer();
  const { confirmAction } = useActionFeedback();
  const pwaInstall = usePwaInstallStatus();

  const [localSection, setLocalSection] = useState<ConfigSectionId>(
    initialSection ?? 'general'
  );
  const activeSection = initialSection !== undefined ? localSection : contextSection;
  const setActiveSection =
    initialSection !== undefined ? setLocalSection : setContextSection;
  const [localAuthModalOpen, setLocalAuthModalOpen] = useState(false);
  const [localWhatsNewOpen, setLocalWhatsNewOpen] = useState(false);

  const [importText, setImportText] = useState('');
  const [importFeedback, setImportFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
    warnings: string[];
  } | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleOpenAuth = () => {
    if (onOpenAuthModal) {
      onOpenAuthModal();
    } else {
      setLocalAuthModalOpen(true);
    }
  };

  const handleOpenWhatsNew = () => {
    if (onOpenWhatsNew) {
      onOpenWhatsNew();
    } else {
      setLocalWhatsNewOpen(true);
    }
  };

  const unreadChangelogCount = countUnreadChangelogEntries(
    CANONICAL_CHANGELOG,
    profile.lastSeenChangelogVersion
  );

  const customizedAgentCount = Object.keys(customizedFieldsByChar).length;
  const totalOverrideFieldCount = Object.values(customizedFieldsByChar).reduce(
    (sum, fields) => sum + fields.length,
    0
  );
  const hasAnyCustomizations =
    customizedAgentCount > 0 || isTierListParamsCustomized;
  const releasedAgentIds = characters.filter((c) => c.released).map((c) => c.id);

  const byteRatio = Math.min(
    1,
    authSync.maxProfileByteSize > 0
      ? authSync.profileByteSize / authSync.maxProfileByteSize
      : 0
  );
  const bytePercent = Math.round(byteRatio * 100);

  const handleSyncNow = async () => {
    setSyncBusy(true);
    try {
      await authSync.flushSync();
      setActionFeedback('Cloud profile synchronized.');
    } catch (err) {
      setActionFeedback(
        err instanceof Error ? err.message : 'Failed to synchronize profile.'
      );
    } finally {
      setSyncBusy(false);
    }
  };

  const handleImportSubmit = (rawJson: string) => {
    if (!rawJson.trim()) {
      setImportFeedback({
        type: 'error',
        message: 'Paste profile JSON or choose a .json file first.',
        warnings: [],
      });
      return;
    }
    const result = importProfileFromJson(rawJson);
    if (result.error) {
      setImportFeedback({
        type: 'error',
        message: result.error,
        warnings: result.warnings,
      });
      return;
    }
    setImportFeedback({
      type: 'success',
      message: 'Profile imported and validated cleanly.',
      warnings: result.warnings,
    });
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setImportText(text);
      handleImportSubmit(text);
    } catch (err) {
      setImportFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to read JSON file.',
        warnings: [],
      });
    } finally {
      event.target.value = '';
    }
  };

  const handleCopyProfileJson = async () => {
    const ok = await copyText(exportProfileAsJson());
    setActionFeedback(
      ok
        ? 'Copied full profile JSON to clipboard.'
        : 'Clipboard unavailable — use Download Profile JSON.'
    );
  };

  const handleMarkAllReleasedBuilt = () => {
    const prevBuiltIds = [...builtIds];
    const prevBuiltSet = new Set(prevBuiltIds);
    const releasedSet = new Set(releasedAgentIds);
    const newlyBuiltCount = releasedAgentIds.filter((id) => !prevBuiltSet.has(id)).length;
    const unmarkedUnreleasedCount = prevBuiltIds.filter((id) => !releasedSet.has(id)).length;

    const details: string[] = [
      `Built roster count will change from ${prevBuiltIds.length} to ${releasedAgentIds.length} released agent${releasedAgentIds.length === 1 ? '' : 's'}.`,
    ];
    if (newlyBuiltCount > 0) {
      details.push(
        `${newlyBuiltCount} currently unbuilt released agent${newlyBuiltCount === 1 ? '' : 's'} will be marked Built.`
      );
    }
    if (unmarkedUnreleasedCount > 0) {
      details.push(
        `${unmarkedUnreleasedCount} unreleased agent${unmarkedUnreleasedCount === 1 ? '' : 's'} currently marked Built will be unmarked.`
      );
    }
    details.push(
      'Built-filtered Teams, Endgame, and Who To Build rankings will recalculate immediately.'
    );

    confirmAction({
      title: `Mark All ${releasedAgentIds.length} Released Agents Built?`,
      description: `This will set all ${releasedAgentIds.length} released agents as Built in your roster profile.`,
      details,
      confirmLabel: `Mark ${releasedAgentIds.length} Built`,
      tone: 'primary',
      onConfirm: () => {
        setBuiltIds(releasedAgentIds);
      },
      undoLabel: `Marked all ${releasedAgentIds.length} released agents as Built.`,
      onUndo: () => {
        restoreProfileFields({ builtIds: prevBuiltIds });
      },
    });
  };

  const handleClearBuilt = () => {
    const prevBuiltIds = [...builtIds];
    const clearedCount = prevBuiltIds.length;
    if (clearedCount === 0) return;

    confirmAction({
      title: 'Clear All Built Flags?',
      description: `This will remove the Built status from all ${clearedCount} built agent${clearedCount === 1 ? '' : 's'} in your roster.`,
      details: [
        `Clears all ${clearedCount} Built flag${clearedCount === 1 ? '' : 's'} (Built count becomes 0/${characters.length}).`,
        'Built-only views (Endgame, Who To Build, and Built-filtered Teams) will have no built agents until you mark agents again.',
        'Does not remove Mindscape/W-Engine investments or custom stat overrides.',
      ],
      confirmLabel: 'Clear All Built',
      tone: 'danger',
      onConfirm: () => {
        setBuiltIds([]);
      },
      undoLabel: `Cleared ${clearedCount} Built flag${clearedCount === 1 ? '' : 's'}.`,
      onUndo: () => {
        restoreProfileFields({ builtIds: prevBuiltIds });
      },
    });
  };

  const customInvestmentCount = Object.keys(investments ?? {}).length;

  const handleResetAllCustomizations = () => {
    if (!hasAnyCustomizations) return;
    const prevOverrides = cloneValue(profile.overrides);

    const details: string[] = [];
    if (customizedAgentCount > 0) {
      details.push(
        `Removes ${totalOverrideFieldCount} custom field override${totalOverrideFieldCount === 1 ? '' : 's'} across ${customizedAgentCount} agent${customizedAgentCount === 1 ? '' : 's'}.`
      );
    }
    if (isTierListParamsCustomized) {
      details.push(
        'Resets custom Tier List weights, Meta threshold, and tier breakpoints back to defaults.'
      );
    }
    details.push(
      'Does not clear your Built flags or Mindscape/W-Engine investments.'
    );

    confirmAction({
      title: 'Reset All Customizations?',
      description:
        'This will discard all local character stat/synergy overrides and reset any custom Tier List parameters back to canonical defaults.',
      details,
      confirmLabel: 'Reset All Customizations',
      tone: 'danger',
      onConfirm: () => {
        resetAllCharacterOverrides();
        resetTierListParams();
      },
      undoLabel: 'Reset all character overrides and Tier List parameters.',
      onUndo: () => {
        restoreProfileFields({ overrides: prevOverrides });
      },
    });
  };

  const handleResetAllInvestments = () => {
    if (customInvestmentCount === 0) return;
    const prevInvestments = cloneValue(profile.investments);
    const affectedNames = Object.keys(investments ?? {}).map(
      (id) => characters.find((c) => c.id === id)?.name ?? id
    );
    const previewList =
      affectedNames.length <= 5
        ? affectedNames.join(', ')
        : `${affectedNames.slice(0, 5).join(', ')}, and ${affectedNames.length - 5} more`;

    confirmAction({
      title: 'Reset All Mindscape & W-Engine Investments?',
      description: `This will reset custom Mindscape and Signature W-Engine investments for ${customInvestmentCount} agent${customInvestmentCount === 1 ? '' : 's'} back to their canonical baseline defaults (Limited S-Rank M0W0, Standard S-Rank M2W1, A-Rank & Free M6W5, P6).`,
      details: [
        `Affected agents (${customInvestmentCount}): ${previewList}.`,
        'All team scores, Tier List ratings, and Pull Advisor recommendations will recalculate immediately.',
        'Does not change your Built flags or custom character overrides.',
      ],
      confirmLabel: 'Reset Investments',
      tone: 'danger',
      onConfirm: () => {
        resetAllInvestments();
      },
      undoLabel: `Reset investments for ${customInvestmentCount} agent${customInvestmentCount === 1 ? '' : 's'} to baseline.`,
      onUndo: () => {
        restoreProfileFields({ investments: prevInvestments });
      },
    });
  };

  const handleInstallPwa = async () => {
    const outcome = await promptPwaInstall();
    if (outcome === 'accepted') {
      setActionFeedback('App installation accepted — launching standalone PWA experience.');
    } else if (outcome === 'dismissed') {
      setActionFeedback('App installation dismissed — you can install later from here or your browser menu.');
    }
  };

  const syncBadgeVariant =
    authSync.syncStatus === 'synced'
      ? 'success'
      : authSync.syncStatus === 'error'
        ? 'danger'
        : authSync.syncStatus === 'offline'
          ? 'warning'
          : authSync.syncStatus === 'syncing'
            ? 'info'
            : 'default';

  return (
    <div className="space-y-5" data-testid="settings-view">
      {/* Header Banner */}
      <div className="flex flex-col gap-3 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          <SettingsIcon
            size={18}
            className="shrink-0 text-[var(--accent-primary-text)]"
          />
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold tracking-wide text-[var(--text-primary)]">
              Config &amp; Optimizer Workspace
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Data <span className="font-mono-num">v{LATEST_DATA_VERSION}</span> ·{' '}
              {builtIds.length}/{characters.length} Built · {customizedAgentCount}{' '}
              Customized ·{' '}
              {ready && stats
                ? `${stats.validTeamsCount.toLocaleString()} valid teams indexed`
                : 'Engine warming up'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl<ConfigSectionId>
            ariaLabel="Config section"
            size="sm"
            value={activeSection}
            onChange={setActiveSection}
            options={[
              {
                value: 'general',
                label: conflictCount > 0 ? `General (${conflictCount})` : 'General',
              },
              { value: 'lab', label: 'Lab' },
              { value: 'maintainer', label: 'Maintainer' },
            ]}
          />
        </div>
      </div>

      {actionFeedback ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-sm border border-[color-mix(in_srgb,var(--status-info)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-info)_12%,transparent)] px-3.5 py-2.5 text-xs text-[var(--status-info)]"
        >
          <span>{actionFeedback}</span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="font-semibold hover:underline"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {activeSection === 'lab' ? <LabPanel /> : null}
      {activeSection === 'maintainer' ? <MaintainerToolsPanel /> : null}

      {activeSection === 'general' ? (
        <>
          {/* Top Grid: 1. Cloud Account & Sync + 2. Appearance & App */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* 1. Cloud Account & Sync Card */}
        <Card variant="default" padding="md">
          <CardHeader
            actions={
              <Badge
                variant={syncBadgeVariant}
                dot
                icon={
                  authSync.syncStatus === 'synced' ? (
                    <CloudCheckIcon size={13} />
                  ) : authSync.syncStatus === 'syncing' ? (
                    <SyncIcon size={13} className="animate-spin" />
                  ) : authSync.syncStatus === 'error' ? (
                    <WarningIcon size={13} />
                  ) : (
                    <CloudOffIcon size={13} />
                  )
                }
              >
                {authSync.syncStatus.toUpperCase()}
              </Badge>
            }
          >
            <CardTitle>Cloud Account &amp; Sync</CardTitle>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              {authSync.isGuest
                ? 'Guest Mode — changes persist instantly in localStorage.'
                : `Signed in as ${
                    authSync.user?.displayName ||
                    authSync.user?.email ||
                    authSync.user?.phoneNumber ||
                    authSync.user?.uid
                  }`}
            </p>
          </CardHeader>

          <CardContent className="mt-4 space-y-3.5">
            {authSync.syncError ? (
              <div
                role="alert"
                className="rounded-sm border border-[color-mix(in_srgb,var(--status-danger)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-danger)_12%,transparent)] p-2.5 text-xs text-[var(--status-danger)]"
              >
                {authSync.syncError}
              </div>
            ) : null}

            {/* <200 KB Profile Byte Meter */}
            <div className="space-y-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[var(--text-secondary)]">
                  Firestore Profile Size Guard (&lt;200 KB)
                </span>
                <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                  {authSync.profileByteSize.toLocaleString()} /{' '}
                  {authSync.maxProfileByteSize.toLocaleString()} bytes ({bytePercent}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-sm bg-[var(--bg-elevated)]">
                <div
                  className={[
                    'h-full transition-all',
                    bytePercent >= 95
                      ? 'bg-[var(--status-danger)]'
                      : bytePercent >= 75
                        ? 'bg-[var(--status-warning)]'
                        : 'bg-[var(--status-success)]',
                  ].join(' ')}
                  style={{ width: `${Math.max(2, bytePercent)}%` }}
                />
              </div>
            </div>

            {authSync.lastSyncedAt ? (
              <p className="font-mono-num text-xs text-[var(--text-muted)]">
                Last cloud sync: {new Date(authSync.lastSyncedAt).toLocaleString()}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" size="sm" onClick={handleOpenAuth}>
                {authSync.isGuest ? 'Sign In / Link Account' : 'Manage Account'}
              </Button>
              {!authSync.isGuest ? (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={syncBusy}
                    onClick={handleSyncNow}
                    leftIcon={<SyncIcon size={14} />}
                  >
                    Sync Now
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => void authSync.signOut()}
                  >
                    Sign Out
                  </Button>
                </>
              ) : null}
            </div>
          </CardContent>
        </Card>

        {/* 2. Appearance & App Card */}
        <Card variant="default" padding="md">
          <CardHeader
            actions={
              pwaInstall.isStandalone ? (
                <Badge variant="success" mono>
                  Installed App
                </Badge>
              ) : pwaInstall.canInstall ? (
                <Badge variant="accent" mono>
                  Install Ready
                </Badge>
              ) : (
                <Badge variant="default" mono>
                  Web App
                </Badge>
              )
            }
          >
            <CardTitle>Appearance &amp; App</CardTitle>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Switch between New Eridu Dark, Daylight Light, or OS System theme, and install for offline use.
            </p>
          </CardHeader>

          <CardContent className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Theme Mode
                </div>
                <div className="text-xs text-[var(--text-secondary)]">
                  Active palette:{' '}
                  <span className="font-mono-num capitalize">{resolvedTheme}</span>
                </div>
              </div>
              <ThemeToggle value={theme} onChange={setTheme} variant="segmented" />
            </div>

            <div className="space-y-2 border-t border-[var(--border-default)] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    App Installation &amp; Offline Support
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {pwaInstall.isStandalone
                      ? 'Running in standalone app mode with offline cache enabled.'
                      : pwaInstall.canInstall
                        ? 'Install ZZZ Optimizer as a standalone desktop or home-screen app.'
                        : pwaInstall.isIosSafari
                          ? 'On iOS Safari, tap Share → Add to Home Screen to install offline.'
                          : 'Offline cache is active; your browser will offer install when supported.'}
                  </p>
                </div>
                {pwaInstall.canInstall && !pwaInstall.isStandalone ? (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={pwaInstall.installing}
                    onClick={() => void handleInstallPwa()}
                    data-testid="pwa-install-btn"
                  >
                    {pwaInstall.installing ? 'Prompting...' : 'Install App'}
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="space-y-2 border-t border-[var(--border-default)] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Feedback &amp; Bug Reports
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Share suggestions, balance notes, or bug reports via the feedback form.
                  </p>
                </div>
                <a
                  href="https://forms.gle/4bczr7UB9v4QB7UN9"
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="feedback-form-link"
                  className="inline-flex min-h-[34px] shrink-0 items-center justify-center rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-active)] hover:text-[var(--accent-primary-text)]"
                >
                  Open Feedback Form ↗
                </a>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 3. Upstream Conflict Resolution Center */}
      {conflictCount > 0 ? (
        <Card
          variant="default"
          padding="md"
          active
          data-testid="conflict-resolution-center"
        >
          <CardHeader
            actions={
              <Badge
                variant="warning"
                mono
                icon={<ConflictDiffIcon size={13} />}
              >
                {conflictCount} {conflictCount === 1 ? 'Conflict' : 'Conflicts'}
              </Badge>
            }
          >
            <CardTitle>Upstream Conflict Resolution Center</CardTitle>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              When canonical agent data updates after you saved a local override, choose
              whether to keep your custom value or accept the new canonical base.
            </p>
          </CardHeader>

          <CardContent className="mt-3.5">
            <div className="space-y-3">
              {allConflicts.map((conflict) => (
                <ConflictDiffCard
                  key={`${conflict.characterId}:${conflict.fieldPath}`}
                  conflict={conflict}
                  onKeepMine={(c) =>
                    keepOverrideConflict(c.characterId, c.fieldPath)
                  }
                  onAcceptNewBase={(c) =>
                    acceptUpstreamConflict(c.characterId, c.fieldPath)
                  }
                  onEdit={(c) => openCharacterDetail(c.characterId)}
                />
              ))}
            </div>
          </CardContent>
        </Card>
      ) : (
        <div
          data-testid="conflict-resolution-center"
          className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs"
        >
          <div className="flex items-center gap-2 text-[var(--text-secondary)]">
            <CheckIcon size={14} className="shrink-0 text-[var(--status-success)]" />
            <span>
              All overrides up to date against canonical{' '}
              <span className="font-mono-num">v{LATEST_DATA_VERSION}</span>.
            </span>
          </div>
          <Badge variant="success" mono>
            0 Conflicts
          </Badge>
        </div>
      )}

      {/* Middle Section: 4. Profile Backup & Bulk Roster Controls */}
      <div className="space-y-4">
        {/* 4. Profile Backup & Bulk Roster Controls */}
        <Card variant="default" padding="md">
          <CardHeader
            actions={
              <Button
                variant="outline"
                size="sm"
                leftIcon={<SparklesIcon size={14} />}
                onClick={handleOpenWhatsNew}
              >
                Open What&apos;s New
                {unreadChangelogCount > 0 ? ` (${unreadChangelogCount})` : ''}
              </Button>
            }
          >
            <CardTitle>Profile Backup &amp; Bulk Roster Controls</CardTitle>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Export or restore your full user profile JSON, or bulk-update Built
              flags, investments, and overrides.
            </p>
          </CardHeader>

          <CardContent className="mt-4 space-y-4">
            {/* Bulk Roster Controls */}
            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Bulk Roster &amp; Reset Controls
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleMarkAllReleasedBuilt}
                >
                  Mark All Released Built ({releasedAgentIds.length})
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleClearBuilt}
                  disabled={builtIds.length === 0}
                >
                  Clear Built
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<ResetIcon size={14} />}
                  onClick={handleResetAllInvestments}
                  disabled={customInvestmentCount === 0}
                >
                  Reset Investments ({customInvestmentCount})
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<ResetIcon size={14} />}
                  onClick={handleResetAllCustomizations}
                  disabled={!hasAnyCustomizations}
                >
                  Reset All Customizations
                </Button>
              </div>
            </div>

            {/* Export / Import Profile JSON */}
            <div className="space-y-2.5 border-t border-[var(--border-default)] pt-3.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Profile JSON Backup &amp; Restore
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() =>
                    downloadJsonFile(
                      `zzz-user-profile-v${LATEST_DATA_VERSION}.json`,
                      exportProfileAsJson()
                    )
                  }
                >
                  Export Profile JSON
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void handleCopyProfileJson()}
                >
                  Copy Profile JSON
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Import JSON File
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileChange}
                  className="hidden"
                  aria-label="Import UserProfile JSON file"
                />
              </div>

              <div className="space-y-2">
                <textarea
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  rows={4}
                  placeholder="Paste UserProfile JSON here to import and run schema migration..."
                  aria-label="Paste UserProfile JSON"
                  className="font-mono-num w-full rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleImportSubmit(importText)}
                  >
                    Import Profile JSON
                  </Button>
                </div>
              </div>

              {importFeedback ? (
                <div
                  role={importFeedback.type === 'error' ? 'alert' : 'status'}
                  className={[
                    'rounded-sm border p-2.5 text-xs',
                    importFeedback.type === 'error'
                      ? 'border-[color-mix(in_srgb,var(--status-danger)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-danger)_12%,transparent)] text-[var(--status-danger)]'
                      : 'border-[color-mix(in_srgb,var(--status-success)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-success)_12%,transparent)] text-[var(--status-success)]',
                  ].join(' ')}
                >
                  <div className="font-semibold">{importFeedback.message}</div>
                  {importFeedback.warnings.length > 0 ? (
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[var(--text-primary)]">
                      {importFeedback.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}

              {migrationWarnings.length > 0 ? (
                <div
                  data-testid="profile-migration-warnings"
                  className="rounded-sm border border-[color-mix(in_srgb,var(--status-warning)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-warning)_12%,transparent)] p-2.5 text-xs"
                >
                  <div className="font-semibold text-[var(--status-warning)]">
                    Schema Migration Notices ({migrationWarnings.length})
                  </div>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[var(--text-primary)]">
                    {migrationWarnings.map((warning, idx) => (
                      <li key={idx}>{warning}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </div>
        </>
      ) : null}

      {/* Local fallback modals when SettingsView is rendered standalone */}
      {!onOpenAuthModal ? (
        <AuthModal
          isOpen={localAuthModalOpen}
          onClose={() => setLocalAuthModalOpen(false)}
        />
      ) : null}
      {!onOpenWhatsNew ? (
        <WhatsNewModal
          isOpen={localWhatsNewOpen}
          onClose={() => {
            setLocalWhatsNewOpen(false);
            markChangelogSeen(LATEST_DATA_VERSION);
          }}
          catalog={CANONICAL_CHANGELOG}
          lastSeenVersion={profile.lastSeenChangelogVersion}
          onMarkAllRead={(ver) => markChangelogSeen(ver)}
          onSelectCharacter={(charId) => {
            setLocalWhatsNewOpen(false);
            openCharacterDetail(charId);
          }}
        />
      ) : null}
    </div>
  );
}
