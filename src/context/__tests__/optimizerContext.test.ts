import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OptimizerProvider, useOptimizer } from '@/context';
import { UserProfileProvider } from '@/state';

function ContextProbe() {
  const ctx = useOptimizer();
  return createElement(
    'div',
    { 'data-testid': 'optimizer-probe' },
    `${ctx.activeTab}|ready=${String(ctx.ready)}|computing=${String(ctx.computing)}|rev=${ctx.engineRevision}|selected=${String(ctx.selectedCharacterId)}|pinned=${ctx.pinnedTeamFilterCharIds.join(',')}|client=${typeof ctx.client.queryTeams}`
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
      'teams|ready=false|computing=true|rev=0|selected=null|pinned=|client=function'
    );
  });
});
