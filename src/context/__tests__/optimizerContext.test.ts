import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  buildNavUrlFromLocation,
  normalizeNavState,
  parseNavStateFromLocation,
  parseNavStateFromSearch,
} from '../index';
import { CANONICAL_EVENTS, CANONICAL_ROTATIONS } from '@/data';
import { resolveRouteSeoMeta } from '@/seo/routeMeta';
import { OptimizerProvider, useOptimizer } from '@/context';
import { UserProfileProvider } from '@/state';

function ContextProbe() {
  const ctx = useOptimizer();
  return createElement(
    'div',
    { 'data-testid': 'optimizer-probe' },
    `${ctx.activeTab}|ready=${String(ctx.ready)}|computing=${String(ctx.computing)}|rev=${ctx.engineRevision}|selected=${String(ctx.selectedCharacterId)}|pinned=${ctx.pinnedTeamFilterCharIds.join(',')}|client=${typeof ctx.client.queryTeams}|endgameTier=${typeof ctx.computeEndgameTierList}`
  );
}

describe('OptimizerContext & OptimizerProvider', () => {
  it('throws a clear error when useOptimizer is called outside OptimizerProvider', () => {
    expect(() => renderToStaticMarkup(createElement(ContextProbe))).toThrow(
      /useOptimizer must be used within an OptimizerProvider/
    );
  });

  it('renders cleanly during SSR inside UserProfileProvider and exposes the exact contract', () => {
    const html = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          forceInThread: true,
          initialTab: 'teams',
          children: createElement(ContextProbe),
        }),
      })
    );

    expect(html).toContain('optimizer-probe');
    expect(html).toContain(
      'teams|ready=false|computing=true|rev=0|selected=null|pinned=|client=function|endgameTier=function'
    );
  });
});

