import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import type { AppNavTabId } from '@/components/layout';
import { ActionFeedbackProvider, OptimizerProvider } from '@/context';
import {
  CANONICAL_CHARACTERS,
  CANONICAL_ROTATIONS,
  DEFAULT_TIER_LIST_PARAMS,
  LATEST_DATA_VERSION,
} from '@/data';
import {
  diffCanonicalRotations,
  exportMergedRotationsJson,
  getDeadlyAssaultPreset,
  getEndgameSessionState,
  resetAllEndgameSessionModes,
  updateEndgameSessionPreset,
  updateEndgameSessionPresetById,
} from '@/features/endgame';
import { createDefaultUserProfile, diffCanonicalCharacters, formatChangelogSnippet } from '@/schema';
import { UserProfileProvider, applyProfileFieldsRestorePatch } from '@/state';
import type { UserProfile } from '@/types';
import {
  AuthModal,
  MaintainerToolsPanel,
  SettingsView,
  buildMaintainerSchemaReport,
  suggestNextPatchVersion,
} from '../index';

describe('MaintainerToolsPanel helpers & schema validation', () => {
  it('validates all 65 canonical characters with zero errors and flags schema violations', () => {
    const cleanReport = buildMaintainerSchemaReport(CANONICAL_CHARACTERS);
    expect(cleanReport.totalCount).toBe(65);
    expect(cleanReport.validCount).toBe(65);
    expect(cleanReport.invalidItems).toHaveLength(0);

    const broken = {
      ...CANONICAL_CHARACTERS[0]!,
      baseStrength: 4.1, // invalid non-0.25 increment
      fieldTime: 2.5, // invalid > 2.0
    };
    const brokenReport = buildMaintainerSchemaReport([
      broken,
      ...CANONICAL_CHARACTERS.slice(1),
    ]);
    expect(brokenReport.validCount).toBe(64);
    expect(brokenReport.invalidItems).toHaveLength(1);
    expect(
      brokenReport.invalidItems[0]?.errors.some((e) => e.includes('0.25 increments'))
    ).toBe(true);
    expect(
      brokenReport.invalidItems[0]?.errors.some((e) => e.includes('<= 2.0'))
    ).toBe(true);
  });

  it('suggests next patch version and formats live canonical changelog snippets', () => {
    expect(suggestNextPatchVersion('3.2.11')).toBe('3.2.12');
    expect(suggestNextPatchVersion('1.0.0')).toBe('1.0.1');

    const modified = CANONICAL_CHARACTERS.map((char, idx) =>
      idx === 0 ? { ...char, baseStrength: char.baseStrength + 0.25 } : char
    );
    const diff = diffCanonicalCharacters(CANONICAL_CHARACTERS, modified);
    expect(diff.modifiedCharacterIds).toEqual([CANONICAL_CHARACTERS[0]!.id]);

    const snippet = formatChangelogSnippet(diff, '3.2.12', '2026-12-06');
    expect(snippet.version).toBe('3.2.12');
    expect(snippet.affectedCharacterIds).toEqual([CANONICAL_CHARACTERS[0]!.id]);
    expect(snippet.details?.[0]).toContain('baseStrength');
  });
});

