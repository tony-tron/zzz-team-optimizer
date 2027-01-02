import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CANONICAL_CHANGELOG } from '@/data';
import { ATTRIBUTES, SPECIALTIES, TIER_NAMES } from '@/types';
import {
  ANOMALY_SUBTYPE_ASSET_PATHS,
  ATTRIBUTE_ASSET_PATHS,
  ATTRIBUTE_ICON_DEFS,
  AnomalySubtypeIcon,
  AttributeIcon,
  BanIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CloseIcon,
  CloudCheckIcon,
  CloudOffIcon,
  CodeIcon,
  ConflictDiffIcon,
  EditIcon,
  EndgameIcon,
  FilterIcon,
  InfoIcon,
  MathFormulaIcon,
  MonitorIcon,
  MoonIcon,
  PinIcon,
  PlusIcon,
  ResetIcon,
  RosterIcon,
  SPECIALTY_ASSET_PATHS,
  SPECIALTY_ICON_DEFS,
  SearchIcon,
  SettingsIcon,
  SparklesIcon,
  SpecialtyIcon,
  SunIcon,
  SyncIcon,
  TeamsIcon,
  TierListIcon,
  TrashIcon,
  WarningIcon,
  WhoToBuildIcon,
} from '@/icons';
import {
  APP_NAV_TABS,
  AppShell,
  classifyFormFactor,
  getFormFactorInfo,
} from '@/components/layout';
import {
  ActionFeedbackProvider,
  ActionUndoToast,
} from '@/context';
import {
  AttributeBadge,
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
  ConfirmActionModal,
  FilterPillBar,
  MasterDetailLayout,
  Modal,
  SearchInput,
  SegmentedControl,
  SpecialtyBadge,
  TIER_STAMP_META,
  Tabs,
  ThemeToggle,
  TierStamp,
  TooltipChip,
  WhatsNewModal,
  compareVersionStrings,
  countUnreadChangelogEntries,
  getNextThemePreference,
  getTierStampMeta,
  isChangelogEntryNew,
  resolveThemePreference,
} from '@/components/ui';

const TOKENS_CSS = fs.readFileSync(
  path.resolve(process.cwd(), 'src/styles/tokens.css'),
  'utf8'
);
const RESPONSIVE_CSS = fs.readFileSync(
  path.resolve(process.cwd(), 'src/styles/responsive.css'),
  'utf8'
);

