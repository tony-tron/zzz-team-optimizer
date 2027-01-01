import fs from 'node:fs';
import path from 'node:path';
import {
  SITE_ORIGIN,
  escapeHtml,
  getActiveEventsForDate,
  resolveRouteSeoMeta,
  type RouteSeoState,
} from '../src/seo/routeMeta';
import type { LimitedEventsCatalog, RotationsCatalog } from '../src/types';

function replaceOrInsertHeadTag(
  html: string,
  pattern: RegExp,
  replacement: string
): string {
  if (pattern.test(html)) {
    return html.replace(pattern, replacement);
  }
  return html.replace('</head>', `    ${replacement}\n  </head>`);
}

function injectSeoIntoHtml(
  templateHtml: string,
  meta: ReturnType<typeof resolveRouteSeoMeta>
): string {
  let out = templateHtml;
  const escapedTitle = escapeHtml(meta.title);
  const escapedDesc = escapeHtml(meta.description);
  const escapedUrl = escapeHtml(meta.canonicalUrl);

  out = replaceOrInsertHeadTag(
    out,
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapedTitle}</title>`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapedDesc}" />`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${escapedUrl}" />`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapedTitle}" />`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapedDesc}" />`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${escapedUrl}" />`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapedTitle}" />`
  );
  out = replaceOrInsertHeadTag(
    out,
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapedDesc}" />`
  );

  // Strictly non-executable JSON-LD (safe under strict CSP script-src 'self')
  const jsonLdScript = `<script type="application/ld+json">${JSON.stringify(
    meta.jsonLd
  ).replace(/</g, '\\u003c')}</script>`;
  out = replaceOrInsertHeadTag(
    out,
    /<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
    jsonLdScript
  );

  // Replace empty root mount with semantic crawler-readable HTML (React replaces on hydrate)
  out = out.replace(
    /<div id="root">[\s\S]*?<\/div>/i,
    `<div id="root">${meta.bodyHtml}</div>`
  );

  return out;
}

export interface SeoBuildResult {
  routesWritten: string[];
  sitemapUrlCount: number;
}

export function generateSeoBuildArtifacts(
  distDir: string,
  dataDir: string,
  referenceDateIso?: string
): SeoBuildResult {
  const indexHtmlPath = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    return { routesWritten: [], sitemapUrlCount: 0 };
  }

  const templateHtml = fs.readFileSync(indexHtmlPath, 'utf8');
  const rotations = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'rotations.json'), 'utf8')
  ) as RotationsCatalog;
  const eventsPath = path.join(dataDir, 'events.json');
  const eventsCatalog: LimitedEventsCatalog = fs.existsSync(eventsPath)
    ? (JSON.parse(fs.readFileSync(eventsPath, 'utf8')) as LimitedEventsCatalog)
    : { schemaVersion: 1, updatedAt: rotations.updatedAt, events: [] };

  const activeEvents = getActiveEventsForDate(
    eventsCatalog.events,
    referenceDateIso
  );

  const routes: Array<{ state: RouteSeoState; fileRel: string; priority: string }> = [
    { state: { tab: 'roster' }, fileRel: 'index.html', priority: '1.0' },
    { state: { tab: 'roster' }, fileRel: 'roster/index.html', priority: '0.8' },
    { state: { tab: 'teams' }, fileRel: 'teams/index.html', priority: '0.9' },
    {
      state: { tab: 'endgame', endgameTab: 'shiyu-defense' },
      fileRel: 'stages/shiyu-defense/index.html',
      priority: '0.9',
    },
    {
      state: { tab: 'endgame', endgameTab: 'deadly-assault' },
      fileRel: 'stages/deadly-assault/index.html',
      priority: '0.9',
    },
    {
      state: { tab: 'endgame', endgameTab: 'threshold-simulation' },
      fileRel: 'stages/threshold-simulation/index.html',
      priority: '0.9',
    },
    {
      state: { tab: 'endgame', endgameTab: 'annihilation-simulacrum' },
      fileRel: 'stages/annihilation-simulacrum/index.html',
      priority: '0.9',
    },
    ...activeEvents.map((ev) => ({
      state: {
        tab: 'endgame' as const,
        endgameTab: 'event' as const,
        eventSlug: ev.slug,
      },
      fileRel: `stages/event/${ev.slug}/index.html`,
      priority: '0.85',
    })),
    {
      state: { tab: 'endgame', endgameTab: 'custom' },
      fileRel: 'stages/custom/index.html',
      priority: '0.6',
    },
    {
      state: { tab: 'who-to-build' },
      fileRel: 'who-to-build/index.html',
      priority: '0.8',
    },
    {
      state: { tab: 'tier-list' },
      fileRel: 'tier-list/index.html',
      priority: '0.9',
    },
  ];

  const routesWritten: string[] = [];
  const sitemapEntries: Array<{ loc: string; priority: string }> = [];
  const seenSitemapLocs = new Set<string>();

  for (const r of routes) {
    const meta = resolveRouteSeoMeta(
      r.state,
      rotations,
      eventsCatalog,
      referenceDateIso
    );
    const html = injectSeoIntoHtml(templateHtml, meta);
    const outPath = path.join(distDir, r.fileRel);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, html, 'utf8');
    routesWritten.push(r.fileRel);

    const loc =
      r.fileRel === 'index.html'
        ? `${SITE_ORIGIN}/`
        : `${SITE_ORIGIN}/${r.fileRel.replace(/\/index\.html$/, '')}`;
    if (r.fileRel === 'roster/index.html') continue; // Root / is canonical for roster
    if (!seenSitemapLocs.has(loc)) {
      seenSitemapLocs.add(loc);
      sitemapEntries.push({ loc, priority: r.priority });
    }
  }

  const lastmod =
    eventsCatalog.updatedAt > rotations.updatedAt
      ? eventsCatalog.updatedAt.slice(0, 10)
      : rotations.updatedAt.slice(0, 10);

  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapEntries
  .map(
    (entry) => `  <url>
    <loc>${escapeHtml(entry.loc)}</loc>
    <lastmod>${escapeHtml(lastmod)}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>${entry.priority}</priority>
  </url>`
  )
  .join('\n')}
</urlset>
`;
  fs.writeFileSync(path.join(distDir, 'sitemap.xml'), sitemapXml, 'utf8');

  return {
    routesWritten,
    sitemapUrlCount: sitemapEntries.length,
  };
}