describe('AuthModal & SettingsView SSR Smoke Rendering', () => {
  it('renders AuthModal with Google, Passwordless Email Link, Phone SMS OTP, and Guest Merge notice', () => {
    const html = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        enableFirebaseSync: false,
        children: createElement(AuthModal, {
          isOpen: true,
          onClose: () => {},
        }),
      })
    );

    expect(html).toContain('Sign In &amp; Cloud Sync');
    expect(html).toContain('Automatic Guest Merge');
    expect(html).toContain('Continue with Google');
    expect(html).toContain('Passwordless Email Link');
    expect(html).toContain('Send Sign-In Link');
    expect(html).toContain('Phone SMS Verification');
    expect(html).toContain('phone-recaptcha-container');
    expect(html).toContain('Send SMS OTP');
  });

  it('renders SettingsView General tab with Cloud Sync, ThemeToggle, PWA Install helper, Backup, and Conflicts without debug clutter or v4.2 investment controls', () => {
    const firstChar = CANONICAL_CHARACTERS[0]!;
    const profileWithConflict: UserProfile = {
      ...createDefaultUserProfile('2026-12-05T00:00:00.000Z'),
      builtIds: [firstChar.id],
      overrides: {
        characters: {
          [firstChar.id]: {
            baseStrength: {
              value: firstChar.baseStrength + 0.5,
              baseAtEdit: firstChar.baseStrength - 0.5, // differs from current canonical base -> triggers conflict
              editedAt: '2026-12-01T00:00:00.000Z',
            },
          },
        },
      },
    };

    const html = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        enableFirebaseSync: false,
        initialProfile: profileWithConflict,
        children: createElement(OptimizerProvider, {
          forceInThread: true,
          children: createElement(ActionFeedbackProvider, {
            children: createElement(SettingsView),
          }),
        }),
      })
    );

    expect(html).toContain('settings-view');
    expect(html).toContain('Cloud Account &amp; Sync');
    expect(html).toContain('200,000 bytes');
    expect(html).toContain('Appearance &amp; App');
    expect(html).toContain('App Installation &amp; Offline Support');
    expect(html).toContain('Feedback &amp; Bug Reports');
    expect(html).toContain('https://forms.gle/4bczr7UB9v4QB7UN9');
    expect(html).toContain('feedback-form-link');
    expect(html).toContain('Theme preference');
    expect(html).toContain('Upstream Conflict Resolution Center');
    expect(html).toContain('conflict-diff-card');
    expect(html).toContain('Keep Mine');
    expect(html).toContain('Accept New Base');
    expect(html).toContain('Mark All Released Built');
    expect(html).toContain('Clear Built');
    expect(html).toContain('Reset Investments');
    expect(html).toContain('Reset All Customizations');
    expect(html).not.toContain('Confirm Reset All Customizations');
    expect(html).toContain('Export Profile JSON');
    expect(html).toContain('Import Profile JSON');
    expect(html).toContain('Open What&#x27;s New');
    expect(html).toContain(`v${LATEST_DATA_VERSION}`);

    // Viewport debug telemetry box & inline changelog dump & Maintainer tab removed from General
    expect(html).not.toContain('Form Factor');
    expect(html).not.toContain('Drawer Mode');
    expect(html).not.toContain('Touch Ergonomics');
    expect(html).not.toContain('Canonical Data Changelog');
    expect(html).not.toContain('maintainer-tools-panel');
    expect(html).not.toContain('lab-panel');
  });

  it('collapses upstream conflicts when 0 conflicts and supports General, Lab, and Maintainer sub-tabs', () => {
    const generalZeroConflictHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          forceInThread: true,
          children: createElement(ActionFeedbackProvider, {
            children: createElement(SettingsView, { initialSection: 'general' }),
          }),
        }),
      })
    );
    expect(generalZeroConflictHtml).toContain('All overrides up to date');
    expect(generalZeroConflictHtml).toContain('0 Conflicts');
    expect(generalZeroConflictHtml).not.toContain('Upstream Conflict Resolution Center');
    expect(generalZeroConflictHtml).toContain('>Lab<');

    const labHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          forceInThread: true,
          children: createElement(ActionFeedbackProvider, {
            children: createElement(SettingsView, { initialSection: 'lab' }),
          }),
        }),
      })
    );
    expect(labHtml).toContain('lab-panel');
    expect(labHtml).not.toContain('maintainer-tools-panel');

    const maintainerHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          forceInThread: true,
          children: createElement(ActionFeedbackProvider, {
            children: createElement(SettingsView, { initialSection: 'maintainer' }),
          }),
        }),
      })
    );
    expect(maintainerHtml).toContain('maintainer-tools-panel');
    expect(maintainerHtml).toContain('Export Overrides Patch JSON');
    expect(maintainerHtml).toContain('Export Merged Characters JSON');
    expect(maintainerHtml).toContain('Schema: 65/65 Valid');
    expect(maintainerHtml).not.toContain('`');
    expect(maintainerHtml).not.toContain('lab-panel');
  });

  it('restores exact previous builtIds, investments, overrides, and tierListParams atomically for Undo', () => {
    const original: UserProfile = {
      ...createDefaultUserProfile('2026-12-05T00:00:00.000Z'),
      theme: 'light',
      builtIds: ['miyabi', 'nicole'],
      investments: {
        miyabi: { mindscape: 2, hasSigWEngine: true },
      },
      overrides: {
        characters: {
          miyabi: {
            baseStrength: {
              value: 4.5,
              baseAtEdit: 4.0,
              editedAt: '2026-12-01T00:00:00.000Z',
            },
          },
        },
        tierListParams: {
          value: {
            ...DEFAULT_TIER_LIST_PARAMS,
            metaStrengthThreshold: 12.5,
          },
          baseAtEdit: DEFAULT_TIER_LIST_PARAMS,
          editedAt: '2026-12-02T00:00:00.000Z',
        },
      },
    };

    // Simulate destructive clears + theme change after the action
    const mutated: UserProfile = {
      ...original,
      theme: 'dark',
      builtIds: [],
      investments: undefined,
      overrides: { characters: {} },
      updatedAt: '2026-12-06T00:00:00.000Z',
    };
    delete mutated.investments;

    // Atomic restore of builtIds + investments preserves unrelated fields (theme)
    const restoredBuiltAndInv = applyProfileFieldsRestorePatch(
      mutated,
      {
        builtIds: ['miyabi', 'nicole', 'miyabi'],
        investments: original.investments,
      },
      '2026-12-06T01:00:00.000Z'
    );
    expect(restoredBuiltAndInv.builtIds).toEqual(['miyabi', 'nicole']);
    expect(restoredBuiltAndInv.investments).toEqual({
      miyabi: { mindscape: 2, hasSigWEngine: true },
    });
    expect(restoredBuiltAndInv.theme).toBe('dark');
    expect(restoredBuiltAndInv.updatedAt).toBe('2026-12-06T01:00:00.000Z');

    // Clearing investments back to undefined removes the optional property cleanly
    const restoredNoInv = applyProfileFieldsRestorePatch(
      restoredBuiltAndInv,
      { investments: undefined },
      '2026-12-06T01:01:00.000Z'
    );
    expect('investments' in restoredNoInv).toBe(false);

    // Atomic restore of overrides restores both character overrides and tierListParams metadata
    const restoredOverrides = applyProfileFieldsRestorePatch(
      mutated,
      { overrides: original.overrides },
      '2026-12-06T01:02:00.000Z'
    );
    expect(restoredOverrides.overrides).toEqual(original.overrides);

    // Restoring raw TierListParams or undefined updates overrides.tierListParams cleanly
    const clearedTierParams = applyProfileFieldsRestorePatch(
      restoredOverrides,
      { tierListParams: undefined },
      '2026-12-06T01:03:00.000Z'
    );
    expect(clearedTierParams.overrides.tierListParams).toBeUndefined();
    expect(clearedTierParams.overrides.characters).toEqual(original.overrides.characters);
  });

  it('renders MaintainerToolsPanel standalone cleanly without raw backticks', () => {
    const html = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        enableFirebaseSync: false,
        children: createElement(MaintainerToolsPanel),
      })
    );
    expect(html).toContain('Maintainer Tools');
    expect(html).toContain('Roster Schema Check');
    expect(html).toContain('Canonical Data Diff');
    expect(html).toContain('data-testid="maintainer-rotations-export"');
    expect(html).toContain('Changelog Entry Generator');
    expect(html).not.toContain('`');
  });

  it('tracks Endgame stage overrides, strips ephemeral pins/bans on export, and resets cleanly', () => {
    resetAllEndgameSessionModes();
    expect(
      diffCanonicalRotations(
        CANONICAL_ROTATIONS,
        getEndgameSessionState().presetsByMode
      ).hasChanges
    ).toBe(false);

    // Ephemeral pin alone should not mark canonical rotations dirty
    updateEndgameSessionPreset('deadly-assault', (prev) => ({
      ...prev,
      slots: prev.slots.map((s, idx) =>
        idx === 0
          ? {
              ...s,
              pinnedCharacterIds: ['miyabi'],
              bannedCharacterIds: ['nicole'],
            }
          : s
      ),
    }));
    expect(
      diffCanonicalRotations(
        CANONICAL_ROTATIONS,
        getEndgameSessionState().presetsByMode
      ).hasChanges
    ).toBe(false);

    // Real stage edit marks deadly-assault modified while stripping pins/bans on export
    updateEndgameSessionPreset('deadly-assault', (prev) => ({
      ...prev,
      slots: prev.slots.map((s, idx) =>
        idx === 0
          ? {
              ...s,
              dazeBarPct: 120,
              pinnedCharacterIds: ['miyabi'],
              bannedCharacterIds: ['nicole'],
            }
          : s
      ),
    }));
    const diff = diffCanonicalRotations(
      CANONICAL_ROTATIONS,
      getEndgameSessionState().presetsByMode
    );
    expect(diff.hasChanges).toBe(true);
    expect(diff.modifiedModes).toEqual(['deadly-assault']);

    const merged = JSON.parse(
      exportMergedRotationsJson(
        CANONICAL_ROTATIONS,
        getEndgameSessionState().presetsByMode,
        '2026-12-20'
      )
    ) as typeof CANONICAL_ROTATIONS;
    const exportedDa = merged.rotations.find(
      (r) => r.mode === 'deadly-assault' && r.subMode === 'trial'
    )!;
    const exportedDaAdv = merged.rotations.find(
      (r) => r.id === 'deadly-assault-adversity'
    )!;
    expect(exportedDa.slots[0]!.dazeBarPct).toBe(120);
    expect(exportedDa.slots[0]!.pinnedCharacterIds).toBeUndefined();
    expect(exportedDa.slots[0]!.bannedCharacterIds).toBeUndefined();
    expect(exportedDaAdv.teamCount).toBe(1);
    expect(exportedDaAdv.slots[0]!.name).toBe('Integrated: Stagnant Aberrant');
    expect(exportedDaAdv.slots[0]!.dazeBarPct).toBe(130);
    expect(merged.rotations.some((r) => r.id === 'ts-hard-node-3')).toBe(true);
    expect(merged.rotations.some((r) => r.id === 'as-extreme')).toBe(true);

    // Adversity edit exports cleanly without altering Trial
    const canonicalAdv = getDeadlyAssaultPreset('adversity', CANONICAL_ROTATIONS.rotations)!;
    updateEndgameSessionPresetById(canonicalAdv.id, canonicalAdv, (prev) => ({
      ...prev,
      slots: prev.slots.map((s) => ({ ...s, dazeBarPct: 145 })),
    }));
    const advDiff = diffCanonicalRotations(
      CANONICAL_ROTATIONS,
      getEndgameSessionState().presetsByMode,
      getEndgameSessionState().presetsById
    );
    expect(advDiff.modifiedPresetIds).toContain('deadly-assault-adversity');
    const mergedWithAdv = JSON.parse(
      exportMergedRotationsJson(
        CANONICAL_ROTATIONS,
        getEndgameSessionState().presetsByMode,
        '2027-01-02',
        getEndgameSessionState().presetsById
      )
    ) as typeof CANONICAL_ROTATIONS;
    expect(
      mergedWithAdv.rotations.find((r) => r.id === 'deadly-assault-adversity')?.slots[0]?.dazeBarPct
    ).toBe(145);
    expect(
      mergedWithAdv.rotations.find((r) => r.id === 'deadly-assault-current')?.slots[0]?.dazeBarPct
    ).toBe(120);

    resetAllEndgameSessionModes();
    expect(
      diffCanonicalRotations(
        CANONICAL_ROTATIONS,
        getEndgameSessionState().presetsByMode,
        getEndgameSessionState().presetsById
      ).hasChanges
    ).toBe(false);
  });

  it('renders the full wired App shell across all 6 navigation tabs without errors', () => {
    const tabs: AppNavTabId[] = [
      'roster',
      'teams',
      'endgame',
      'who-to-build',
      'tier-list',
      'settings',
    ];

    for (const tab of tabs) {
      const html = renderToStaticMarkup(
        createElement(UserProfileProvider, {
          enableFirebaseSync: false,
          children: createElement(OptimizerProvider, {
            forceInThread: true,
            initialTab: tab,
            children: createElement(App),
          }),
        })
      );
      expect(html).toContain('ZZZ Team Optimizer');
      expect(html).toContain('Sign In');
      expect(html).toContain(`v${LATEST_DATA_VERSION}`);
      expect(html).toContain(
        'Unofficial fan tool · Zenless Zone Zero icons &amp; trademarks © COGNOSPHERE PTE. LTD.'
      );
      expect(html).not.toContain('ZZZ Team Composition Optimizer');
      expect(html).not.toContain('Client-side Web Worker');
      expect(html).not.toContain('Zero eval');
    }
  });
});
