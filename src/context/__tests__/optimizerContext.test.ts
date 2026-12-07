import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  buildNavUrlFromLocation,
  normalizeNavState,
  parseNavStateFromSearch,
} from '../index';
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
      agentId: null, // agentId only valid when tab === 'roster'
      settingsSection: 'maintainer',
      whoToBuildMode: 'endgame',
    });

    expect(
      parseNavStateFromSearch('?tab=roster&agent=miyabi', 'teams')
    ).toEqual({
      tab: 'roster',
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
      agentId: null,
      settingsSection: 'general',
      whoToBuildMode: 'general',
    });

    expect(
      parseNavStateFromSearch('?tab=settings&section=lab', 'roster')
    ).toEqual({
      tab: 'settings',
      agentId: null,
      settingsSection: 'lab',
      whoToBuildMode: 'general',
    });
  });

  it('builds canonical app URLs while preserving unrelated query params like Firebase oobCode', () => {
    const baseHref =
      'https://example.com/?mode=signIn&oobCode=SECRET123&tab=teams#section';

    const rosterHomeUrl = buildNavUrlFromLocation(
      baseHref,
      normalizeNavState({ tab: 'roster', agentId: null })
    );
    expect(rosterHomeUrl).toContain('mode=signIn');
    expect(rosterHomeUrl).toContain('oobCode=SECRET123');
    expect(rosterHomeUrl).not.toContain('tab=');
    expect(rosterHomeUrl).not.toContain('agent=');
    expect(rosterHomeUrl.endsWith('#section')).toBe(true);

    const rosterAgentUrl = buildNavUrlFromLocation(
      baseHref,
      normalizeNavState({ tab: 'roster', agentId: 'miyabi' })
    );
    expect(rosterAgentUrl).toContain('tab=roster');
    expect(rosterAgentUrl).toContain('agent=miyabi');
    expect(rosterAgentUrl).toContain('oobCode=SECRET123');

    const wtbEndgameUrl = buildNavUrlFromLocation(
      baseHref,
      normalizeNavState({ tab: 'who-to-build', whoToBuildMode: 'endgame' })
    );
    expect(wtbEndgameUrl).toContain('tab=who-to-build');
    expect(wtbEndgameUrl).toContain('wtb=endgame');
    expect(wtbEndgameUrl).toContain('oobCode=SECRET123');

    const settingsLabUrl = buildNavUrlFromLocation(
      baseHref,
      normalizeNavState({ tab: 'settings', settingsSection: 'lab' })
    );
    expect(settingsLabUrl).toContain('tab=settings');
    expect(settingsLabUrl).toContain('section=lab');
    expect(settingsLabUrl).toContain('oobCode=SECRET123');

    const settingsMaintainerUrl = buildNavUrlFromLocation(
      baseHref,
      normalizeNavState({ tab: 'settings', settingsSection: 'maintainer' })
    );
    expect(settingsMaintainerUrl).toContain('tab=settings');
    expect(settingsMaintainerUrl).toContain('section=maintainer');
    expect(settingsMaintainerUrl).toContain('oobCode=SECRET123');
  });
});
