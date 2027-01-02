import type {
  EndgamePreset,
  LimitedEventDefinition,
  LimitedEventsCatalog,
  RotationsCatalog,
} from '../types';

export const SITE_ORIGIN = 'https://zzz-team-optimizer.web.app';

export type EndgameNavTab =
  | 'shiyu-defense'
  | 'deadly-assault'
  | 'threshold-simulation'
  | 'annihilation-simulacrum'
  | 'event'
  | 'custom';

export interface RouteSeoState {
  tab: 'roster' | 'teams' | 'endgame' | 'who-to-build' | 'tier-list' | 'settings';
  endgameTab?: EndgameNavTab;
  eventSlug?: string | null;
}

export interface RouteSeoMeta {
  path: string;
  canonicalUrl: string;
  title: string;
  description: string;
  heading: string;
  bodyHtml: string;
  jsonLd: Record<string, unknown>;
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getActiveEventsForDate(
  events: readonly LimitedEventDefinition[],
  referenceDateIso?: string
): LimitedEventDefinition[] {
  const today =
    referenceDateIso && /^\d{4}-\d{2}-\d{2}$/.test(referenceDateIso)
      ? referenceDateIso
      : new Date().toISOString().slice(0, 10);
  return events.filter((ev) => ev.startDate <= today && today <= ev.endDate);
}

export function getCanonicalPathForState(state: RouteSeoState): string {
  switch (state.tab) {
    case 'roster':
      return '/';
    case 'teams':
      return '/teams';
    case 'who-to-build':
      return '/who-to-build';
    case 'tier-list':
      return '/tier-list';
    case 'settings':
      return '/settings';
    case 'endgame': {
      const sub = state.endgameTab ?? 'shiyu-defense';
      if (sub === 'event' && state.eventSlug) {
        return `/stages/event/${state.eventSlug}`;
      }
      if (sub === 'event') return '/stages/event';
      return `/stages/${sub}`;
    }
  }
}

export function parseRouteFromPathname(pathname: string): {
  tab?: RouteSeoState['tab'];
  endgameTab?: EndgameNavTab;
  eventSlug?: string | null;
} {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const segments = clean.split('/').filter(Boolean).map((s) => s.toLowerCase());
  if (segments.length === 0) return { tab: 'roster' };
  const first = segments[0]!;
  if (first === 'roster') return { tab: 'roster' };
  if (first === 'teams') return { tab: 'teams' };
  if (first === 'who-to-build') return { tab: 'who-to-build' };
  if (first === 'tier-list') return { tab: 'tier-list' };
  if (first === 'settings') return { tab: 'settings' };
  if (first === 'stages' || first === 'endgame') {
    const second = segments[1];
    if (!second || second === 'shiyu-defense' || second === 'shiyu') {
      return { tab: 'endgame', endgameTab: 'shiyu-defense', eventSlug: null };
    }
    if (second === 'deadly-assault' || second === 'deadly') {
      return { tab: 'endgame', endgameTab: 'deadly-assault', eventSlug: null };
    }
    if (second === 'threshold-simulation' || second === 'threshold') {
      return { tab: 'endgame', endgameTab: 'threshold-simulation', eventSlug: null };
    }
    if (second === 'annihilation-simulacrum' || second === 'simulacrum') {
      return {
        tab: 'endgame',
        endgameTab: 'annihilation-simulacrum',
        eventSlug: null,
      };
    }
    if (second === 'event' || second === 'events') {
      const slug = segments[2] ? decodeURIComponent(segments[2]!) : null;
      return { tab: 'endgame', endgameTab: 'event', eventSlug: slug };
    }
    if (second === 'custom') {
      return { tab: 'endgame', endgameTab: 'custom', eventSlug: null };
    }
    return { tab: 'endgame', endgameTab: 'shiyu-defense', eventSlug: null };
  }
  return {};
}

function summarizePresetSlotsHtml(preset: EndgamePreset): string {
  const items = preset.slots.map((slot) => {
    const weakText = slot.weak.length > 0 ? `Weak: ${slot.weak.join(', ')}` : 'Neutral';
    const resText =
      slot.resistant.length > 0 ? ` · Resistant: ${slot.resistant.join(', ')}` : '';
    return `<li><strong>${escapeHtml(slot.bossName || slot.name)}</strong> — ${escapeHtml(weakText + resText)}</li>`;
  });
  return `<ul>${items.join('')}</ul>`;
}

function buildNavLinksHtml(activeEvents: readonly LimitedEventDefinition[]): string {
  const links: Array<{ href: string; label: string }> = [
    { href: '/', label: 'Roster' },
    { href: '/teams', label: 'Teams Explorer' },
    { href: '/stages/shiyu-defense', label: 'Shiyu Defense' },
    { href: '/stages/deadly-assault', label: 'Deadly Assault' },
    { href: '/stages/threshold-simulation', label: 'Threshold Simulation' },
    { href: '/stages/annihilation-simulacrum', label: 'Annihilation Simulacrum' },
    ...activeEvents.map((ev) => ({
      href: `/stages/event/${ev.slug}`,
      label: ev.name,
    })),
    { href: '/stages/custom', label: 'Custom Stages' },
    { href: '/who-to-build', label: 'Who To Build' },
    { href: '/tier-list', label: 'Dynamic Tier List' },
  ];
  return `<nav aria-label="ZZZ Team Optimizer Sections"><ul>${links
    .map((l) => `<li><a href="${escapeHtml(l.href)}">${escapeHtml(l.label)}</a></li>`)
    .join('')}</ul></nav>`;
}

function buildBreadcrumbJsonLd(
  canonicalUrl: string,
  items: ReadonlyArray<{ name: string; url: string }>
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        name: items[items.length - 1]?.name ?? 'ZZZ Team Optimizer',
        url: canonicalUrl,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: items.map((item, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          name: item.name,
          item: item.url,
        })),
      },
    ],
  };
}

