import { Globe, Loader2, Search, Star, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AnimeItem } from '../../types/anime';
import {
  searchAnimeUnified,
  type UnifiedAnimeSearchResult,
} from '../../utils/freeAnimeApi';

interface GlobalAnimeSearchBoxProps {
  internalCatalog: AnimeItem[];
  onSelect: (result: UnifiedAnimeSearchResult) => void;
  label?: string;
  placeholder?: string;
  compact?: boolean;
}

export function GlobalAnimeSearchBox({
  internalCatalog,
  onSelect,
  label = 'بحث عام عن أي أنمي (الكتالوج الداخلي + AniList API مجاني)',
  placeholder = 'ابحث باسم أي أنمي بالعربية أو الإنجليزية مثل: Attack on Titan, Solo Leveling...',
  compact = false,
}: GlobalAnimeSearchBoxProps) {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'both' | 'internal' | 'anilist'>('both');
  const [results, setResults] = useState<UnifiedAnimeSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const requestIdRef = useRef(0);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setHasSearched(false);
      setLoading(false);
      return;
    }

    const reqId = ++requestIdRef.current;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const items = await searchAnimeUnified(trimmed, internalCatalog, {
          scope,
          limit: 12,
        });
        if (requestIdRef.current !== reqId) return;
        setResults(items);
        setHasSearched(true);
      } catch {
        if (requestIdRef.current !== reqId) return;
        setResults([]);
        setHasSearched(true);
      } finally {
        if (requestIdRef.current === reqId) setLoading(false);
      }
    }, 320);

    return () => window.clearTimeout(timer);
  }, [query, scope, internalCatalog]);

  const handlePick = (item: UnifiedAnimeSearchResult) => {
    onSelect(item);
    setQuery('');
    setResults([]);
    setHasSearched(false);
  };

  return (
    <div className="space-y-2 rounded-xl border border-[#02A9FF]/35 bg-[#02A9FF]/6 p-2.5">
      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#101318] dark:text-white">
            <Globe className="h-3.5 w-3.5 text-[#02A9FF]" />
            <span>{label}</span>
          </label>
          <div className="inline-flex rounded-lg border border-[#101318]/12 bg-white/80 p-0.5 text-[11px] sm:text-[10px] font-bold dark:border-white/12 dark:bg-[#101318]">
            {(
              [
                { id: 'both', text: 'الكل' },
                { id: 'internal', text: 'داخلي' },
                { id: 'anilist', text: 'AniList' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setScope(opt.id)}
                className={`min-h-[38px] sm:min-h-0 rounded-md px-3 sm:px-2 py-1 sm:py-0.5 transition-colors ${
                  scope === opt.id
                    ? 'bg-[#02A9FF] text-white'
                    : 'text-[#4B5563] hover:text-[#101318] dark:text-[#BEBBB5] dark:hover:text-white'
                }`}
              >
                {opt.text}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 sm:h-3.5 sm:w-3.5 -translate-y-1/2 text-[#646B7A]" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          className={`${compact ? 'min-h-[42px] sm:min-h-[38px]' : 'min-h-[44px] sm:min-h-[42px]'} w-full rounded-lg border border-[#101318]/15 bg-white pr-9 pl-11 sm:pl-8 text-xs text-[#101318] outline-none focus:border-[#02A9FF] dark:border-white/15 dark:bg-[#181B22] dark:text-white`}
        />
        {loading ? (
          <Loader2 className="pointer-events-none absolute left-3 sm:left-2.5 top-1/2 h-4 w-4 sm:h-3.5 sm:w-3.5 -translate-y-1/2 animate-spin text-[#02A9FF]" />
        ) : query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setResults([]);
              setHasSearched(false);
            }}
            aria-label="مسح البحث"
            className="absolute left-1.5 sm:left-2 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 sm:h-6 sm:w-6 items-center justify-center rounded-md text-[#646B7A] hover:bg-black/10 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
          </button>
        ) : null}
      </div>

      {hasSearched && results.length === 0 && !loading && (
        <div className="rounded-lg border border-dashed border-[#101318]/15 bg-white/70 px-3 py-2 text-center text-[11px] text-[#646B7A] dark:border-white/15 dark:bg-[#181B22]/70 dark:text-[#BEBBB5]">
          لا توجد نتائج مطابقة لـ "{query}". جرّب الكتابة بالإنجليزية أو كلمة أقصر.
        </div>
      )}

      {results.length > 0 && (
        <div className="max-h-60 space-y-1.5 overflow-y-auto pl-0.5">
          {results.map((item) => (
            <button
              key={`${item.source}-${item.id}`}
              type="button"
              onClick={() => handlePick(item)}
              className="flex w-full items-center gap-2.5 rounded-lg border border-[#101318]/10 bg-white p-1.5 text-right transition-colors hover:border-[#02A9FF] hover:bg-[#02A9FF]/8 dark:border-white/10 dark:bg-[#181B22] dark:hover:border-[#02A9FF]"
            >
              <div className="h-12 w-9 shrink-0 overflow-hidden rounded bg-[#E5E7EB] dark:bg-[#101318]">
                {item.coverImage ? (
                  <img
                    src={item.coverImage}
                    alt={item.titlePrimary}
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                ) : null}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-extrabold text-[#101318] dark:text-white">
                    {item.titlePrimary}
                  </span>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-black ${
                      item.source === 'internal'
                        ? 'bg-[#D4AF37]/20 text-[#8A6510] dark:text-[#F2D27A]'
                        : 'bg-[#02A9FF]/18 text-[#0277BD] dark:text-[#7AD4FF]'
                    }`}
                  >
                    {item.source === 'internal' ? 'داخلي' : 'AniList'}
                  </span>
                </div>
                {item.titleEnglish && item.titleEnglish !== item.titlePrimary && (
                  <div dir="ltr" className="truncate text-left text-[10px] text-[#646B7A] dark:text-[#BEBBB5]">
                    {item.titleEnglish}
                  </div>
                )}
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-[#646B7A] dark:text-[#BEBBB5]">
                  <span>{item.format || 'TV'}</span>
                  {item.year && <span>{item.year}</span>}
                  {item.studio && <span className="truncate max-w-[110px]">{item.studio}</span>}
                  {item.anilistScore !== null && (
                    <span className="inline-flex items-center gap-0.5 font-mono-nums font-bold text-[#02A9FF]">
                      <Star className="h-2.5 w-2.5 fill-[#02A9FF]" />
                      {item.anilistScore.toFixed(1)}
                    </span>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