describe('navigationHistory URL synchronization helpers', () => {
  it('parses valid URL query params and falls back safely on invalid values', () => {
    expect(parseNavStateFromSearch('', 'roster')).toEqual({
      tab: 'roster',
      endgameTab: 'shiyu-defense',
      eventSlug: null,
      agentId: null,
      settingsSection: 'general',
      whoToBuildMode: 'general',
    });

    expect(
      parseNavStateFromSearch(
        '?tab=settings&section=maintainer&wtb=endgame&agent=miyabi',
        'roster'
      )
    ).toEqual({
      tab: 'settings',
      endgameTab: 'shiyu-defense',
      eventSlug: null,
      agentId: null,
      settingsSection: 'maintainer',
      whoToBuildMode: 'endgame',
    });

    expect(
      parseNavStateFromSearch('?tab=roster&agent=miyabi', 'teams')
    ).toEqual({
      tab: 'roster',
      endgameTab: 'shiyu-defense',
      eventSlug: null,
      agentId: 'miyabi',
      settingsSection: 'general',
      whoToBuildMode: 'general',
    });

    expect(
      parseNavStateFromSearch(
        '?tab=unknown&section=unknown&wtb=invalid',
        'tier-list'
      )
    ).toEqual({
      tab: 'tier-list',
      endgameTab: 'shiyu-defense',
      eventSlug: null,
      agentId: null,
      settingsSection: 'general',
      whoToBuildMode: 'general',
    });

    expect(
      parseNavStateFromSearch('?tab=settings&section=lab', 'roster')
    ).toEqual({
      tab: 'settings',
      endgameTab: 'shiyu-defense',
      eventSlug: null,
      agentId: null,
      settingsSection: 'lab',
      whoToBuildMode: 'general',
    });
  });

  it('parses clean canonical pathnames and honors legacy ?tab= links', () => {
    expect(
      parseNavStateFromLocation('/stages/annihilation-simulacrum', '')
    ).toMatchObject({
      tab: 'endgame',
      endgameTab: 'annihilation-simulacrum',
      eventSlug: null,
    });
    expect(
      parseNavStateFromLocation('/stages/event/opening-act-enter-the-knight', '')
    ).toMatchObject({
      tab: 'endgame',
      endgameTab: 'event',
      eventSlug: 'opening-act-enter-the-knight',
    });
    expect(parseNavStateFromLocation('/tier-list', '')).toMatchObject({
      tab: 'tier-list',
    });
    expect(
      parseNavStateFromLocation('/', '?tab=teams')
    ).toMatchObject({
      tab: 'teams',
    });
  });

  it('builds clean canonical path URLs while preserving unrelated query params like Firebase oobCode', () => {
    const baseHref =
      'https://example.com/old?mode=signIn&oobCode=SECRET123&tab=teams#section';

    const rosterHomeUrl = buildNavUrlFromLocation(
      baseHref,
      normalizeNavState({ tab: 'roster', agentId: null })
    );
    expect(rosterHomeUrl.startsWith('/?')).toBe(true);
    expect(rosterHomeUrl).toContain('mode=signIn');
    expect(rosterHomeUrl).toContain('oobCode=SECRET123');
    expect(rosterHomeUrl).not.toContain('tab=');
    expect(rosterHomeUrl).not.toContain('agent=');
    expect(rosterHomeUrl.endsWith('#section')).toBe(true);

    const rosterAgentUrl = buildNavUrlFromLocation(
      baseHref,
      normalizeNavState({ tab: 'roster', agentId: 'miyabi' })
    );
    expect(rosterAgentUrl.startsWith('/?')).toBe(true);
    expect(rosterAgentUrl).toContain('agent=miyabi');
    expect(rosterAgentUrl).toContain('oobCode=SECRET123');

    const asUrl = buildNavUrlFromLocation(
      baseHref,
      normalizeNavState({
        tab: 'endgame',
        endgameTab: 'annihilation-simulacrum',
      })
    );
    expect(asUrl.startsWith('/stages/annihilation-simulacrum?')).toBe(true);
    expect(asUrl).not.toContain('tab=');
    expect(asUrl).toContain('oobCode=SECRET123');

    const evUrl = buildNavUrlFromLocation(
      baseHref,
      normalizeNavState({
        tab: 'endgame',
        endgameTab: 'event',
        eventSlug: 'opening-act-enter-the-knight',
      })
    );
    expect(evUrl.startsWith('/stages/event/opening-act-enter-the-knight?')).toBe(true);
    expect(evUrl).toContain('oobCode=SECRET123');

    const wtbEndgameUrl = buildNavUrlFromLocation(
      baseHref,
      normalizeNavState({ tab: 'who-to-build', whoToBuildMode: 'endgame' })
    );
    expect(wtbEndgameUrl.startsWith('/who-to-build?')).toBe(true);
    expect(wtbEndgameUrl).toContain('wtb=endgame');
    expect(wtbEndgameUrl).toContain('oobCode=SECRET123');

    const settingsLabUrl = buildNavUrlFromLocation(
      baseHref,
      normalizeNavState({ tab: 'settings', settingsSection: 'lab' })
    );
    expect(settingsLabUrl.startsWith('/settings?')).toBe(true);
    expect(settingsLabUrl).toContain('section=lab');
    expect(settingsLabUrl).toContain('oobCode=SECRET123');
  });

  it('resolves rich SEO metadata for stage modes and active events', () => {
    const asMeta = resolveRouteSeoMeta(
      { tab: 'endgame', endgameTab: 'annihilation-simulacrum' },
      CANONICAL_ROTATIONS,
      CANONICAL_EVENTS,
      '2026-12-31'
    );
    expect(asMeta.canonicalUrl).toBe(
      'https://zzz-team-optimizer.web.app/stages/annihilation-simulacrum'
    );
    expect(asMeta.title).toContain('Annihilation Simulacrum');
    expect(asMeta.bodyHtml).toContain('Haytor');
    expect(asMeta.bodyHtml).toContain('Vivian');

    const evMeta = resolveRouteSeoMeta(
      {
        tab: 'endgame',
        endgameTab: 'event',
        eventSlug: 'opening-act-enter-the-knight',
      },
      CANONICAL_ROTATIONS,
      CANONICAL_EVENTS,
      '2026-12-31'
    );
    expect(evMeta.canonicalUrl).toBe(
      'https://zzz-team-optimizer.web.app/stages/event/opening-act-enter-the-knight'
    );
    expect(evMeta.bodyHtml).toContain('Sunny Village');
  });
});