export function resolveRouteSeoMeta(
  state: RouteSeoState,
  rotationsCatalog: RotationsCatalog,
  eventsCatalog?: LimitedEventsCatalog,
  referenceDateIso?: string
): RouteSeoMeta {
  const activeEvents = eventsCatalog
    ? getActiveEventsForDate(eventsCatalog.events, referenceDateIso)
    : [];
  const rotations = rotationsCatalog.rotations;
  const navHtml = buildNavLinksHtml(activeEvents);
  const path = getCanonicalPathForState(state);
  const canonicalUrl = `${SITE_ORIGIN}${path}`;

  if (state.tab === 'endgame') {
    const sub = state.endgameTab ?? 'shiyu-defense';
    if (sub === 'shiyu-defense') {
      const f5 = rotations.find((r) => r.mode === 'shiyu-frontier-5' && r.active);
      const f4 = rotations.find((r) => r.mode === 'shiyu-frontier-4' && r.active);
      const bosses = f5?.slots.map((s) => s.bossName || s.name).join(', ') ?? '';
      const heading = 'Shiyu Defense Team Optimizer — Frontier 5 & Frontier 4';
      const title = `${heading} | ZZZ Team Optimizer`;
      const description = `Optimize non-overlapping Zenless Zone Zero teams for Shiyu Defense Frontier 5 (${bosses || '3 teams'}) and Frontier 4 based on your roster, elemental weaknesses, and boss mechanics.`;
      const bodyHtml = `<main><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(description)}</p>${f5 ? `<h2>Frontier 5 (3 Teams)</h2>${summarizePresetSlotsHtml(f5)}` : ''}${f4 ? `<h2>Frontier 4 (2 Teams)</h2>${summarizePresetSlotsHtml(f4)}` : ''}${navHtml}</main>`;
      return {
        path,
        canonicalUrl,
        title,
        description,
        heading,
        bodyHtml,
        jsonLd: buildBreadcrumbJsonLd(canonicalUrl, [
          { name: 'ZZZ Team Optimizer', url: `${SITE_ORIGIN}/` },
          { name: 'Shiyu Defense', url: canonicalUrl },
        ]),
      };
    }
    if (sub === 'deadly-assault') {
      const daTrial = rotations.find(
        (r) =>
          r.mode === 'deadly-assault' && r.active && r.subMode !== 'adversity'
      );
      const daAdversity = rotations.find(
        (r) =>
          r.mode === 'deadly-assault' && r.active && r.subMode === 'adversity'
      );
      const trialBosses =
        daTrial?.slots.map((s) => s.bossName || s.name).join(', ') ?? '';
      const advBosses =
        daAdversity?.slots.map((s) => s.bossName || s.name).join(', ') ?? '';
      const buffs =
        (daTrial?.buffOptions ?? daAdversity?.buffOptions)
          ?.map((b) => b.name)
          .join(', ') ?? '';
      const heading = 'Deadly Assault Team Optimizer — Trial & Adversity';
      const title = `${heading} | ZZZ Team Optimizer`;
      const description = `Find the strongest teams and selectable buff pairings for Zenless Zone Zero Deadly Assault Trial (${trialBosses || '3 bosses'})${advBosses ? ` and Adversity (${advBosses})` : ''}${buffs ? ` — Buffs: ${buffs}` : ''}.`;
      const bodyHtml = `<main><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(description)}</p>${daTrial ? `<h2>Trial Mode (3 Bosses)</h2>${summarizePresetSlotsHtml(daTrial)}` : ''}${daAdversity ? `<h2>Adversity Mode (1 High-Risk Boss)</h2>${summarizePresetSlotsHtml(daAdversity)}` : ''}${buffs ? `<p><strong>Selectable Buffs:</strong> ${escapeHtml(buffs)}</p>` : ''}${navHtml}</main>`;
      return {
        path,
        canonicalUrl,
        title,
        description,
        heading,
        bodyHtml,
        jsonLd: buildBreadcrumbJsonLd(canonicalUrl, [
          { name: 'ZZZ Team Optimizer', url: `${SITE_ORIGIN}/` },
          { name: 'Deadly Assault', url: canonicalUrl },
        ]),
      };
    }
    if (sub === 'threshold-simulation') {
      const easy = rotations
        .filter((r) => r.mode === 'threshold-simulation' && r.subMode === 'easy')
        .sort((a, b) => (a.nodeIndex ?? 0) - (b.nodeIndex ?? 0));
      const hard = rotations
        .filter((r) => r.mode === 'threshold-simulation' && r.subMode === 'hard')
        .sort((a, b) => (a.nodeIndex ?? 0) - (b.nodeIndex ?? 0));
      const hardTitle = hard[0]?.subtitle || 'Myriad Endgame';
      const heading = `Threshold Simulation Team Optimizer — Easy & ${hardTitle}`;
      const title = `${heading} | ZZZ Team Optimizer`;
      const description = `Solve 2-to-5 team non-overlapping Threshold Simulation lineups for Zenless Zone Zero Easy Mode and Hard Mode (${hardTitle}), including node bosses, weaknesses, and selectable buffs.`;
      const bodyHtml = `<main><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(description)}</p>${easy.length > 0 ? `<h2>Easy Mode</h2>${easy.map((n) => `<h3>${escapeHtml(n.nodeLabel || n.name)}</h3>${summarizePresetSlotsHtml(n)}`).join('')}` : ''}${hard.length > 0 ? `<h2>Hard Mode · ${escapeHtml(hardTitle)}</h2>${hard.map((n) => `<h3>${escapeHtml(n.nodeLabel || n.name)}</h3>${summarizePresetSlotsHtml(n)}`).join('')}` : ''}${navHtml}</main>`;
      return {
        path,
        canonicalUrl,
        title,
        description,
        heading,
        bodyHtml,
        jsonLd: buildBreadcrumbJsonLd(canonicalUrl, [
          { name: 'ZZZ Team Optimizer', url: `${SITE_ORIGIN}/` },
          { name: 'Threshold Simulation', url: canonicalUrl },
        ]),
      };
    }
    if (sub === 'annihilation-simulacrum') {
      const asStd = rotations.find(
        (r) => r.mode === 'annihilation-simulacrum' && r.subMode === 'standard'
      );
      const asExt = rotations.find(
        (r) => r.mode === 'annihilation-simulacrum' && r.subMode === 'extreme'
      );
      const bosses = asStd?.slots.map((s) => s.bossName || s.name).join(', ') ?? '';
      const pool = asExt?.allowedCharacterIds?.join(', ') ?? '';
      const heading = 'Annihilation Simulacrum Team Optimizer — Standard & Extreme';
      const title = `${heading} | ZZZ Team Optimizer`;
      const description = `Best Lv.60 M0W1 trial teams per boss for Zenless Zone Zero Annihilation Simulacrum (${bosses || '3 bosses'}), supporting Standard Mode, Extreme Mode's 12-agent trial pool, trial buffs, and agent reuse across bosses.`;
      const bodyHtml = `<main><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(description)}</p>${asStd ? `<h2>Current Bosses</h2>${summarizePresetSlotsHtml(asStd)}` : ''}${pool ? `<p><strong>Extreme Mode Trial Pool (12):</strong> ${escapeHtml(pool)}</p>` : ''}${asExt?.trialAgentBuffs?.length ? `<h2>Extreme Mode Trial Buffs</h2><ul>${asExt.trialAgentBuffs.map((tb) => `<li><strong>${escapeHtml(tb.characterName)}:</strong> ${escapeHtml(tb.description)}</li>`).join('')}</ul>` : ''}${navHtml}</main>`;
      return {
        path,
        canonicalUrl,
        title,
        description,
        heading,
        bodyHtml,
        jsonLd: buildBreadcrumbJsonLd(canonicalUrl, [
          { name: 'ZZZ Team Optimizer', url: `${SITE_ORIGIN}/` },
          { name: 'Annihilation Simulacrum', url: canonicalUrl },
        ]),
      };
    }
    if (sub === 'event') {
      const ev =
        activeEvents.find((e) => e.slug === state.eventSlug) ??
        eventsCatalog?.events.find((e) => e.slug === state.eventSlug) ??
        activeEvents[0];
      if (ev) {
        const acts = Array.from(new Set(ev.stages.map((s) => `Act ${s.actIndex}: ${s.actName}`)));
        const heading = `${ev.name} — Event Team Planner`;
        const title = `${heading} | ZZZ Team Optimizer`;
        const description = `${ev.description} Plan 2-squad commissions across ${acts.join(', ')} (${ev.startDate} to ${ev.endDate}).`;
        const bodyHtml = `<main><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(description)}</p><p><strong>Note:</strong> ${escapeHtml(ev.caveat)}</p><h2>Commissions</h2><ul>${ev.stages.map((s) => `<li><strong>Act ${s.actIndex} (${escapeHtml(s.actName)}):</strong> ${escapeHtml(s.name)}</li>`).join('')}</ul>${navHtml}</main>`;
        const evPath = `/stages/event/${ev.slug}`;
        const evCanonical = `${SITE_ORIGIN}${evPath}`;
        return {
          path: evPath,
          canonicalUrl: evCanonical,
          title,
          description,
          heading,
          bodyHtml,
          jsonLd: buildBreadcrumbJsonLd(evCanonical, [
            { name: 'ZZZ Team Optimizer', url: `${SITE_ORIGIN}/` },
            { name: 'Stages', url: `${SITE_ORIGIN}/stages/shiyu-defense` },
            { name: ev.name, url: evCanonical },
          ]),
        };
      }
    }
    const heading = 'Custom Endgame Stage Optimizer (1–5 Teams)';
    const title = `${heading} | ZZZ Team Optimizer`;
    const description =
      'Build custom 1-to-5 team Zenless Zone Zero stage setups with weaknesses, resistances, custom boss mechanics, pins/bans, and selectable buffs.';
    return {
      path,
      canonicalUrl,
      title,
      description,
      heading,
      bodyHtml: `<main><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(description)}</p>${navHtml}</main>`,
      jsonLd: buildBreadcrumbJsonLd(canonicalUrl, [
        { name: 'ZZZ Team Optimizer', url: `${SITE_ORIGIN}/` },
        { name: 'Custom Stages', url: canonicalUrl },
      ]),
    };
  }

  if (state.tab === 'teams') {
    const heading = 'ZZZ Teams Explorer';
    const title = `${heading} | ZZZ Team Optimizer`;
    const description =
      'Explore and rank every valid 3-agent Zenless Zone Zero team composition by synergy, role balance, Mindscapes, W-Engines, and custom buffs.';
    return {
      path,
      canonicalUrl,
      title,
      description,
      heading,
      bodyHtml: `<main><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(description)}</p>${navHtml}</main>`,
      jsonLd: buildBreadcrumbJsonLd(canonicalUrl, [
        { name: 'ZZZ Team Optimizer', url: `${SITE_ORIGIN}/` },
        { name: 'Teams Explorer', url: canonicalUrl },
      ]),
    };
  }

  if (state.tab === 'who-to-build') {
    const heading = 'ZZZ Who To Build & Pull Advisor';
    const title = `${heading} | ZZZ Team Optimizer`;
    const description =
      'See which Zenless Zone Zero agents, Mindscapes, and Signature W-Engines deliver the biggest team and endgame upgrade for your account.';
    return {
      path,
      canonicalUrl,
      title,
      description,
      heading,
      bodyHtml: `<main><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(description)}</p>${navHtml}</main>`,
      jsonLd: buildBreadcrumbJsonLd(canonicalUrl, [
        { name: 'ZZZ Team Optimizer', url: `${SITE_ORIGIN}/` },
        { name: 'Who To Build', url: canonicalUrl },
      ]),
    };
  }

  if (state.tab === 'tier-list') {
    const heading = 'Dynamic ZZZ Tier List';
    const title = `${heading} | ZZZ Team Optimizer`;
    const description =
      'Dynamic Zenless Zone Zero tier list computed from peak team strength, meta flexibility, and current Shiyu Defense and Deadly Assault rotations.';
    return {
      path,
      canonicalUrl,
      title,
      description,
      heading,
      bodyHtml: `<main><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(description)}</p>${navHtml}</main>`,
      jsonLd: buildBreadcrumbJsonLd(canonicalUrl, [
        { name: 'ZZZ Team Optimizer', url: `${SITE_ORIGIN}/` },
        { name: 'Dynamic Tier List', url: canonicalUrl },
      ]),
    };
  }

  if (state.tab === 'settings') {
    const heading = 'Settings & Data Management';
    const title = `${heading} | ZZZ Team Optimizer`;
    const description =
      'Manage cloud sync, theme preferences, profile exports, and optimizer settings for ZZZ Team Optimizer.';
    return {
      path,
      canonicalUrl,
      title,
      description,
      heading,
      bodyHtml: `<main><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(description)}</p>${navHtml}</main>`,
      jsonLd: buildBreadcrumbJsonLd(canonicalUrl, [
        { name: 'ZZZ Team Optimizer', url: `${SITE_ORIGIN}/` },
        { name: 'Settings', url: canonicalUrl },
      ]),
    };
  }

  const heading = 'ZZZ Team Composition Optimizer';
  const title = 'ZZZ Team Composition Optimizer — Shiyu, Deadly Assault, TS & Simulacrum';
  const description =
    'Optimize Zenless Zone Zero teams for Shiyu Defense, Deadly Assault, Threshold Simulation, Annihilation Simulacrum, and limited-time combat events. Dynamic Tier List, Roster manager, and Who To Build advisor.';
  return {
    path,
    canonicalUrl,
    title,
    description,
    heading,
    bodyHtml: `<main><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(description)}</p>${navHtml}</main>`,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'ZZZ Team Composition Optimizer',
      url: `${SITE_ORIGIN}/`,
      applicationCategory: 'GameApplication',
      operatingSystem: 'Web',
      description,
    },
  };
}