describe('Icons & Token Mapping', () => {
  it('maps all 7 Attributes to non-empty geometric SVG definitions and --attr-* tokens', () => {
    expect(Object.keys(ATTRIBUTE_ICON_DEFS)).toHaveLength(7);

    for (const attribute of ATTRIBUTES) {
      const def = ATTRIBUTE_ICON_DEFS[attribute];
      expect(def, `Missing ATTRIBUTE_ICON_DEFS for ${attribute}`).toBeDefined();
      expect(def.attribute).toBe(attribute);
      expect(def.viewBox).toBe('0 0 24 24');
      expect(def.primitives.length).toBeGreaterThan(0);

      for (const primitive of def.primitives) {
        expect(primitive.d.trim().length).toBeGreaterThan(5);
      }

      expect(TOKENS_CSS).toContain(`${def.colorToken}:`);
      expect(TOKENS_CSS).toContain(`${def.bgToken}:`);
      expect(TOKENS_CSS).toContain(`${def.borderToken}:`);

      const iconHtml = renderToStaticMarkup(
        createElement(AttributeIcon, { attribute, size: 20 })
      );
      expect(iconHtml).toContain('<img');
      expect(iconHtml).toContain(`data-attribute="${attribute}"`);

      const fallbackHtml = renderToStaticMarkup(
        createElement(AttributeIcon, { attribute, size: 20, forceFallback: true })
      );
      expect(fallbackHtml).toContain('<svg');
      expect(fallbackHtml).toContain('<path');
      expect(fallbackHtml).toContain(`var(${def.colorToken})`);

      const badgeHtml = renderToStaticMarkup(
        createElement(AttributeBadge, { attribute })
      );
      expect(badgeHtml).toContain(attribute);
      expect(badgeHtml).toContain(`var(${def.bgToken})`);
      expect(badgeHtml).toContain(`var(${def.borderToken})`);
    }
  });

  it('maps all 7 Specialties to non-empty geometric SVG definitions', () => {
    expect(Object.keys(SPECIALTY_ICON_DEFS)).toHaveLength(7);

    for (const specialty of SPECIALTIES) {
      const def = SPECIALTY_ICON_DEFS[specialty];
      expect(def, `Missing SPECIALTY_ICON_DEFS for ${specialty}`).toBeDefined();
      expect(def.specialty).toBe(specialty);
      expect(def.viewBox).toBe('0 0 24 24');
      expect(def.shortCode.length).toBe(3);
      expect(def.roleTag.length).toBeGreaterThan(0);
      expect(def.primitives.length).toBeGreaterThan(0);

      for (const primitive of def.primitives) {
        expect(primitive.d.trim().length).toBeGreaterThan(5);
      }

      const iconHtml = renderToStaticMarkup(
        createElement(SpecialtyIcon, { specialty, size: 20 })
      );
      expect(iconHtml).toContain('specialty-mask-icon');
      expect(iconHtml).toContain(`data-specialty="${specialty}"`);
      expect(iconHtml).toContain('mask-image');

      const fallbackHtml = renderToStaticMarkup(
        createElement(SpecialtyIcon, { specialty, size: 20, forceFallback: true })
      );
      expect(fallbackHtml).toContain('<svg');
      expect(fallbackHtml).toContain('<path');

      const badgeHtml = renderToStaticMarkup(
        createElement(SpecialtyBadge, { specialty })
      );
      expect(badgeHtml).toContain(specialty);
    }
  });

  it('renders all essential UI icons cleanly as inline SVGs', () => {
    const uiIcons = [
      SearchIcon,
      FilterIcon,
      PinIcon,
      BanIcon,
      CheckIcon,
      ResetIcon,
      WarningIcon,
      ConflictDiffIcon,
      SunIcon,
      MoonIcon,
      MonitorIcon,
      SyncIcon,
      CloudCheckIcon,
      CloudOffIcon,
      ChevronIcon,
      ChevronDownIcon,
      ChevronUpIcon,
      ChevronLeftIcon,
      ChevronRightIcon,
      CloseIcon,
      PlusIcon,
      TrashIcon,
      CodeIcon,
      MathFormulaIcon,
      RosterIcon,
      TeamsIcon,
      EndgameIcon,
      WhoToBuildIcon,
      TierListIcon,
      SettingsIcon,
      SparklesIcon,
      InfoIcon,
      EditIcon,
    ];

    for (const IconComponent of uiIcons) {
      const html = renderToStaticMarkup(createElement(IconComponent, { size: 18 }));
      expect(html).toContain('<svg');
      expect(html).toContain('viewBox="0 0 24 24"');
      expect(html).not.toContain('<img');
    }
  });
});

describe('TierStamp Mapping', () => {
  it('maps Tier 0 through Tier 4 to exact chamfered codes and tokens', () => {
    const expectedCodes: Record<string, string> = {
      'Tier 0': 'T0',
      'Tier 0.5': 'T0.5',
      'Tier 1': 'T1',
      'Tier 1.5': 'T1.5',
      'Tier 2': 'T2',
      'Tier 3': 'T3',
      'Tier 4': 'T4',
    };

    expect(Object.keys(TIER_STAMP_META)).toHaveLength(TIER_NAMES.length);

    for (const tier of TIER_NAMES) {
      const meta = getTierStampMeta(tier);
      expect(meta.code).toBe(expectedCodes[tier]);
      expect(TOKENS_CSS).toContain(`${meta.bgToken}:`);
      expect(TOKENS_CSS).toContain(`${meta.fgToken}:`);

      // Also verify shorthand resolution ('T0' -> 'Tier 0')
      expect(getTierStampMeta(meta.code).tier).toBe(tier);

      const html = renderToStaticMarkup(createElement(TierStamp, { tier }));
      expect(html).toContain(meta.code);
      expect(html).toContain('chamfer-sm');
      expect(html).toContain(`var(${meta.bgToken})`);
      expect(html).toContain(`var(${meta.fgToken})`);
    }
  });
});

