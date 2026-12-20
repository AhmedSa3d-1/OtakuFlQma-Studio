import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AnimeItem } from '../../types/anime';
import { getDisplayTitle } from '../../utils/animeFilter';
import { fetchSeasonData } from '../../utils/api';
import { getSeasonShortYearLabel } from '../../utils/socialStudioTypes';
import type { SeasonOption } from '../../utils/season';

export type StudioSeasonMode = 'single' | 'all';

interface UseStudioAnimeCatalogOptions {
  seasons: SeasonOption[];
  activeSeasonKey: string;
  token: string | null;
  onError?: (message: string) => void;
}

export function useStudioAnimeCatalog({
  seasons,
  activeSeasonKey,
  token,
  onError,
}: UseStudioAnimeCatalogOptions) {
  const [seasonMode, setSeasonMode] = useState<StudioSeasonMode>('single');
  const [seasonKey, setSeasonKey] = useState<string>(
    activeSeasonKey || seasons[0]?.key || 'WINTER_2027'
  );
  const [items, setItems] = useState<AnimeItem[]>([]);
  const [seasonLabelByAnimeId, setSeasonLabelByAnimeId] = useState<Map<number, string>>(
    () => new Map()
  );
  const [loading, setLoading] = useState(false);

  const cacheRef = useRef<Map<string, AnimeItem[]>>(new Map());
  const lastTokenRef = useRef<string | null>(token);

  if (lastTokenRef.current !== token) {
    lastTokenRef.current = token;
    cacheRef.current.clear();
  }

  const selectedSeason = useMemo(
    () => seasons.find((s) => s.key === seasonKey) ?? seasons[0],
    [seasons, seasonKey]
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    const loadSingleSeason = async (key: string): Promise<AnimeItem[]> => {
      const cached = cacheRef.current.get(key);
      if (cached) return cached;
      const res = await fetchSeasonData(key, { includeHidden: true, token });
      const visible = res.items.filter((item) => !item.hidden);
      cacheRef.current.set(key, visible);
      return visible;
    };

    const run = async () => {
      if (seasonMode === 'single') {
        const list = await loadSingleSeason(seasonKey);
        if (cancelled) return;
        const sorted = [...list].sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
        const labelMap = new Map<number, string>();
        const label = selectedSeason?.labelAr || seasonKey;
        sorted.forEach((item) => labelMap.set(item.id, label));
        setItems(sorted);
        setSeasonLabelByAnimeId(labelMap);
        return;
      }

      // Cross-season mode: load all seasons in small concurrent batches
      const targets = seasons.length > 0 ? seasons : [{ key: seasonKey, labelAr: seasonKey } as SeasonOption];
      const byId = new Map<number, AnimeItem>();
      const labelMap = new Map<number, string>();

      for (let i = 0; i < targets.length; i += 4) {
        const chunk = targets.slice(i, i + 4);
        const results = await Promise.allSettled(
          chunk.map(async (s) => ({
            season: s,
            list: await loadSingleSeason(s.key),
          }))
        );
        if (cancelled) return;

        for (const r of results) {
          if (r.status !== 'fulfilled') continue;
          const { season, list } = r.value;
          for (const item of list) {
            const existing = byId.get(item.id);
            const resolvedLabel =
              season.labelAr || getSeasonShortYearLabel(item.season, item.seasonYear);
            if (!existing) {
              byId.set(item.id, item);
              labelMap.set(item.id, resolvedLabel);
            } else if (
              (!existing.arabicTitle && item.arabicTitle) ||
              (item.popularity || 0) > (existing.popularity || 0)
            ) {
              byId.set(item.id, item);
              labelMap.set(item.id, resolvedLabel);
            }
          }
        }
      }

      if (cancelled) return;
      const merged = Array.from(byId.values()).sort(
        (a, b) => (b.popularity || 0) - (a.popularity || 0)
      );
      setItems(merged);
      setSeasonLabelByAnimeId(labelMap);
    };

    run()
      .catch((err) => {
        if (!cancelled && onError) {
          onError((err as Error).message || 'تعذر تحميل بيانات الأنمي.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [seasonMode, seasonKey, seasons, selectedSeason?.labelAr, token, onError]);

  const itemMap = useMemo(() => {
    const map = new Map<number, AnimeItem>();
    items.forEach((item) => map.set(item.id, item));
    return map;
  }, [items]);

  const formatItemOptionLabel = useCallback(
    (item: AnimeItem) => {
      const title = getDisplayTitle(item).primary;
      if (seasonMode !== 'all') return title;
      const sLabel =
        seasonLabelByAnimeId.get(item.id) ||
        getSeasonShortYearLabel(item.season, item.seasonYear);
      return `${title} · ${sLabel}`;
    },
    [seasonMode, seasonLabelByAnimeId]
  );

  return {
    seasonMode,
    setSeasonMode,
    seasonKey,
    setSeasonKey,
    selectedSeason,
    items,
    itemMap,
    seasonLabelByAnimeId,
    loading,
    formatItemOptionLabel,
  };
}
