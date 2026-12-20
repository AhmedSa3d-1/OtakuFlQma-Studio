import {
  Calendar,
  Check,
  Crown,
  ExternalLink,
  Film,
  Globe,
  Plus,
  Tv,
  Users,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AnimeItem, CommunityPickRank } from '../types/anime';
import { getDisplayTitle } from '../utils/animeFilter';
import { getPosterMood } from '../utils/posterTheme';
import { useModalFocusTrap } from '../utils/useModalFocusTrap';
import {
  CATEGORY_LABELS_AR,
  FORMAT_LABELS_AR,
  formatSeasonOption,
  getReleaseStatusMeta,
  translateGenre,
  WEEKDAY_LABELS_AR,
} from '../utils/season';

interface AnimeDetailModalProps {
  anime: AnimeItem;
  selected: boolean;
  communityPick?: CommunityPickRank | null;
  relatedAnime?: AnimeItem[];
  onToggle: (animeId: number) => void;
  onSelectAnime?: (anime: AnimeItem) => void;
  onAnimeEnriched?: (enriched: AnimeItem) => void;
  onClose: () => void;
}

const SOURCE_MATERIAL_AR: Record<string, string> = {
  MANGA: 'مانجا',
  LIGHT_NOVEL: 'رواية خفيفة',
  WEB_NOVEL: 'رواية ويب',
  VISUAL_NOVEL: 'رواية مرئية',
  VIDEO_GAME: 'لعبة فيديو',
  ORIGINAL: 'عمل أصلي',
  OTHER: 'مصدر آخر',
};

const PRODUCTION_STATUS_AR: Record<string, string> = {
  NOT_YET_RELEASED: 'لم يُعرض بعد',
  RELEASING: 'يُعرض حاليًا',
  FINISHED: 'مكتمل العرض',
  CANCELLED: 'ملغي',
  HIATUS: 'متوقف مؤقتًا',
};

function sanitizeExternalUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function AnimeDetailModal({
  anime,
  selected,
  communityPick,
  relatedAnime = [],
  onToggle,
  onSelectAnime,
  onClose,
}: AnimeDetailModalProps) {
  const [posterError, setPosterError] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPosterError(false);
    if (modalRef.current) {
      modalRef.current.scrollTop = 0;
    }
  }, [anime]);

  const moodProfile = useMemo(() => getPosterMood(anime), [anime]);
  useModalFocusTrap(modalRef, onClose);

  const hasArabicTitle = Boolean(anime.arabicTitle && anime.arabicTitle.trim().length > 0);
  const { primary } = getDisplayTitle(anime);
  const englishUpper = (anime.title.english || anime.title.romaji || '').toUpperCase();
  const romajiDistinct =
    anime.title.romaji &&
    anime.title.romaji !== anime.title.english &&
    anime.title.romaji !== primary
      ? anime.title.romaji
      : null;
  const nativeTitle = anime.title.native || null;

  const categoryLabel = CATEGORY_LABELS_AR[anime.category];
  const formatLabel = (anime.format && FORMAT_LABELS_AR[anime.format]) || anime.format || 'أنمي';
  const seasonLabelAr = useMemo(
    () => formatSeasonOption(anime.season, anime.seasonYear).labelAr,
    [anime.season, anime.seasonYear]
  );
  const releaseMeta = useMemo(
    () =>
      getReleaseStatusMeta(
        anime.startDate,
        anime.datePrecision,
        anime.broadcastOverride
      ),
    [anime.startDate, anime.datePrecision, anime.broadcastOverride]
  );
  const weekdayLabel = WEEKDAY_LABELS_AR[anime.weekday];
  const studiosText = anime.studios.join('، ') || 'غير معلن بعد';
  const episodesText = anime.episodes ? `${anime.episodes} حلقة` : 'غير معلن بعد';
  const synopsis =
    anime.arabicSynopsis?.trim() || anime.description || 'لا تتوفر نبذة قصة رسمية بعد.';
  const backdropUrl = anime.bannerImage || anime.coverImage;

  const rawProdStatus = anime.productionStatus || anime.status;
  const productionStatusLabel = rawProdStatus
    ? PRODUCTION_STATUS_AR[rawProdStatus] || rawProdStatus
    : null;
  const sourceMaterialLabel = anime.sourceMaterial
    ? SOURCE_MATERIAL_AR[anime.sourceMaterial] || anime.sourceMaterial
    : null;

  const safeOfficialUrl = sanitizeExternalUrl(anime.officialSiteUrl);
  const validExternalLinks = useMemo(() => {
    const baseLinks = [...(anime.externalLinks ?? [])];
    if (
      anime.crossSource?.malUrl &&
      !baseLinks.some((l) => l.url.toLowerCase().includes('myanimelist.net'))
    ) {
      baseLinks.unshift({ label: 'MyAnimeList', url: anime.crossSource.malUrl });
    }
    return baseLinks
      .map((item) => ({
        label: item.label.trim(),
        url: sanitizeExternalUrl(item.url),
      }))
      .filter((item): item is { label: string; url: string } => Boolean(item.label && item.url));
  }, [anime.externalLinks, anime.crossSource?.malUrl]);

  const safeScore =
    anime.crossSource?.unifiedScore ??
    (typeof anime.score === 'number' && anime.score > 0 ? anime.score : null);

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="anime-detail-title"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 dark:bg-black/85 p-3 sm:p-5 backdrop-blur-sm"
    >
      <motion.div
        ref={modalRef}
        tabIndex={-1}
        data-poster-mood={moodProfile.mood}
        initial={{ opacity: 0, scale: 0.97, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 10 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="poster-card-root relative w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[#101318]/15 bg-white dark:border-white/[0.1] dark:bg-[#1E222B] surface-elevated focus:outline-none"
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق تفاصيل الأنمي"
          className="absolute top-3 left-3 sm:top-4 sm:left-4 z-20 flex h-11 w-11 items-center justify-center rounded-lg border border-white/25 bg-[#101318]/85 text-[#FFFFFF] backdrop-blur-md transition-colors hover:border-[#D4AF37] hover:text-[#F2D27A]"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Top Cinematic Poster Hero Banner */}
        <div className="relative overflow-hidden bg-[#101318] px-5 pt-7 pb-6 sm:px-8 sm:pt-9 sm:pb-8">
          {backdropUrl && !posterError && (
            <img
              src={backdropUrl}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover object-center opacity-45 blur-xl"
            />
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 poster-aura-glow opacity-80"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#101318] via-[#101318]/82 to-[#101318]/55"
          />

          <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-end sm:gap-7">
            {/* Key-Art Poster Frame */}
            <div className="mx-auto sm:mx-0 aspect-[2/3] w-40 sm:w-48 shrink-0 overflow-hidden rounded-xl border border-white/20 bg-[#252A35] shadow-[0_20px_50px_-15px_rgba(0,0,0,0.85)]">
              {anime.coverImage && !posterError ? (
                <img
                  src={anime.coverImage}
                  alt={primary}
                  referrerPolicy="no-referrer"
                  onError={() => setPosterError(true)}
                  className={`h-full w-full object-cover ${moodProfile.objectPositionClass}`}
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#252A35] to-[#2B1522] p-4 text-center">
                  <span className="font-display text-sm font-bold text-[#FFFFFF]">
                    {primary}
                  </span>
                </div>
              )}
            </div>

            {/* Hero Titles & Unboxed Metadata */}
            <div className="min-w-0 flex-1 space-y-3 text-center sm:text-right">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs font-semibold text-[#D4AF37]">
                <span className="inline-flex items-center gap-1.5 text-[#FFFFFF]">
                  {anime.pinned && (
                    <Crown className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden="true" />
                  )}
                  <span>{categoryLabel}</span>
                </span>
                <span aria-hidden="true" className="text-white/30">
                  ·
                </span>
                <span className="text-[#9297A2]">{formatLabel}</span>
                <span aria-hidden="true" className="text-white/30">
                  ·
                </span>
                <span>{seasonLabelAr}</span>
                {safeScore !== null && (
                  <>
                    <span aria-hidden="true" className="text-white/30">
                      ·
                    </span>
                    <span className="font-mono-nums text-[#F2D27A]">تقييم {safeScore}</span>
                  </>
                )}
              </div>

              <div className="space-y-2">
                <h3
                  id="anime-detail-title"
                  dir={hasArabicTitle ? 'rtl' : 'ltr'}
                  className={`${
                    hasArabicTitle
                      ? 'font-display font-extrabold text-2xl sm:text-3xl leading-[1.22]'
                      : 'font-condensed font-extrabold uppercase tracking-[0.02em] text-2xl sm:text-3xl leading-[1.1]'
                  } text-[#FFFFFF] text-balance`}
                >
                  {primary}
                </h3>

                {(hasArabicTitle && englishUpper) || romajiDistinct ? (
                  <>
                    <div aria-hidden="true" className="poster-gold-divider w-full" />
                    <p
                      dir="ltr"
                      className="font-condensed text-base sm:text-lg font-bold uppercase tracking-[0.04em] text-[#D4D2CD] sm:text-right"
                    >
                      {hasArabicTitle ? englishUpper : romajiDistinct}
                    </p>
                  </>
                ) : null}

                {(romajiDistinct || nativeTitle) && (
                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-3 gap-y-1 pt-0.5 text-xs text-[#9297A2]">
                    {hasArabicTitle && romajiDistinct && (
                      <span dir="ltr">
                        <strong className="text-[#D4D2CD] font-medium">Romaji:</strong>{' '}
                        {romajiDistinct}
                      </span>
                    )}
                    {nativeTitle && (
                      <span dir="auto">
                        <strong className="text-[#D4D2CD] font-medium">الياباني:</strong>{' '}
                        {nativeTitle}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Structured Details Body */}
        <div className="p-5 sm:p-8 space-y-6">
          {/* Community Statistics Highlight (only when real selections exist) */}
          {communityPick && communityPick.count > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E60066]/35 bg-[#E60066]/[0.06] px-4 py-3.5 dark:bg-[#E60066]/[0.12]">
              <div className="flex items-center gap-2.5">
                {communityPick.rank === 1 ? (
                  <Crown className="h-4 w-4 text-[#D4AF37] shrink-0" />
                ) : (
                  <Users className="h-4 w-4 text-[#E60066] shrink-0" />
                )}
                <p className="text-xs sm:text-sm font-bold text-[#101318] dark:text-[#FFFFFF]">
                  ترتيب الأنمي في اختيارات مجتمع أوتاكو في القمة
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs font-semibold tabular-nums">
                <span className="font-mono-nums text-[#9A721E] dark:text-[#F2D27A]">
                  المركز #{communityPick.rank}
                </span>
                <span className="font-mono-nums text-[#E60066] dark:text-[#FF1A75]">
                  {communityPick.count} صوت ({communityPick.percentage}%)
                </span>
              </div>
            </div>
          )}

          {/* Structured Information Groups: Production + Broadcast */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Group 1: معلومات الإنتاج */}
            <div className="rounded-xl border border-[#101318]/10 bg-[#F5F6F8] p-4 dark:border-white/[0.08] dark:bg-[#252A35] space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-[#9A721E] dark:text-[#D4AF37]">
                <Film className="h-4 w-4 shrink-0" />
                <span>معلومات الإنتاج</span>
              </div>

              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div className="col-span-2">
                  <dt className="text-[#646B7A] dark:text-[#9297A2]">الاستوديو</dt>
                  <dd className="mt-0.5 font-semibold text-[#101318] dark:text-[#FFFFFF]">
                    {studiosText}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#646B7A] dark:text-[#9297A2]">نوع العمل</dt>
                  <dd className="mt-0.5 font-semibold text-[#101318] dark:text-[#FFFFFF]">
                    {formatLabel} · {categoryLabel}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#646B7A] dark:text-[#9297A2]">الموسم والسنة</dt>
                  <dd className="mt-0.5 font-semibold text-[#101318] dark:text-[#FFFFFF]">
                    {seasonLabelAr}
                  </dd>
                </div>
                {productionStatusLabel && (
                  <div>
                    <dt className="text-[#646B7A] dark:text-[#9297A2]">حالة الإنتاج</dt>
                    <dd className="mt-0.5 font-semibold text-[#101318] dark:text-[#FFFFFF]">
                      {productionStatusLabel}
                    </dd>
                  </div>
                )}
                {sourceMaterialLabel && (
                  <div>
                    <dt className="text-[#646B7A] dark:text-[#9297A2]">المصدر الأصلي</dt>
                    <dd className="mt-0.5 font-semibold text-[#101318] dark:text-[#FFFFFF]">
                      {sourceMaterialLabel}
                    </dd>
                  </div>
                )}
              </dl>
            </div>

            {/* Group 2: معلومات العرض */}
            <div className="rounded-xl border border-[#101318]/10 bg-[#F5F6F8] p-4 dark:border-white/[0.08] dark:bg-[#252A35] space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-[#9A721E] dark:text-[#D4AF37]">
                <Calendar className="h-4 w-4 shrink-0" />
                <span>معلومات العرض</span>
              </div>

              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <dt className="text-[#646B7A] dark:text-[#9297A2]">تاريخ بداية العرض</dt>
                  <dd className="mt-0.5 font-semibold text-[#101318] dark:text-[#FFFFFF]">
                    {releaseMeta.dateText}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#646B7A] dark:text-[#9297A2]">حالة موعد العرض</dt>
                  <dd
                    className={`mt-0.5 font-bold ${
                      releaseMeta.statusKind === 'official'
                        ? 'text-emerald-700 dark:text-[#F2D27A]'
                        : releaseMeta.statusKind === 'estimated'
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-[#646B7A] dark:text-[#9297A2]'
                    }`}
                  >
                    {releaseMeta.statusLabel}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#646B7A] dark:text-[#9297A2]">يوم العرض</dt>
                  <dd className="mt-0.5 font-semibold text-[#101318] dark:text-[#FFFFFF]">
                    {anime.weekday !== 'tba' ? weekdayLabel : 'غير محدد بعد'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#646B7A] dark:text-[#9297A2]">عدد الحلقات المعلن</dt>
                  <dd className="mt-0.5 inline-flex items-center gap-1 font-mono-nums font-semibold text-[#101318] dark:text-[#FFFFFF]">
                    <Tv className="h-3.5 w-3.5 text-[#9A721E] dark:text-[#D4AF37]" />
                    <span>{episodesText}</span>
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          {/* Genres */}
          {anime.genres.length > 0 && (
            <div className="space-y-2 border-t border-[#101318]/10 pt-4 dark:border-white/[0.08]">
              <p className="text-xs font-bold text-[#9A721E] dark:text-[#D4AF37]">
                التصنيفات
              </p>
              <p className="text-sm font-medium text-[#101318] dark:text-[#FFFFFF]">
                {anime.genres.map(translateGenre).join(' · ')}
              </p>
            </div>
          )}

          {/* Full Unclipped Synopsis */}
          <div className="space-y-2.5 border-t border-[#101318]/10 dark:border-white/[0.08] pt-5">
            <h4 className="font-display text-sm font-bold text-[#9A721E] dark:text-[#D4AF37]">
              نبذة القصة
            </h4>
            <p
              dir={anime.arabicSynopsis?.trim() ? 'rtl' : 'auto'}
              className="whitespace-pre-line text-sm sm:text-[15px] leading-[1.85] text-[#434956] dark:text-[#D4D2CD]"
            >
              {synopsis}
            </p>
          </div>

          {/* Official & External Links (Only when present in DB) */}
          {(safeOfficialUrl || validExternalLinks.length > 0) && (
            <div className="space-y-2.5 border-t border-[#101318]/10 pt-5 dark:border-white/[0.08]">
              <div className="flex items-center gap-2 text-xs font-bold text-[#9A721E] dark:text-[#D4AF37]">
                <Globe className="h-4 w-4" />
                <span>الروابط الرسمية</span>
              </div>
              <div className="flex flex-wrap gap-2.5">
                {safeOfficialUrl && (
                  <a
                    href={safeOfficialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-[#101318]/15 bg-[#F5F6F8] px-3.5 py-2 text-xs font-semibold text-[#101318] transition-colors hover:border-[#E60066] hover:text-[#E60066] dark:border-white/12 dark:bg-[#252A35] dark:text-[#FFFFFF] dark:hover:border-[#FF1A75] dark:hover:text-[#FF1A75]"
                  >
                    <span>الموقع الرسمي</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                {validExternalLinks.map((link, idx) => (
                  <a
                    key={`${link.url}-${idx}`}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-[#101318]/15 bg-[#F5F6F8] px-3.5 py-2 text-xs font-semibold text-[#101318] transition-colors hover:border-[#9A721E] hover:text-[#9A721E] dark:border-white/12 dark:bg-[#252A35] dark:text-[#FFFFFF] dark:hover:border-[#D4AF37] dark:hover:text-[#F2D27A]"
                  >
                    <span>{link.label}</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Related Anime in Season */}
          {relatedAnime.length > 0 && onSelectAnime && (
            <div className="space-y-3 border-t border-[#101318]/10 pt-5 dark:border-white/[0.08]">
              <h4 className="font-display text-sm font-bold text-[#9A721E] dark:text-[#D4AF37]">
                أعمال ذات صلة في نفس الموسم
              </h4>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {relatedAnime.slice(0, 3).map((rel) => {
                  const relTitle = getDisplayTitle(rel);
                  return (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => onSelectAnime(rel)}
                      className="flex items-center gap-3 rounded-xl border border-[#101318]/10 bg-[#F5F6F8] p-2.5 text-right transition-colors hover:border-[#E60066]/45 dark:border-white/[0.08] dark:bg-[#252A35] dark:hover:border-[#FF1A75]/50"
                    >
                      <div className="h-14 w-10 shrink-0 overflow-hidden rounded-lg bg-[#1E222B]">
                        {rel.coverImage && (
                          <img
                            src={rel.coverImage}
                            alt={relTitle.primary}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover object-top"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-display text-xs font-bold text-[#101318] dark:text-[#FFFFFF] line-clamp-2">
                          {relTitle.primary}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#646B7A] dark:text-[#9297A2] truncate">
                          {rel.studios[0] || formatSeasonOption(rel.season, rel.seasonYear).labelAr}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Prominent Action Button */}
          <div className="pt-2">
            <button
              type="button"
              onClick={() => onToggle(anime.id)}
              className={`flex w-full items-center justify-center gap-2 rounded-xl px-6 py-3.5 text-sm sm:text-base font-bold min-h-[48px] transition-all duration-150 ease-out active:scale-[0.98] ${
                selected
                  ? 'border border-[#E60066] bg-[#E60066]/10 text-[#E60066] hover:bg-[#E60066]/20 dark:bg-[#E60066]/15 dark:text-[#FF1A75] dark:hover:bg-[#E60066]/25'
                  : 'bg-[#E60066] text-white shadow-[inset_0_1px_0_0_rgba(255,255,255,0.22),0_12px_28px_-10px_rgba(230,0,102,0.7)] hover:bg-[#FF1A75]'
              }`}
            >
              {selected ? (
                <>
                  <Check className="h-5 w-5 stroke-[2.5]" />
                  <span>تمت الإضافة لقائمتي</span>
                </>
              ) : (
                <>
                  <Plus className="h-5 w-5 stroke-[2.5]" />
                  <span>أضف لقائمتي</span>
                </>
              )}
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