describe('Form-Factor Breakpoint Classification & Responsive CSS', () => {
  it('classifies Phone, Foldable, Tablet, Laptop, and Desktop widths accurately', () => {
    expect(classifyFormFactor(360)).toBe('phone');
    expect(classifyFormFactor(375)).toBe('phone');
    expect(classifyFormFactor(599)).toBe('phone');

    expect(classifyFormFactor(600)).toBe('foldable');
    expect(classifyFormFactor(717)).toBe('foldable');
    expect(classifyFormFactor(839)).toBe('foldable');

    expect(classifyFormFactor(840)).toBe('tablet');
    expect(classifyFormFactor(1024)).toBe('tablet');
    expect(classifyFormFactor(1199)).toBe('tablet');

    expect(classifyFormFactor(1200)).toBe('laptop');
    expect(classifyFormFactor(1280)).toBe('laptop');
    expect(classifyFormFactor(1439)).toBe('laptop');

    expect(classifyFormFactor(1440)).toBe('desktop');
    expect(classifyFormFactor(1920)).toBe('desktop');
  });

  it('derives form-factor navigation, drawer, and grid metadata cleanly', () => {
    const phone = getFormFactorInfo(375);
    expect(phone.navMode).toBe('bottom-bar');
    expect(phone.drawerMode).toBe('bottom-sheet');
    expect(phone.recommendedGridColumns).toBe(1);
    expect(phone.isPhone).toBe(true);

    const foldable = getFormFactorInfo(720);
    expect(foldable.navMode).toBe('rail');
    expect(foldable.drawerMode).toBe('split-sheet');
    expect(foldable.recommendedGridColumns).toBe(2);
    expect(foldable.isRailLayout).toBe(true);

    const tablet = getFormFactorInfo(1024);
    expect(tablet.navMode).toBe('rail');
    expect(tablet.drawerMode).toBe('side-sheet');
    expect(tablet.recommendedGridColumns).toBe(3);

    const laptop = getFormFactorInfo(1280);
    expect(laptop.navMode).toBe('top-bar');
    expect(laptop.drawerMode).toBe('persistent-split');
    expect(laptop.recommendedGridColumns).toBe(3);
    expect(laptop.isTopNavLayout).toBe(true);

    const desktop = getFormFactorInfo(1600);
    expect(desktop.navMode).toBe('top-bar');
    expect(desktop.drawerMode).toBe('persistent-split');
    expect(desktop.recommendedGridColumns).toBe(4);
  });

  it('contains responsive breakpoints, focus rings, scrollbars, and >=12px rules in responsive.css', () => {
    expect(RESPONSIVE_CSS).toContain('600px');
    expect(RESPONSIVE_CSS).toContain('840px');
    expect(RESPONSIVE_CSS).toContain('1200px');
    expect(RESPONSIVE_CSS).toContain('1440px');
    expect(RESPONSIVE_CSS).toContain('focus-visible');
    expect(RESPONSIVE_CSS).toContain('var(--border-active)');
    expect(RESPONSIVE_CSS).toContain('scrollbar-width: thin');
    expect(RESPONSIVE_CSS).toContain('--st-touch-min: 44px');
    expect(RESPONSIVE_CSS).toContain('env(safe-area-inset-bottom');
    expect(RESPONSIVE_CSS).toContain('12px');
  });
});

