import type { SeasonMetaRecord } from '../types/anime';

export function isSeasonMetaPublic(
  meta: Pick<SeasonMetaRecord, 'isArchived' | 'isHidden' | 'status'> | null | undefined
): boolean {
  if (!meta) return true;
  if (meta.isArchived || meta.status === 'archived') return false;
  if (meta.isHidden) return false;
  return true;
}

export function filterPublicSeasonsMeta<T extends Pick<SeasonMetaRecord, 'isArchived' | 'isHidden' | 'status'>>(
  seasons: T[]
): T[] {
  return seasons.filter((s) => isSeasonMetaPublic(s));
}

export function resolvePublicActiveSeasonKey(
  configuredActiveSeason: string,
  publicSeasons: Array<{ seasonKey: string }>
): string {
  if (publicSeasons.some((s) => s.seasonKey === configuredActiveSeason)) {
    return configuredActiveSeason;
  }
  return publicSeasons[0]?.seasonKey || '';
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildSitemapXml(
  publicSeasons: Array<Pick<SeasonMetaRecord, 'seasonKey' | 'isArchived' | 'isHidden' | 'status'>>,
  baseUrl = ''
): string {
  const visible = filterPublicSeasonsMeta(publicSeasons);
  const prefix = baseUrl ? baseUrl.replace(/\/+$/, '') : '';
  const urls: Array<{ loc: string; changefreq: string; priority: string }> = [
    { loc: `${prefix}/?view=home`, changefreq: 'daily', priority: '1.0' },
  ];

  for (const s of visible) {
    urls.push(
      {
        loc: `${prefix}/?view=explore&season=${encodeURIComponent(s.seasonKey)}`,
        changefreq: 'daily',
        priority: '0.9',
      },
      {
        loc: `${prefix}/?view=schedule&season=${encodeURIComponent(s.seasonKey)}`,
        changefreq: 'daily',
        priority: '0.88',
      },
      {
        loc: `${prefix}/?view=rankings&season=${encodeURIComponent(s.seasonKey)}`,
        changefreq: 'daily',
        priority: '0.85',
      }
    );
  }

  urls.push(
    { loc: `${prefix}/?view=wishlist`, changefreq: 'weekly', priority: '0.7' },
    { loc: `${prefix}/?view=about`, changefreq: 'monthly', priority: '0.6' }
  );

  const itemsXml = urls
    .map(
      (u) => `  <url>
    <loc>${escapeXml(u.loc)}</loc>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${itemsXml}
</urlset>
`;
}
