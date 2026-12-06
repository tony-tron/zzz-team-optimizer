import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import type { AppNavTabId } from '@/components/layout';
import { OptimizerProvider } from '@/context';
import { CANONICAL_CHARACTERS, LATEST_DATA_VERSION } from '@/data';
import { createDefaultUserProfile, diffCanonicalCharacters, formatChangelogSnippet } from '@/schema';
import { UserProfileProvider } from '@/state';
import type { UserProfile } from '@/types';
import {
  AuthModal,
  MaintainerToolsPanel,
  SettingsView,
  buildMaintainerSchemaReport,
  suggestNextPatchVersion,
} from '../index';

describe('MaintainerToolsPanel helpers & schema validation', () => {
  it('validates all 64 canonical characters with zero errors and flags schema violations', () => {
    const cleanReport = buildMaintainerSchemaReport(CANONICAL_CHARACTERS);
    expect(cleanReport.totalCount).toBe(64);
    expect(cleanReport.validCount).toBe(64);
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
    expect(brokenReport.validCount).toBe(63);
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

  it('renders SettingsView with Cloud Sync, ThemeToggle, Form-Factor badge, Backup, Maintainer Tools, and Conflicts', () => {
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
          children: createElement(SettingsView),
        }),
      })
    );

    expect(html).toContain('settings-view');
    expect(html).toContain('Cloud Account &amp; Sync');
    expect(html).toContain('200,000 bytes');
    expect(html).toContain('Appearance &amp; Form-Factor');
    expect(html).toContain('Theme preference');
    expect(html).toContain('Upstream Conflict Resolution Center');
    expect(html).toContain('conflict-diff-card');
    expect(html).toContain('Keep Mine');
    expect(html).toContain('Accept New Base');
    expect(html).toContain('Mark All Released Built');
    expect(html).toContain('Export Profile JSON');
    expect(html).toContain('Import Profile JSON');
    expect(html).toContain('maintainer-tools-panel');
    expect(html).toContain('Export Overrides Patch JSON');
    expect(html).toContain('Export Merged characters.json');
    expect(html).toContain('Schema: 64/64 Valid');
    expect(html).toContain(`v${LATEST_DATA_VERSION}`);
  });

  it('renders MaintainerToolsPanel standalone cleanly', () => {
    const html = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        enableFirebaseSync: false,
        children: createElement(MaintainerToolsPanel),
      })
    );
    expect(html).toContain('Maintainer Tools');
    expect(html).toContain('Auto-Generated `data/changelog.json` Entry');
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
    }
  });
});