describe('Theme Toggle, Changelog & Street-Tech UI Components', () => {
  it('resolves dark, light, and system theme preferences', () => {
    expect(resolveThemePreference('dark', true)).toBe('dark');
    expect(resolveThemePreference('light', false)).toBe('light');
    expect(resolveThemePreference('system', true)).toBe('light');
    expect(resolveThemePreference('system', false)).toBe('dark');

    expect(getNextThemePreference('dark')).toBe('light');
    expect(getNextThemePreference('light')).toBe('system');
    expect(getNextThemePreference('system')).toBe('dark');
  });

  it('compares changelog versions and computes unread entries accurately', () => {
    expect(compareVersionStrings('3.2.11', '3.2.10')).toBe(1);
    expect(compareVersionStrings('3.2.10', '3.2.10')).toBe(0);
    expect(compareVersionStrings('2.0', '3.0.0')).toBe(-1);

    expect(isChangelogEntryNew('3.2.11', '3.2.10')).toBe(true);
    expect(isChangelogEntryNew('3.2.10', '3.2.10')).toBe(false);
    expect(isChangelogEntryNew('3.2.11', undefined)).toBe(true);

    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.4.3')).toBe(0);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.4.2')).toBe(1);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.4.1')).toBe(2);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.4.0')).toBe(3);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.3.7')).toBe(4);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.3.6')).toBe(5);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.3.5')).toBe(6);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.3.4')).toBe(7);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.3.3')).toBe(8);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.3.2')).toBe(9);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.3.1')).toBe(10);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.3')).toBe(11);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.2.9')).toBe(12);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.2.8')).toBe(13);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.2.7')).toBe(14);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.2.6')).toBe(15);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.2.5')).toBe(16);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.2.4')).toBe(17);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.2.3')).toBe(18);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.2.2')).toBe(19);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.2.1')).toBe(20);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.2')).toBe(21);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.1')).toBe(22);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '4.0')).toBe(23);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '3.2.11')).toBe(24);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, '3.2.9')).toBe(26);
    expect(countUnreadChangelogEntries(CANONICAL_CHANGELOG, undefined)).toBe(
      CANONICAL_CHANGELOG.entries.length
    );
  });

  it('renders AppShell and UI kit primitives cleanly without errors', () => {
    const shellHtml = renderToStaticMarkup(
      createElement(AppShell, {
        activeTab: 'teams',
        onTabChange: () => {},
        dataVersion: CANONICAL_CHANGELOG.latestVersion,
        theme: 'dark',
        onThemeChange: () => {},
        syncState: 'synced',
        whatsNewCount: 2,
        onOpenWhatsNew: () => {},
        children: createElement(MasterDetailLayout, {
          master: createElement(
            Card,
            { hazardAccent: true },
            createElement(
              CardHeader,
              { actions: createElement(TierStamp, { tier: 'Tier 0' }) },
              createElement(CardTitle, null, 'Miyabi / Yanagi / Astra')
            ),
            createElement(
              CardContent,
              null,
              createElement(Badge, { variant: 'accent', mono: true }, '14.50'),
              createElement(Button, { variant: 'primary', size: 'sm' }, 'Inspect')
            ),
            createElement(CardFooter, null, 'Ready')
          ),
          detail: createElement('div', null, 'Score Breakdown Panel'),
          detailTitle: 'Score Breakdown',
        }),
      })
    );

    expect(shellHtml).toContain('hazard-bar');
    expect(shellHtml).toContain(`v${CANONICAL_CHANGELOG.latestVersion}`);
    expect(shellHtml).toContain('Score Breakdown Panel');
    expect(shellHtml).toContain('T0');
    for (const tab of APP_NAV_TABS) {
      expect(shellHtml).toContain(tab.label);
    }

    const controlsHtml = renderToStaticMarkup(
      createElement(
        'div',
        null,
        createElement(Tabs, {
          items: [
            { id: 'all', label: 'All Teams', badge: 42 },
            { id: 'built', label: 'Built Only' },
          ],
          value: 'all',
          onChange: () => {},
        }),
        createElement(SegmentedControl, {
          ariaLabel: 'Mode',
          options: [
            { value: 'a', label: 'Mode A' },
            { value: 'b', label: 'Mode B' },
          ],
          value: 'a',
          onChange: () => {},
        }),
        createElement(SearchInput, {
          value: 'Miyabi',
          onChange: () => {},
          placeholder: 'Search agents',
        }),
        createElement(FilterPillBar, {
          options: [
            { value: 'Ice', label: 'Ice', count: 8 },
            { value: 'Fire', label: 'Fire', count: 9 },
          ],
          selectedValues: ['Ice'],
          onToggle: () => {},
          onReset: () => {},
        }),
        createElement(ThemeToggle, {
          value: 'system',
          onChange: () => {},
        }),
        createElement(Modal, {
          isOpen: true,
          onClose: () => {},
          title: 'Test Modal',
          children: 'Modal body',
        }),
        createElement(WhatsNewModal, {
          isOpen: true,
          onClose: () => {},
          catalog: CANONICAL_CHANGELOG,
          lastSeenVersion: '3.2.10',
        })
      )
    );

    expect(controlsHtml).toContain('All Teams');
    expect(controlsHtml).toContain('Mode A');
    expect(controlsHtml).toContain('value="Miyabi"');
    expect(controlsHtml).toContain('Theme preference');
    expect(controlsHtml).toContain('Test Modal');
    expect(controlsHtml).toContain('v4.1');
  });

  it('ships self-hosted icon assets and renders AnomalySubtypeIcon cleanly with fallback', () => {
    const publicDir = path.resolve(process.cwd(), 'public');
    for (const rel of [
      'favicon.svg',
      'apple-touch-icon.png',
      'pwa-192x192.png',
      'pwa-512x512.png',
      'pwa-maskable-512x512.png',
      ...Object.values(ATTRIBUTE_ASSET_PATHS).map((p) => p.replace(/^\//, '')),
      ...Object.values(SPECIALTY_ASSET_PATHS).map((p) => p.replace(/^\//, '')),
      ...Object.values(ANOMALY_SUBTYPE_ASSET_PATHS).map((p) => p.replace(/^\//, '')),
    ]) {
      expect(fs.existsSync(path.join(publicDir, rel)), `Missing public asset: ${rel}`).toBe(true);
    }

    const imgHtml = renderToStaticMarkup(
      createElement(AnomalySubtypeIcon, { subtype: 'frost', size: 16 })
    );
    expect(imgHtml).toContain('<img');
    expect(imgHtml).toContain('/icons/subtypes/frost.png');

    const fallbackHtml = renderToStaticMarkup(
      createElement(AnomalySubtypeIcon, { subtype: 'frost', size: 16, forceFallback: true })
    );
    expect(fallbackHtml).toContain('<svg');
  });

  it('renders ConfirmActionModal and ActionUndoToast with accessible markup, details, tones, and CSS tokens only', () => {
    const closedHtml = renderToStaticMarkup(
      createElement(ConfirmActionModal, {
        isOpen: false,
        title: 'Hidden Dialog',
        description: 'Should not render when closed.',
        onConfirm: () => {},
        onCancel: () => {},
      })
    );
    expect(closedHtml).toBe('');

    const primaryHtml = renderToStaticMarkup(
      createElement(ConfirmActionModal, {
        isOpen: true,
        title: 'Mark All Released Agents Built?',
        description: 'This will set all 63 released agents as Built in your roster profile.',
        details: [
          'Built roster count will change from 4 to 63 released agents.',
          'Built-filtered Teams and Endgame rankings will recalculate immediately.',
        ],
        confirmLabel: 'Mark 63 Built',
        tone: 'primary',
        onConfirm: () => {},
        onCancel: () => {},
      })
    );
    expect(primaryHtml).toContain('role="dialog"');
    expect(primaryHtml).toContain('aria-modal="true"');
    expect(primaryHtml).toContain('data-tone="primary"');
    expect(primaryHtml).toContain('hazard-bar');
    expect(primaryHtml).toContain('Mark All Released Agents Built?');
    expect(primaryHtml).toContain(
      'This will set all 63 released agents as Built in your roster profile.'
    );
    expect(primaryHtml).toContain('confirm-action-details');
    expect(primaryHtml).toContain('Built roster count will change from 4 to 63 released agents.');
    expect(primaryHtml).toContain('Cancel');
    expect(primaryHtml).toContain('Mark 63 Built');

    const dangerHtml = renderToStaticMarkup(
      createElement(ConfirmActionModal, {
        isOpen: true,
        title: 'Clear All Built Flags?',
        description: 'This will remove all 12 Built flags.',
        confirmLabel: 'Clear All Built',
        cancelLabel: 'Keep Built',
        tone: 'danger',
        onConfirm: () => {},
        onCancel: () => {},
      })
    );
    expect(dangerHtml).toContain('role="dialog"');
    expect(dangerHtml).toContain('data-tone="danger"');
    expect(dangerHtml).toContain('var(--status-danger)');
    expect(dangerHtml).toContain('Clear All Built Flags?');
    expect(dangerHtml).toContain('Keep Built');
    expect(dangerHtml).toContain('Clear All Built');
    expect(dangerHtml).not.toContain('confirm-action-details');

    const toastHtml = renderToStaticMarkup(
      createElement(ActionUndoToast, {
        message: 'Updated Trigger to M0W1 (Spectral Gaze)',
        status: 'active',
        onUndo: () => {},
        onDismiss: () => {},
      })
    );
    expect(toastHtml).toContain('role="status"');
    expect(toastHtml).toContain('bottom-20');
    expect(toastHtml).toContain('md:bottom-5');
    expect(toastHtml).toContain('right-4');
    expect(toastHtml).toContain('z-50');
    expect(toastHtml).toContain('Updated Trigger to M0W1 (Spectral Gaze)');
    expect(toastHtml).toContain('Undo');
    expect(toastHtml).toContain('Dismiss');

    const undoneToastHtml = renderToStaticMarkup(
      createElement(ActionUndoToast, {
        message: 'Undone',
        status: 'undone',
        onDismiss: () => {},
      })
    );
    expect(undoneToastHtml).toContain('data-toast-status="undone"');
    expect(undoneToastHtml).toContain('Undone');
    expect(undoneToastHtml).not.toContain('action-undo-toast-undo');

    const providerHtml = renderToStaticMarkup(
      createElement(
        ActionFeedbackProvider,
        null,
        createElement('div', null, 'Action Guard Child')
      )
    );
    expect(providerHtml).toContain('Action Guard Child');
    expect(providerHtml).not.toContain('confirm-action-modal');
    expect(providerHtml).not.toContain('action-undo-toast');

    // Enforce CSS-token-only styling (zero hardcoded hex colors) and zero eval
    const modalSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ui/ActionConfirmModal.tsx'),
      'utf8'
    );
    const contextSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/context/ActionFeedbackContext.tsx'),
      'utf8'
    );
    for (const src of [modalSource, contextSource]) {
      expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(src).not.toMatch(/\beval\s*\(/);
    }
  });

  it('prevents illegible --accent-primary text and undefined --accent-primary-rgb across src/', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === '__tests__') continue;
          walk(full);
        } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
          const content = fs.readFileSync(full, 'utf8');
          if (content.includes('text-[var(--accent-primary)]')) {
            offenders.push(`${path.relative(process.cwd(), full)}: text-[var(--accent-primary)]`);
          }
          if (content.includes('--accent-primary-rgb')) {
            offenders.push(`${path.relative(process.cwd(), full)}: --accent-primary-rgb`);
          }
        }
      }
    };
    walk(srcRoot);
    expect(offenders).toEqual([]);
  });

  it('renders tooltipped Badges and TooltipChip as tappable buttons with InfoIcon while keeping passive Badges as spans', () => {
    const plainHtml = renderToStaticMarkup(
      createElement(Badge, { variant: 'default' }, 'Plain')
    );
    expect(plainHtml).toMatch(/^<span\b/);
    expect(plainHtml).not.toContain('data-tooltip-trigger="true"');
    expect(plainHtml).not.toContain('<svg');

    const tappableHtml = renderToStaticMarkup(
      createElement(
        Badge,
        { variant: 'success', title: 'Solves 100% CR cap' },
        'High Build Ease'
      )
    );
    expect(tappableHtml).toMatch(/^<button\b/);
    expect(tappableHtml).toContain('type="button"');
    expect(tappableHtml).toContain('data-tooltip-trigger="true"');
    expect(tappableHtml).toContain('aria-expanded="false"');
    expect(tappableHtml).toContain('title="Solves 100% CR cap"');
    expect(tappableHtml).toContain('High Build Ease');
    expect(tappableHtml).toContain('<svg');

    const passiveHtml = renderToStaticMarkup(
      createElement(
        Badge,
        {
          variant: 'warning',
          dot: true,
          interactiveTooltip: false,
          title: 'Currently rate-up',
        },
        'UP'
      )
    );
    expect(passiveHtml).toMatch(/^<span\b/);
    expect(passiveHtml).not.toContain('data-tooltip-trigger="true"');
    expect(passiveHtml).toContain('>UP<');

    const chipHtml = renderToStaticMarkup(
      createElement(
        TooltipChip,
        { tooltip: 'Detailed score breakdown' },
        '+12.4% Score'
      )
    );
    expect(chipHtml).toMatch(/^<button\b/);
    expect(chipHtml).toContain('data-tooltip-trigger="true"');
    expect(chipHtml).toContain('title="Detailed score breakdown"');
    expect(chipHtml).toContain('+12.4% Score');
    expect(chipHtml).toContain('<svg');

    const tooltipSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ui/TooltipPopover.tsx'),
      'utf8'
    );
    expect(tooltipSource).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(tooltipSource).not.toMatch(/\beval\s*\(/);
  });
});
