import {
  ArrowDown,
  ArrowUp,
  Brain,
  CalendarClock,
  Check,
  Copy,
  Download,
  Eye,
  FolderArchive,
  Globe,
  Grid3X3,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  ListOrdered,
  Maximize2,
  Minimize2,
  Puzzle,
  Quote,
  RefreshCw,
  Scan,
  ScanSearch,
  Search,
  Shuffle,
  Smile,
  Sparkles,
  SplitSquareHorizontal,
  Trophy,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StudioPresetRecord } from '../../firebase/studioStore';
import type {
  AnimeItem,
  EmojiHintType,
  ExtraPuzzleGameKind,
  NewPuzzleGameKind,
  OddOneOutCriterion,
  QuickTriviaStyle,
  RankThreeMetric,
  SilhouetteCropMode,
} from '../../types/anime';
import { getDisplayTitle, normalizeSearchText } from '../../utils/animeFilter';
import {
  buildAutoRankThreeSet,
  buildCaptionForExtendedPuzzle,
  buildOddOneOutByCriterion,
  buildQuickTriviaQuestion,
  renderPairedExtendedPuzzleCanvases,
  renderPairedPuzzleCanvases,
  type ExtendedPuzzleGameConfig,
} from '../../utils/puzzlePostRenderer';
import {
  buildAutoClueBulletsForAnime,
  buildAutoTournamentWinners,
  buildAutoTriviaForAnime,
  buildSocialCaptionForPuzzle,
  DEFAULT_STUDIO_STYLE,
  pickSmartOddOneOutSet,
  redactTitleWordsFromSynopsis,
  SOCIAL_ASPECT_PRESETS,
  suggestEmojiCluesForAnime,
  type PairedPuzzleRenderResult,
  type PosterDistortionMode,
  type PuzzleRenderConfig,
  type PuzzleSlideRole,
  type PuzzleTemplateKind,
  type SocialAspectPreset,
  type StudioStyleConfig,
  type ThisOrThatMatchup,
  type TournamentBracketSize,
  type TriviaQuizMode,
} from '../../utils/socialStudioTypes';
import type { SeasonOption } from '../../utils/season';
import { createZipBlob, triggerBlobDownload } from '../../utils/zipBuilder';
import { StudioPresetsQueuePanel } from './StudioPresetsQueuePanel';
import { StudioStyleControls } from './StudioStyleControls';
import { useStudioAnimeCatalog } from './useStudioAnimeCatalog';

interface AdminPuzzleGameStudioProps {
  seasons: SeasonOption[];
  activeSeasonKey: string;
  customLogoUrl?: string | null;
  token: string | null;
  onToast: (type: 'success' | 'error', text: string) => void;
}

type StudioPuzzleTab = PuzzleTemplateKind | NewPuzzleGameKind | ExtraPuzzleGameKind;

function isExtendedPuzzleTab(
  tab: StudioPuzzleTab
): tab is NewPuzzleGameKind | ExtraPuzzleGameKind {
  return (
    tab === 'silhouette_crop' ||
    tab === 'emoji_riddle' ||
    tab === 'odd_one_out_grid' ||
    tab === 'quick_trivia' ||
    tab === 'rank_three'
  );
}

const RANK_METRIC_OPTIONS: Array<{ id: RankThreeMetric; label: string }> = [
  { id: 'score', label: 'التقييم' },
  { id: 'popularity', label: 'الشعبية' },
  { id: 'year', label: 'السنة' },
  { id: 'custom', label: 'مخصص' },
];

const PUZZLE_TABS: Array<{ id: StudioPuzzleTab; label: string; Icon: typeof Puzzle }> = [
  { id: 'poster_guess', label: 'تخمين البوستر', Icon: ImageIcon },
  { id: 'silhouette_crop', label: 'الظل / القص المكبّر', Icon: ScanSearch },
  { id: 'emoji_riddle', label: 'خمن من الإيموجي', Icon: Smile },
  { id: 'clue_riddle', label: 'لغز الرموز والقصة', Icon: HelpCircle },
  { id: 'rank_three', label: 'ترتيب 3 أنميات', Icon: ListOrdered },
  { id: 'odd_one_out_grid', label: 'اكتشف الدخيل', Icon: Search },
  { id: 'odd_one_out', label: 'استخرج المختلف', Icon: Puzzle },
  { id: 'quick_trivia', label: 'كويز سريع / اقتباس', Icon: Quote },
  { id: 'trivia_quiz', label: 'كويز صح/خطأ واختيارات', Icon: Brain },
  { id: 'bingo_3x3', label: 'لوحة بينجو 3×3', Icon: Grid3X3 },
  { id: 'this_or_that', label: 'هذا أو ذاك', Icon: SplitSquareHorizontal },
  { id: 'tournament_bracket', label: 'بطولة خروج المغلوب', Icon: Trophy },
];

const SILHOUETTE_CROP_MODES: Array<{ id: SilhouetteCropMode; label: string }> = [
  { id: 'silhouette', label: 'ظل غامض' },
  { id: 'crop_zoom', label: 'قص مكبّر (Zoom)' },
  { id: 'blur_shadow', label: 'تعتيم وضبابية' },
];

const EMOJI_HINT_TYPES: Array<{ id: EmojiHintType; label: string }> = [
  { id: 'none', label: 'بدون تلميح' },
  { id: 'year', label: 'السنة' },
  { id: 'studio', label: 'الاستوديو' },
  { id: 'genre', label: 'التصنيف' },
  { id: 'custom', label: 'تلميح مخصص' },
];

const ODD_CRITERION_OPTIONS: Array<{ id: OddOneOutCriterion; label: string }> = [
  { id: 'studio', label: 'نفس الاستوديو' },
  { id: 'genre', label: 'نفس التصنيف' },
  { id: 'year', label: 'نفس السنة' },
];

const DISTORTION_MODES: Array<{ id: PosterDistortionMode; label: string }> = [
  { id: 'blur', label: 'تمويه ضبابي' },
  { id: 'zoom_crop', label: 'تكبير جزء مقصوص' },
  { id: 'pixelate', label: 'مربعات بكسل' },
  { id: 'silhouette', label: 'ظل غامض' },
];

function triggerPngDownload(dataUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function AdminPuzzleGameStudio({
  seasons,
  activeSeasonKey,
  customLogoUrl,
  token,
  onToast,
}: AdminPuzzleGameStudioProps) {
  const handleCatalogError = useCallback(
    (msg: string) => onToast('error', msg),
    [onToast]
  );

  const {
    seasonMode,
    setSeasonMode,
    seasonKey,
    setSeasonKey,
    selectedSeason,
    items,
    itemMap,
    loading: loadingSeason,
    formatItemOptionLabel,
  } = useStudioAnimeCatalog({
    seasons,
    activeSeasonKey,
    token,
    onError: handleCatalogError,
  });

  const [puzzleTab, setPuzzleTab] = useState<StudioPuzzleTab>('poster_guess');
  const [aspect, setAspect] = useState<SocialAspectPreset>('portrait_4x5');
  const [style, setStyle] = useState<StudioStyleConfig>({ ...DEFAULT_STUDIO_STYLE });
  const [socialHandle, setSocialHandle] = useState('@OtakuFlQma');
  const [activeSlideRole, setActiveSlideRole] = useState<PuzzleSlideRole>('question');
  const [searchTerm, setSearchTerm] = useState('');
  const [focusMode, setFocusMode] = useState(false);
  const [showSafeZones, setShowSafeZones] = useState(false);
  const quickEnqueueRef = useRef<(() => Promise<void>) | null>(null);

  // Poster Guess state
  const [targetAnimeId, setTargetAnimeId] = useState<number | null>(null);
  const [distortionMode, setDistortionMode] = useState<PosterDistortionMode>('blur');
  const [intensity, setIntensity] = useState(65);
  const [cropAnchorX, setCropAnchorX] = useState(0.5);
  const [cropAnchorY, setCropAnchorY] = useState(0.35);
  const [difficultyLabel, setDifficultyLabel] = useState('متوسط');
  const [posterPrompt, setPosterPrompt] = useState('هل يمكنك تخمين اسم هذا الأنمي؟');
  const [showHintsOnQuestion, setShowHintsOnQuestion] = useState(true);

  // Clue Riddle state
  const [emojiInput, setEmojiInput] = useState('⚔️ 🔥 🪄 📺');
  const [clueBulletsInput, setClueBulletsInput] = useState('');
  const [redactedSynopsisInput, setRedactedSynopsisInput] = useState('');
  const [riddlePrompt, setRiddlePrompt] = useState('خمن الأنمي من الرموز والتلميحات!');

  // Odd One Out state
  const [oddIds, setOddIds] = useState<[number, number, number, number] | null>(null);
  const [oddIndex, setOddIndex] = useState<0 | 1 | 2 | 3>(3);
  const [oddPrompt, setOddPrompt] = useState('استخرج الأنمي المختلف بين الأربعة!');
  const [oddHint, setOddHint] = useState('التلميح: قارن الاستوديو أو التصنيف!');
  const [oddReason, setOddReason] = useState('');
  const [oddShowTitles, setOddShowTitles] = useState(true);

  // 3x3 Bingo state
  const [bingoIds, setBingoIds] = useState<number[]>([]);
  const [bingoTitle, setBingoTitle] = useState('احفظ 3 أعمال والباقي يُحذف!');
  const [bingoSubtitle, setBingoSubtitle] = useState('اكتب أرقام اختياراتك في التعليقات 👇');
  const [bingoShowTitles, setBingoShowTitles] = useState(true);
  const [bingoShowNumbers, setBingoShowNumbers] = useState(true);
  const [bingoPicks, setBingoPicks] = useState<number[]>([0, 4, 8]);

  // This or That state
  const [matchupIds, setMatchupIds] = useState<Array<{ a: number; b: number; pick: 'A' | 'B' | null }>>([]);
  const [totTitle, setTotTitle] = useState('تحدي: هذا أو ذاك؟');
  const [totSubtitle, setTotSubtitle] = useState('اختر أنميك المفضل في كل جولة!');

  // Tournament Bracket state
  const [bracketSize, setBracketSize] = useState<TournamentBracketSize>(8);
  const [bracketIds, setBracketIds] = useState<number[]>([]);
  const [round1Winners, setRound1Winners] = useState<number[]>([0, 2, 4, 6]);
  const [round2Winners, setRound2Winners] = useState<number[]>([0, 4]);
  const [round3Winners, setRound3Winners] = useState<number[]>([]);
  const [championSlot, setChampionSlot] = useState<number>(0);
  const [bracketTitle, setBracketTitle] = useState('بطولة أنميات الموسم الكبرى');
  const [bracketSubtitle, setBracketSubtitle] = useState('من يتأهل للنهائي ويفوز باللقب؟');

  // Trivia Quiz state
  const [triviaMode, setTriviaMode] = useState<TriviaQuizMode>('mcq');
  const [triviaAnimeId, setTriviaAnimeId] = useState<number | null>(null);
  const [triviaShowPoster, setTriviaShowPoster] = useState(false);
  const [triviaQuestion, setTriviaQuestion] = useState('ما هو الاستوديو المسؤول عن إنتاج هذا الأنمي؟');
  const [triviaOptions, setTriviaOptions] = useState<string[]>([
    'MAPPA',
    'Ufotable',
    'Madhouse',
    'Wit Studio',
  ]);
  const [triviaCorrectIdx, setTriviaCorrectIdx] = useState(0);
  const [triviaExplanation, setTriviaExplanation] = useState('إجابة موثّقة من قاعدة بيانات الأنمي.');

  // New Game 1: Silhouette / Crop Zoom state
  const [silMode, setSilMode] = useState<SilhouetteCropMode>('silhouette');
  const [silPrompt, setSilPrompt] = useState('هل يمكنك التعرف على الأنمي من الظل أو اللقطة؟');
  const [silShowHint, setSilShowHint] = useState(true);
  const [silHintText, setSilHintText] = useState('');

  // New Game 2: Emoji Riddle state
  const [emRiddleEmojis, setEmRiddleEmojis] = useState('⚔️ 🔥 🛡️ 👑');
  const [emHintType, setEmHintType] = useState<EmojiHintType>('studio');
  const [emCustomHint, setEmCustomHint] = useState('');
  const [emPrompt, setEmPrompt] = useState('ما هو الأنمي الذي تصفه هذه الإيموجي؟');

  // New Game 3: Odd One Out Detective Grid state
  const [oddCrit, setOddCrit] = useState<OddOneOutCriterion>('studio');
  const [oddGridIds, setOddGridIds] = useState<[number, number, number, number] | null>(null);
  const [oddGridIndex, setOddGridIndex] = useState<0 | 1 | 2 | 3>(0);
  const [oddGridSharedLabel, setOddGridSharedLabel] = useState('');
  const [oddGridPrompt, setOddGridPrompt] = useState('اكتشف الدخيل! أي أنمي مختلف عن البقية؟');
  const [oddGridReason, setOddGridReason] = useState('');
  const [oddGridShowTitles, setOddGridShowTitles] = useState(true);

  // New Game 4: Quick Trivia / Quote Quiz state
  const [qtStyle, setQtStyle] = useState<QuickTriviaStyle>('trivia');
  const [qtAnimeId, setQtAnimeId] = useState<number | null>(null);
  const [qtShowPoster, setQtShowPoster] = useState(false);
  const [qtQuestion, setQtQuestion] = useState('ما الاستوديو المسؤول عن إنتاج هذا الأنمي؟');
  const [qtQuoteSpeaker, setQtQuoteSpeaker] = useState('');
  const [qtOptions, setQtOptions] = useState<[string, string, string, string]>([
    'MAPPA',
    'Ufotable',
    'Madhouse',
    'Wit Studio',
  ]);
  const [qtCorrectIdx, setQtCorrectIdx] = useState<0 | 1 | 2 | 3>(0);
  const [qtExplanation, setQtExplanation] = useState('');

  // Extra Game: Rank 3 Anime state
  const [rtMetric, setRtMetric] = useState<RankThreeMetric>('score');
  const [rtIds, setRtIds] = useState<[number, number, number] | null>(null);
  const [rtOrder, setRtOrder] = useState<[number, number, number]>([0, 1, 2]);
  const [rtPrompt, setRtPrompt] = useState('رتّب الأنميات الثلاثة من الأعلى تقييمًا إلى الأقل!');
  const [rtNote, setRtNote] = useState('');
  const [rtShowMetric, setRtShowMetric] = useState(true);
  const [rtShowTitles, setRtShowTitles] = useState(true);

  // Preview output
  const [rendering, setRendering] = useState(false);
  const [zipExporting, setZipExporting] = useState(false);
  const [renderedPair, setRenderedPair] = useState<PairedPuzzleRenderResult | null>(null);
  const [copiedCaption, setCopiedCaption] = useState(false);

  const activeSeasonLabelAr =
    seasonMode === 'all' ? 'مختارات كل المواسم' : selectedSeason?.labelAr || seasonKey;

  const applyClueDefaultsForAnime = useCallback((anime: AnimeItem) => {
    setEmojiInput(suggestEmojiCluesForAnime(anime).join(' '));
    setClueBulletsInput(buildAutoClueBulletsForAnime(anime).join('\n'));
    setRedactedSynopsisInput(redactTitleWordsFromSynopsis(anime.arabicSynopsis, anime));
  }, []);

  const applySmartOddOneOut = useCallback((pool: AnimeItem[]) => {
    const suggestion = pickSmartOddOneOutSet(pool);
    if (!suggestion) return;
    setOddIds(suggestion.items.map((x) => x.id) as [number, number, number, number]);
    setOddIndex(suggestion.oddIndex);
    setOddHint(suggestion.hintText);
    setOddReason(suggestion.answerReason);
  }, []);

  const applySmartTriviaForAnime = useCallback(
    (anime: AnimeItem, mode: TriviaQuizMode, pool: AnimeItem[]) => {
      const suggestion = buildAutoTriviaForAnime(anime, mode, pool);
      setTriviaQuestion(suggestion.question);
      setTriviaOptions(suggestion.options);
      setTriviaCorrectIdx(suggestion.correctIndex);
      setTriviaExplanation(suggestion.explanation);
    },
    []
  );

  const setupTournamentFromPool = useCallback(
    (pool: AnimeItem[], size: TournamentBracketSize, shuffle = false) => {
      if (pool.length === 0) return;
      const source = shuffle
        ? [...pool.slice(0, 48)].sort(() => Math.random() - 0.5)
        : pool;
      const picked: AnimeItem[] = [];
      for (let i = 0; i < size; i++) {
        picked.push(source[i % source.length]);
      }
      setBracketIds(picked.map((p) => p.id));
      const winners = buildAutoTournamentWinners(picked, size);
      setRound1Winners(winners.round1Winners);
      setRound2Winners(winners.round2Winners);
      setRound3Winners(winners.round3Winners);
      setChampionSlot(winners.championSlot);
    },
    []
  );

  const applySmartOddGrid = useCallback((pool: AnimeItem[], crit: OddOneOutCriterion) => {
    const res = buildOddOneOutByCriterion(pool, crit);
    if (!res) return;
    setOddGridIds(res.items.map((x) => x.id) as [number, number, number, number]);
    setOddGridIndex(res.oddIndex);
    setOddGridSharedLabel(res.sharedValueLabel);
    setOddGridPrompt(res.promptQuestion);
    setOddGridReason(res.answerReason);
  }, []);

  const applySmartQuickTrivia = useCallback(
    (anime: AnimeItem, qStyle: QuickTriviaStyle, pool: AnimeItem[]) => {
      const res = buildQuickTriviaQuestion(anime, qStyle, pool);
      setQtQuestion(res.question);
      setQtQuoteSpeaker(res.quoteSpeaker);
      setQtOptions(res.options);
      setQtCorrectIdx(res.correctIndex);
      setQtExplanation(res.explanation);
    },
    []
  );

  const applySmartRankThree = useCallback((pool: AnimeItem[], metric: RankThreeMetric) => {
    const res = buildAutoRankThreeSet(pool, metric);
    if (!res) return;
    setRtIds(res.items.map((x) => x.id) as [number, number, number]);
    setRtOrder(res.correctOrder);
    setRtPrompt(res.promptQuestion);
    setRtNote(res.answerNote);
  }, []);

  useEffect(() => {
    if (items.length === 0) return;
    const first = items[0];
    setTargetAnimeId((prev) => (prev && itemMap.has(prev) ? prev : first.id));
    setTriviaAnimeId((prev) => (prev && itemMap.has(prev) ? prev : first.id));
    setQtAnimeId((prev) => (prev && itemMap.has(prev) ? prev : first.id));
    applyClueDefaultsForAnime(first);
    setEmRiddleEmojis(suggestEmojiCluesForAnime(first).slice(0, 5).join(' '));
    applySmartOddOneOut(items);
    applySmartOddGrid(items, oddCrit);
    applySmartRankThree(items, rtMetric);
    applySmartTriviaForAnime(first, triviaMode, items);
    applySmartQuickTrivia(first, qtStyle, items);
    setBingoIds((prev) => {
      const valid = prev.filter((id) => itemMap.has(id));
      return valid.length === 9 ? valid : items.slice(0, 9).map((i) => i.id);
    });
    setMatchupIds((prev) => {
      const valid = prev.filter((m) => itemMap.has(m.a) && itemMap.has(m.b));
      if (valid.length > 0) return valid;
      const pairs: Array<{ a: number; b: number; pick: 'A' | 'B' | null }> = [];
      for (let i = 0; i < Math.min(4, Math.floor(items.length / 2)); i++) {
        pairs.push({ a: items[i * 2].id, b: items[i * 2 + 1].id, pick: 'A' });
      }
      return pairs;
    });
    setupTournamentFromPool(items, bracketSize, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, itemMap]);

  const targetAnime = useMemo(
    () => (targetAnimeId ? itemMap.get(targetAnimeId) ?? items[0] : items[0]) ?? null,
    [targetAnimeId, itemMap, items]
  );

  const triviaAnime = useMemo(
    () => (triviaAnimeId ? itemMap.get(triviaAnimeId) ?? items[0] : items[0]) ?? null,
    [triviaAnimeId, itemMap, items]
  );

  const qtAnime = useMemo(
    () => (qtAnimeId ? itemMap.get(qtAnimeId) ?? items[0] : items[0]) ?? null,
    [qtAnimeId, itemMap, items]
  );

  const filteredSearchItems = useMemo(() => {
    const q = normalizeSearchText(searchTerm);
    if (!q) return items.slice(0, 32);
    return items
      .filter((item) =>
        normalizeSearchText(
          `${item.arabicTitle || ''} ${item.title.english || ''} ${item.title.romaji || ''} ${item.studios.join(' ')}`
        ).includes(q)
      )
      .slice(0, 32);
  }, [items, searchTerm]);

  const bracketItems = useMemo(() => {
    if (items.length === 0) return [];
    const list: AnimeItem[] = [];
    for (let i = 0; i < bracketSize; i++) {
      const id = bracketIds[i];
      const found = (id ? itemMap.get(id) : undefined) ?? items[i % items.length];
      if (found) list.push(found);
    }
    return list;
  }, [bracketIds, bracketSize, itemMap, items]);

  const buildPuzzleConfig = useCallback(
    (targetAspect: SocialAspectPreset): PuzzleRenderConfig | null => {
      const brand = {
        customLogoUrl,
        socialHandle,
        socialPlatforms: ['Facebook', 'Instagram', 'Threads'],
      };

      if (puzzleTab === 'poster_guess') {
        if (!targetAnime) return null;
        return {
          kind: 'poster_guess',
          anime: targetAnime,
          distortionMode,
          intensity,
          cropAnchorX,
          cropAnchorY,
          difficultyLabel,
          promptQuestion: posterPrompt,
          hintLines: buildAutoClueBulletsForAnime(targetAnime),
          showHintsOnQuestion,
          seasonLabelAr: activeSeasonLabelAr,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (puzzleTab === 'clue_riddle') {
        if (!targetAnime) return null;
        const emojis = emojiInput
          .split(/\s+/)
          .map((e) => e.trim())
          .filter(Boolean)
          .slice(0, 6);
        const clueBullets = clueBulletsInput
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 3);
        return {
          kind: 'clue_riddle',
          anime: targetAnime,
          emojis,
          clueBullets,
          redactedSynopsis: redactedSynopsisInput,
          difficultyLabel,
          promptQuestion: riddlePrompt,
          seasonLabelAr: activeSeasonLabelAr,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (puzzleTab === 'odd_one_out') {
        if (!oddIds) return null;
        const resolved = oddIds.map((id) => itemMap.get(id)).filter((x): x is AnimeItem => Boolean(x));
        if (resolved.length < 4) return null;
        return {
          kind: 'odd_one_out',
          items: resolved.slice(0, 4) as [AnimeItem, AnimeItem, AnimeItem, AnimeItem],
          oddIndex,
          promptQuestion: oddPrompt,
          hintText: oddHint,
          answerReason: oddReason || 'تم اختيار هذا العمل كمختلف عن المجموعة.',
          showTitlesOnQuestion: oddShowTitles,
          seasonLabelAr: activeSeasonLabelAr,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (puzzleTab === 'bingo_3x3') {
        const resolved = bingoIds
          .map((id) => itemMap.get(id))
          .filter((x): x is AnimeItem => Boolean(x));
        if (resolved.length === 0) return null;
        return {
          kind: 'bingo_3x3',
          items: resolved.slice(0, 9),
          title: bingoTitle,
          subtitle: bingoSubtitle,
          showTitles: bingoShowTitles,
          showNumbers: bingoShowNumbers,
          highlightedIndices: bingoPicks,
          seasonLabelAr: activeSeasonLabelAr,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (puzzleTab === 'tournament_bracket') {
        if (bracketItems.length < bracketSize) return null;
        return {
          kind: 'tournament_bracket',
          size: bracketSize,
          items: bracketItems,
          round1Winners,
          round2Winners,
          round3Winners,
          championSlot,
          title: bracketTitle,
          subtitle: bracketSubtitle,
          seasonLabelAr: activeSeasonLabelAr,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (puzzleTab === 'trivia_quiz') {
        const normalizedOpts =
          triviaMode === 'true_false'
            ? [triviaOptions[0] || 'صح ✓', triviaOptions[1] || 'خطأ ✕']
            : triviaOptions.slice(0, 4);
        return {
          kind: 'trivia_quiz',
          mode: triviaMode,
          anime: triviaAnime,
          showPosterOnQuestion: triviaShowPoster,
          question: triviaQuestion,
          options: normalizedOpts,
          correctIndex: Math.min(triviaCorrectIdx, normalizedOpts.length - 1),
          explanation: triviaExplanation,
          difficultyLabel,
          seasonLabelAr: activeSeasonLabelAr,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      // this_or_that
      const matchups: ThisOrThatMatchup[] = matchupIds
        .map((m): ThisOrThatMatchup | null => {
          const animeA = itemMap.get(m.a);
          const animeB = itemMap.get(m.b);
          if (!animeA || !animeB) return null;
          return { animeA, animeB, creatorPick: m.pick };
        })
        .filter((x): x is ThisOrThatMatchup => x !== null);
      if (matchups.length === 0) return null;
      return {
        kind: 'this_or_that',
        matchups,
        title: totTitle,
        subtitle: totSubtitle,
        seasonLabelAr: activeSeasonLabelAr,
        aspect: targetAspect,
        theme: style.theme,
        style,
        brand,
      };
    },
    [
      customLogoUrl,
      socialHandle,
      puzzleTab,
      targetAnime,
      distortionMode,
      intensity,
      cropAnchorX,
      cropAnchorY,
      difficultyLabel,
      posterPrompt,
      showHintsOnQuestion,
      activeSeasonLabelAr,
      style,
      emojiInput,
      clueBulletsInput,
      redactedSynopsisInput,
      riddlePrompt,
      oddIds,
      itemMap,
      oddIndex,
      oddPrompt,
      oddHint,
      oddReason,
      oddShowTitles,
      bingoIds,
      bingoTitle,
      bingoSubtitle,
      bingoShowTitles,
      bingoShowNumbers,
      bingoPicks,
      bracketItems,
      bracketSize,
      round1Winners,
      round2Winners,
      round3Winners,
      championSlot,
      bracketTitle,
      bracketSubtitle,
      triviaMode,
      triviaAnime,
      triviaShowPoster,
      triviaQuestion,
      triviaOptions,
      triviaCorrectIdx,
      triviaExplanation,
      matchupIds,
      totTitle,
      totSubtitle,
    ]
  );

  const buildExtendedPuzzleConfig = useCallback(
    (targetAspect: SocialAspectPreset): ExtendedPuzzleGameConfig | null => {
      const brand = {
        customLogoUrl,
        socialHandle,
        socialPlatforms: ['Facebook', 'Instagram', 'Threads'],
      };

      if (puzzleTab === 'silhouette_crop') {
        if (!targetAnime) return null;
        return {
          kind: 'silhouette_crop',
          anime: targetAnime,
          mode: silMode,
          intensity,
          cropAnchorX,
          cropAnchorY,
          difficultyLabel,
          promptQuestion: silPrompt,
          showHintOnQuestion: silShowHint,
          hintText: silHintText,
          seasonLabelAr: activeSeasonLabelAr,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (puzzleTab === 'emoji_riddle') {
        if (!targetAnime) return null;
        const parsedEmojis = emRiddleEmojis
          .split(/\s+/)
          .map((e) => e.trim())
          .filter(Boolean)
          .slice(0, 5);
        return {
          kind: 'emoji_riddle',
          anime: targetAnime,
          emojis: parsedEmojis.length >= 3 ? parsedEmojis : ['⚔️', '🔥', '📺'],
          hintType: emHintType,
          customHint: emCustomHint,
          promptQuestion: emPrompt,
          difficultyLabel,
          seasonLabelAr: activeSeasonLabelAr,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (puzzleTab === 'odd_one_out_grid') {
        if (!oddGridIds) return null;
        const resolved = oddGridIds.map((id) => itemMap.get(id)).filter((x): x is AnimeItem => Boolean(x));
        if (resolved.length < 4) return null;
        return {
          kind: 'odd_one_out_grid',
          criterion: oddCrit,
          items: resolved.slice(0, 4) as [AnimeItem, AnimeItem, AnimeItem, AnimeItem],
          oddIndex: oddGridIndex,
          sharedValueLabel: oddGridSharedLabel,
          promptQuestion: oddGridPrompt,
          answerReason: oddGridReason || 'تم اختيار هذا العمل كدخيل عن المجموعة.',
          showTitlesOnQuestion: oddGridShowTitles,
          seasonLabelAr: activeSeasonLabelAr,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (puzzleTab === 'quick_trivia') {
        return {
          kind: 'quick_trivia',
          quizStyle: qtStyle,
          anime: qtAnime,
          question: qtQuestion,
          quoteSpeaker: qtQuoteSpeaker,
          options: qtOptions,
          correctIndex: qtCorrectIdx,
          explanation: qtExplanation,
          difficultyLabel,
          showPosterOnQuestion: qtShowPoster,
          seasonLabelAr: activeSeasonLabelAr,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (puzzleTab === 'rank_three') {
        if (!rtIds) return null;
        const resolved = rtIds.map((id) => itemMap.get(id)).filter((x): x is AnimeItem => Boolean(x));
        if (resolved.length < 3) return null;
        return {
          kind: 'rank_three',
          metric: rtMetric,
          items: resolved.slice(0, 3) as [AnimeItem, AnimeItem, AnimeItem],
          correctOrder: rtOrder,
          promptQuestion: rtPrompt,
          answerNote: rtNote,
          showMetricOnAnswer: rtShowMetric,
          showTitlesOnQuestion: rtShowTitles,
          seasonLabelAr: activeSeasonLabelAr,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      return null;
    },
    [
      customLogoUrl,
      socialHandle,
      puzzleTab,
      targetAnime,
      silMode,
      intensity,
      cropAnchorX,
      cropAnchorY,
      difficultyLabel,
      silPrompt,
      silShowHint,
      silHintText,
      activeSeasonLabelAr,
      style,
      emRiddleEmojis,
      emHintType,
      emCustomHint,
      emPrompt,
      oddGridIds,
      itemMap,
      oddCrit,
      oddGridIndex,
      oddGridSharedLabel,
      oddGridPrompt,
      oddGridReason,
      oddGridShowTitles,
      qtStyle,
      qtAnime,
      qtQuestion,
      qtQuoteSpeaker,
      qtOptions,
      qtCorrectIdx,
      qtExplanation,
      qtShowPoster,
      rtIds,
      rtMetric,
      rtOrder,
      rtPrompt,
      rtNote,
      rtShowMetric,
      rtShowTitles,
    ]
  );

  const handleGeneratePair = useCallback(async () => {
    setRendering(true);
    try {
      if (isExtendedPuzzleTab(puzzleTab)) {
        const extCfg = buildExtendedPuzzleConfig(aspect);
        if (!extCfg) return;
        const pair = await renderPairedExtendedPuzzleCanvases(extCfg);
        setRenderedPair(pair);
        return;
      }
      const cfg = buildPuzzleConfig(aspect);
      if (!cfg) return;
      const pair = await renderPairedPuzzleCanvases(cfg);
      setRenderedPair(pair);
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر توليد شرائح اللغز.');
    } finally {
      setRendering(false);
    }
  }, [aspect, puzzleTab, buildExtendedPuzzleConfig, buildPuzzleConfig, onToast]);

  useEffect(() => {
    if (loadingSeason || items.length === 0) return;
    const t = window.setTimeout(() => {
      void handleGeneratePair();
    }, 240);
    return () => window.clearTimeout(t);
  }, [loadingSeason, items.length, handleGeneratePair]);

  const captionText = useMemo(() => {
    if (isExtendedPuzzleTab(puzzleTab)) {
      const extCfg = buildExtendedPuzzleConfig(aspect);
      if (!extCfg) return '';
      return buildCaptionForExtendedPuzzle(extCfg, socialHandle);
    }
    const cfg = buildPuzzleConfig(aspect);
    if (!cfg) return '';
    return buildSocialCaptionForPuzzle(cfg, socialHandle);
  }, [puzzleTab, buildExtendedPuzzleConfig, buildPuzzleConfig, aspect, socialHandle]);

  const handleRandomTargetAnime = () => {
    if (items.length === 0) return;
    const pick = items[Math.floor(Math.random() * Math.min(items.length, 36))];
    setTargetAnimeId(pick.id);
    applyClueDefaultsForAnime(pick);
    setEmRiddleEmojis(suggestEmojiCluesForAnime(pick).slice(0, 5).join(' '));
  };

  const handleDownloadSlide = (role: PuzzleSlideRole) => {
    if (!renderedPair) return;
    const target = role === 'question' ? renderedPair.question : renderedPair.answer;
    triggerPngDownload(target.dataUrl, `otakuflqma-${puzzleTab}-${role}-${aspect}.png`);
    onToast('success', role === 'question' ? 'تم تنزيل شريحة السؤال.' : 'تم تنزيل شريحة الإجابة.');
  };

  const handleDownloadPairedZip = async () => {
    if (!renderedPair) return;
    setZipExporting(true);
    try {
      const zipBlob = await createZipBlob([
        { name: `1-question-${aspect}.png`, data: renderedPair.question.blob },
        { name: `2-answer-${aspect}.png`, data: renderedPair.answer.blob },
        ...(captionText ? [{ name: 'caption.txt', data: captionText }] : []),
      ]);
      triggerBlobDownload(zipBlob, `otakuflqma-${puzzleTab}-pair-${aspect}.zip`);
      onToast('success', 'تم تنزيل شريحتي السؤال والإجابة والنص في ملف ZIP.');
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر إنشاء ملف ZIP.');
    } finally {
      setZipExporting(false);
    }
  };

  const handleBatchExportAllAspects = async () => {
    setZipExporting(true);
    try {
      const presets: SocialAspectPreset[] = ['portrait_4x5', 'story_9x16', 'square_1x1'];
      const entries: Array<{ name: string; data: Blob | string }> = [];
      for (const p of presets) {
        if (isExtendedPuzzleTab(puzzleTab)) {
          const extCfg = buildExtendedPuzzleConfig(p);
          if (!extCfg) continue;
          const pair = await renderPairedExtendedPuzzleCanvases(extCfg);
          entries.push({ name: `${p}/1-question.png`, data: pair.question.blob });
          entries.push({ name: `${p}/2-answer.png`, data: pair.answer.blob });
        } else {
          const cfg = buildPuzzleConfig(p);
          if (!cfg) continue;
          const pair = await renderPairedPuzzleCanvases(cfg);
          entries.push({ name: `${p}/1-question.png`, data: pair.question.blob });
          entries.push({ name: `${p}/2-answer.png`, data: pair.answer.blob });
        }
      }
      if (captionText) entries.push({ name: 'caption.txt', data: captionText });
      if (entries.length === 0) return;

      const zipBlob = await createZipBlob(entries);
      triggerBlobDownload(zipBlob, `otakuflqma-${puzzleTab}-all-sizes.zip`);
      onToast('success', 'تم تصدير السؤال والإجابة لجميع المقاسات (4:5 + 9:16 + 1:1) في ملف ZIP.');
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تصدير المقاسات الثلاثة.');
    } finally {
      setZipExporting(false);
    }
  };

  const handleCopyCaption = async () => {
    if (!captionText) return;
    try {
      await navigator.clipboard.writeText(captionText);
      setCopiedCaption(true);
      setTimeout(() => setCopiedCaption(false), 2000);
    } catch {
      onToast('error', 'تعذر نسخ النص.');
    }
  };

  const toggleBingoPick = (index: number) => {
    setBingoPicks((prev) =>
      prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index].slice(0, 4)
    );
  };

  const randomizeBingo9 = () => {
    if (items.length === 0) return;
    const shuffled = [...items.slice(0, 32)].sort(() => Math.random() - 0.5);
    setBingoIds(shuffled.slice(0, 9).map((i) => i.id));
  };

  const randomizeMatchups = () => {
    if (items.length < 2) return;
    const shuffled = [...items.slice(0, 28)].sort(() => Math.random() - 0.5);
    const next: Array<{ a: number; b: number; pick: 'A' | 'B' | null }> = [];
    for (let i = 0; i < Math.min(4, Math.floor(shuffled.length / 2)); i++) {
      next.push({
        a: shuffled[i * 2].id,
        b: shuffled[i * 2 + 1].id,
        pick: Math.random() > 0.5 ? 'A' : 'B',
      });
    }
    setMatchupIds(next);
  };

  const selectR1Winner = (matchIdx: number, winningSlot: number) => {
    setRound1Winners((prev) => {
      const next = [...prev];
      next[matchIdx] = winningSlot;
      const r2Match = Math.floor(matchIdx / 2);
      setRound2Winners((prevR2) => {
        const nextR2 = [...prevR2];
        const slotA = next[r2Match * 2];
        const slotB = next[r2Match * 2 + 1];
        if (nextR2[r2Match] !== slotA && nextR2[r2Match] !== slotB) {
          nextR2[r2Match] = winningSlot;
        }
        return nextR2;
      });
      return next;
    });
  };

  const selectR2Winner = (matchIdx: number, winningSlot: number) => {
    setRound2Winners((prev) => {
      const next = [...prev];
      next[matchIdx] = winningSlot;
      if (bracketSize === 8) {
        if (championSlot !== next[0] && championSlot !== next[1]) {
          setChampionSlot(winningSlot);
        }
      } else {
        const r3Match = Math.floor(matchIdx / 2);
        setRound3Winners((prevR3) => {
          const nextR3 = [...prevR3];
          if (nextR3[r3Match] !== next[r3Match * 2] && nextR3[r3Match] !== next[r3Match * 2 + 1]) {
            nextR3[r3Match] = winningSlot;
          }
          return nextR3;
        });
      }
      return next;
    });
  };

  const selectR3Winner = (matchIdx: number, winningSlot: number) => {
    setRound3Winners((prev) => {
      const next = [...prev];
      next[matchIdx] = winningSlot;
      if (championSlot !== next[0] && championSlot !== next[1]) {
        setChampionSlot(winningSlot);
      }
      return next;
    });
  };

  const handleApplyPreset = (preset: StudioPresetRecord) => {
    setStyle({
      theme: preset.theme,
      accentHex: preset.accentHex,
      customBgStart: preset.customBgStart,
      customBgEnd: preset.customBgEnd,
      gradientAngle: preset.gradientAngle,
      customBgImageUrl: preset.customBgImageUrl,
      overlayOpacity: preset.overlayOpacity,
      fontPreset: preset.fontPreset,
      cardRadius: preset.cardRadius,
      showLogo: preset.showLogo,
      logoPosition: preset.logoPosition,
      showFooter: preset.showFooter,
    });
    setAspect(preset.defaultAspect);
    if (preset.socialHandle) setSocialHandle(preset.socialHandle);
    onToast('success', `تم تطبيق تنسيق "${preset.name}".`);
  };

  const { suggestedQueueTitle, queueAnimeTitles, compactConfigJson } = useMemo(() => {
    let title = 'لغز OtakuFlQma';
    let picked: AnimeItem[] = [];
    if ((puzzleTab === 'poster_guess' || puzzleTab === 'clue_riddle' || puzzleTab === 'silhouette_crop' || puzzleTab === 'emoji_riddle') && targetAnime) {
      const label =
        puzzleTab === 'poster_guess'
          ? 'تخمين بوستر'
          : puzzleTab === 'silhouette_crop'
            ? 'الظل / القص'
            : puzzleTab === 'emoji_riddle'
              ? 'لغز إيموجي'
              : 'لغز رموز';
      title = `${label}: ${getDisplayTitle(targetAnime).primary}`;
      picked = [targetAnime];
    } else if (puzzleTab === 'rank_three' && rtIds) {
      title = rtPrompt.slice(0, 90);
      picked = rtIds.map((id) => itemMap.get(id)).filter((x): x is AnimeItem => Boolean(x));
    } else if (puzzleTab === 'odd_one_out_grid' && oddGridIds) {
      title = oddGridPrompt;
      picked = oddGridIds.map((id) => itemMap.get(id)).filter((x): x is AnimeItem => Boolean(x));
    } else if (puzzleTab === 'odd_one_out' && oddIds) {
      title = oddPrompt;
      picked = oddIds.map((id) => itemMap.get(id)).filter((x): x is AnimeItem => Boolean(x));
    } else if (puzzleTab === 'bingo_3x3') {
      title = bingoTitle;
      picked = bingoIds.map((id) => itemMap.get(id)).filter((x): x is AnimeItem => Boolean(x));
    } else if (puzzleTab === 'tournament_bracket') {
      title = `${bracketTitle} (${bracketSize})`;
      picked = bracketItems;
    } else if (puzzleTab === 'quick_trivia') {
      title = qtQuestion.slice(0, 90);
      picked = qtAnime ? [qtAnime] : [];
    } else if (puzzleTab === 'trivia_quiz') {
      title = triviaQuestion.slice(0, 90);
      picked = triviaAnime ? [triviaAnime] : [];
    } else {
      title = totTitle;
      picked = matchupIds
        .flatMap((m) => [itemMap.get(m.a), itemMap.get(m.b)])
        .filter((x): x is AnimeItem => Boolean(x));
    }

    const configSummary = {
      puzzleTab,
      aspect,
      seasonMode,
      seasonKey: seasonMode === 'all' ? 'ALL_SEASONS' : seasonKey,
      theme: style.theme,
      animeIds: picked.map((p) => p.id).slice(0, 16),
    };

    return {
      suggestedQueueTitle: title,
      queueAnimeTitles: picked.slice(0, 10).map((a) => getDisplayTitle(a).primary),
      compactConfigJson: JSON.stringify(configSummary),
    };
  }, [
    puzzleTab,
    targetAnime,
    rtIds,
    rtPrompt,
    oddGridIds,
    oddGridPrompt,
    oddIds,
    oddPrompt,
    itemMap,
    bingoTitle,
    bingoIds,
    bracketTitle,
    bracketSize,
    bracketItems,
    qtQuestion,
    qtAnime,
    triviaQuestion,
    triviaAnime,
    totTitle,
    matchupIds,
    aspect,
    seasonMode,
    seasonKey,
    style.theme,
  ]);

  const activePreviewUrl =
    renderedPair && (activeSlideRole === 'question' ? renderedPair.question.dataUrl : renderedPair.answer.dataUrl);

  return (
    <div className="min-w-0 space-y-6 pb-24 md:pb-0">
      {/* Header & Game Tabs */}
      <div className="flex flex-col gap-4 border-b border-[#101318]/10 pb-5 dark:border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-extrabold text-[#101318] dark:text-white">
              صانع ألعاب وألغاز الأنمي (السؤال + الإجابة)
            </h1>
            <p className="mt-1 text-xs text-[#4B5563] dark:text-[#BEBBB5]">
              ألغاز وتحديات بوستر، رموز، شجرة بطولة 8/16، وكويز صح/خطأ مع توليد مزدوج وتصدير ZIP وحفظ الطابور.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-[#101318]/15 bg-[#EBEEF3] p-0.5 dark:border-white/15 dark:bg-[#181B22]">
              <button
                type="button"
                onClick={() => setSeasonMode('single')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  seasonMode === 'single'
                    ? 'bg-white text-[#101318] shadow-sm dark:bg-[#E60066] dark:text-white'
                    : 'text-[#4B5563] dark:text-[#BEBBB5]'
                }`}
              >
                موسم محدد
              </button>
              <button
                type="button"
                onClick={() => setSeasonMode('all')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  seasonMode === 'all'
                    ? 'bg-white text-[#101318] shadow-sm dark:bg-[#E60066] dark:text-white'
                    : 'text-[#4B5563] dark:text-[#BEBBB5]'
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                <span>كل المواسم</span>
              </button>
            </div>

            {seasonMode === 'single' && (
              <select
                value={seasonKey}
                onChange={(e) => setSeasonKey(e.target.value)}
                aria-label="اختيار الموسم"
                className="rounded-lg border border-[#101318]/15 bg-white px-3 py-2 text-xs font-bold text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#181B22] dark:text-white"
              >
                {seasons.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.labelAr} ({s.labelEn})
                  </option>
                ))}
              </select>
            )}

            <span className="font-mono-nums rounded-lg border border-[#101318]/12 bg-white px-2.5 py-2 text-[11px] font-bold text-[#4B5563] dark:border-white/12 dark:bg-[#181B22] dark:text-[#BEBBB5]">
              {items.length} أنمي
            </span>
          </div>
        </div>

        <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto overscroll-x-contain rounded-xl bg-[#EBEEF3] p-1.5 md:flex-wrap dark:bg-[#181B22]">
          {PUZZLE_TABS.map(({ id, label, Icon }) => {
            const active = puzzleTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setPuzzleTab(id)}
                className={`inline-flex min-h-[42px] md:min-h-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#E60066] text-white shadow-sm'
                    : 'text-[#434956] hover:bg-white/70 hover:text-[#101318] dark:text-[#BEBBB5] dark:hover:bg-white/[0.06] dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 xl:grid-cols-12 items-start">
        {/* Controls Column */}
        <div
          className={
            focusMode
              ? 'hidden'
              : 'order-2 xl:order-1 xl:col-span-5 min-w-0 space-y-5 rounded-2xl border border-[#101318]/10 bg-white p-3.5 sm:p-5 dark:border-white/10 dark:bg-[#181B22]'
          }
        >
          <StudioStyleControls
            aspect={aspect}
            onAspectChange={setAspect}
            style={style}
            onStyleChange={setStyle}
            socialHandle={socialHandle}
            onSocialHandleChange={setSocialHandle}
            onError={(msg) => onToast('error', msg)}
            contentSlot={
              <div className="space-y-4">
          {/* New Game 1: Silhouette / Crop Zoom */}
          {puzzleTab === 'silhouette_crop' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold">الأنمي المطلوب تخمينه</label>
                <button
                  type="button"
                  onClick={handleRandomTargetAnime}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Shuffle className="h-3 w-3" />
                  <span>اختيار عشوائي</span>
                </button>
              </div>
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ابحث عن أنمي..."
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318]"
              />
              <select
                value={targetAnime?.id ?? ''}
                onChange={(e) => setTargetAnimeId(Number(e.target.value))}
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold dark:border-white/15 dark:bg-[#101318]"
              >
                {filteredSearchItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {formatItemOptionLabel(item)}
                  </option>
                ))}
              </select>

              <div>
                <label className="mb-1.5 block text-xs font-bold">نوع الإخفاء</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {SILHOUETTE_CROP_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSilMode(m.id)}
                      className={`min-h-[40px] rounded-lg border px-2 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
                        silMode === m.id
                          ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                          : 'border-[#101318]/12 dark:border-white/12'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold">
                  شدة الظل / قوة التقريب ({intensity}%)
                </label>
                <input
                  type="range"
                  min={20}
                  max={95}
                  value={intensity}
                  onChange={(e) => setIntensity(Number(e.target.value))}
                  className="w-full accent-[#E60066]"
                />
              </div>

              {silMode === 'crop_zoom' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold">نقطة القص أفقياً</label>
                    <input
                      type="range"
                      min={0.15}
                      max={0.85}
                      step={0.05}
                      value={cropAnchorX}
                      onChange={(e) => setCropAnchorX(Number(e.target.value))}
                      className="w-full accent-[#D4AF37]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold">نقطة القص عمودياً</label>
                    <input
                      type="range"
                      min={0.15}
                      max={0.85}
                      step={0.05}
                      value={cropAnchorY}
                      onChange={(e) => setCropAnchorY(Number(e.target.value))}
                      className="w-full accent-[#D4AF37]"
                    />
                  </div>
                </div>
              )}

              <input
                type="text"
                value={silPrompt}
                onChange={(e) => setSilPrompt(e.target.value)}
                placeholder="سؤال التحدي"
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={difficultyLabel}
                  onChange={(e) => setDifficultyLabel(e.target.value)}
                  className="rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                >
                  <option value="سهل">سهل</option>
                  <option value="متوسط">متوسط</option>
                  <option value="صعب">صعب</option>
                  <option value="للمحترفين">للمحترفين</option>
                </select>
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input type="checkbox" checked={silShowHint} onChange={(e) => setSilShowHint(e.target.checked)} />
                  <span>إظهار تلميح بالسؤال</span>
                </label>
              </div>

              {silShowHint && (
                <input
                  type="text"
                  value={silHintText}
                  onChange={(e) => setSilHintText(e.target.value)}
                  placeholder="تلميح اختياري (يولّد تلقائياً عند الترك فارغاً)"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
              )}
            </div>
          )}

          {/* New Game 2: Emoji Riddle (3–5 Emojis + Optional Hint) */}
          {puzzleTab === 'emoji_riddle' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold">اختر الأنمي</label>
                <button
                  type="button"
                  onClick={handleRandomTargetAnime}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Shuffle className="h-3 w-3" />
                  <span>اختيار عشوائي</span>
                </button>
              </div>
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ابحث عن أنمي..."
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318]"
              />
              <select
                value={targetAnime?.id ?? ''}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setTargetAnimeId(id);
                  const found = itemMap.get(id);
                  if (found) setEmRiddleEmojis(suggestEmojiCluesForAnime(found).slice(0, 5).join(' '));
                }}
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold dark:border-white/15 dark:bg-[#101318]"
              >
                {filteredSearchItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {formatItemOptionLabel(item)}
                  </option>
                ))}
              </select>

              <div>
                <label className="mb-1 block text-xs font-bold">إيموجي القصة (3 إلى 5 رموز مفصولة بمسافة)</label>
                <input
                  type="text"
                  value={emRiddleEmojis}
                  onChange={(e) => setEmRiddleEmojis(e.target.value)}
                  placeholder="⚔️ 🔥 🛡️ 👑"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-lg dark:border-white/15 dark:bg-[#101318]"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold">التلميح الاختياري</label>
                <div className="flex flex-wrap gap-1.5">
                  {EMOJI_HINT_TYPES.map((ht) => (
                    <button
                      key={ht.id}
                      type="button"
                      onClick={() => setEmHintType(ht.id)}
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                        emHintType === ht.id
                          ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#9A721E] dark:text-[#F2D27A]'
                          : 'border-[#101318]/12 dark:border-white/12'
                      }`}
                    >
                      {ht.label}
                    </button>
                  ))}
                </div>
              </div>

              {emHintType === 'custom' && (
                <input
                  type="text"
                  value={emCustomHint}
                  onChange={(e) => setEmCustomHint(e.target.value)}
                  placeholder="اكتب التلميح المخصص..."
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
              )}

              <input
                type="text"
                value={emPrompt}
                onChange={(e) => setEmPrompt(e.target.value)}
                placeholder="عنوان السؤال"
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />
            </div>
          )}

          {/* New Game 3: Odd One Out Detective Grid (Studio / Genre / Year) */}
          {puzzleTab === 'odd_one_out_grid' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold">معيار التجميع (3 متشابهين + 1 دخيل)</span>
                <button
                  type="button"
                  onClick={() => applySmartOddGrid(items, oddCrit)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>توليد ذكي</span>
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {ODD_CRITERION_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setOddCrit(opt.id);
                      applySmartOddGrid(items, opt.id);
                    }}
                    className={`min-h-[40px] rounded-lg border px-2 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
                      oddCrit === opt.id
                        ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                        : 'border-[#101318]/12 dark:border-white/12'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-2">
                {([0, 1, 2, 3] as const).map((idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setOddGridIndex(idx)}
                      className={`shrink-0 rounded-lg border px-2.5 py-2 text-[11px] font-bold ${
                        oddGridIndex === idx
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'border-[#101318]/12 text-[#646B7A] dark:border-white/12'
                      }`}
                    >
                      {idx + 1} {oddGridIndex === idx ? 'الدخيل' : ''}
                    </button>
                    <select
                      value={oddGridIds?.[idx] ?? ''}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setOddGridIds((prev) => {
                          const base = prev ? [...prev] : [items[0]?.id, items[1]?.id, items[2]?.id, items[3]?.id];
                          base[idx] = val;
                          return base as [number, number, number, number];
                        });
                      }}
                      className="flex-1 rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs font-semibold dark:border-white/15 dark:bg-[#101318]"
                    >
                      {items.slice(0, 120).map((it) => (
                        <option key={it.id} value={it.id}>
                          {formatItemOptionLabel(it)}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <input
                type="text"
                value={oddGridPrompt}
                onChange={(e) => setOddGridPrompt(e.target.value)}
                placeholder="السؤال للمتابعين"
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />
              <textarea
                rows={2}
                value={oddGridReason}
                onChange={(e) => setOddGridReason(e.target.value)}
                placeholder="شرح الإجابة الصحيحة (يظهر في شريحة الحل)"
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={oddGridShowTitles}
                  onChange={(e) => setOddGridShowTitles(e.target.checked)}
                />
                <span>إظهار أسماء الأنميات في شريحة السؤال</span>
              </label>
            </div>
          )}

          {/* New Game 4: Quick Trivia / Quote Quiz (A/B/C/D) */}
          {puzzleTab === 'quick_trivia' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 rounded-lg bg-[#EBEEF3] p-1 dark:bg-[#101318]">
                  {(
                    [
                      { id: 'trivia', label: 'معلومة سريعة' },
                      { id: 'quote', label: 'اقتباس / قصة' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setQtStyle(m.id);
                        if (qtAnime) applySmartQuickTrivia(qtAnime, m.id, items);
                      }}
                      className={`rounded-md px-3 py-1 text-xs font-bold ${
                        qtStyle === m.id
                          ? 'bg-[#E60066] text-white'
                          : 'text-[#4B5563] dark:text-[#BEBBB5]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (items.length === 0) return;
                    const pick = items[Math.floor(Math.random() * Math.min(items.length, 40))];
                    setQtAnimeId(pick.id);
                    applySmartQuickTrivia(pick, qtStyle, items);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>سؤال تلقائي</span>
                </button>
              </div>

              <select
                value={qtAnime?.id ?? ''}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setQtAnimeId(id);
                  const found = itemMap.get(id);
                  if (found) applySmartQuickTrivia(found, qtStyle, items);
                }}
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold dark:border-white/15 dark:bg-[#101318]"
              >
                {items.slice(0, 120).map((it) => (
                  <option key={it.id} value={it.id}>
                    {formatItemOptionLabel(it)}
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={qtShowPoster}
                  onChange={(e) => setQtShowPoster(e.target.checked)}
                />
                <span>إظهار صورة الأنمي في شريحة السؤال</span>
              </label>

              <textarea
                rows={2}
                value={qtQuestion}
                onChange={(e) => setQtQuestion(e.target.value)}
                placeholder={qtStyle === 'quote' ? 'نص الاقتباس أو المعلومة...' : 'نص السؤال...'}
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />

              {qtStyle === 'quote' && (
                <input
                  type="text"
                  value={qtQuoteSpeaker}
                  onChange={(e) => setQtQuoteSpeaker(e.target.value)}
                  placeholder="تلميح اختياري أو اسم الشخصية"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
              )}

              <div className="space-y-2">
                <label className="block text-xs font-bold">الخيارات (A / B / C / D) وتحديد الصحيح</label>
                {([0, 1, 2, 3] as const).map((idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setQtCorrectIdx(idx)}
                      className={`shrink-0 rounded-lg border px-2.5 py-1.5 font-mono-nums text-xs font-bold ${
                        qtCorrectIdx === idx
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                          : 'border-[#101318]/12 text-[#646B7A] dark:border-white/12'
                      }`}
                    >
                      {['A', 'B', 'C', 'D'][idx]} {qtCorrectIdx === idx ? '✓' : ''}
                    </button>
                    <input
                      type="text"
                      value={qtOptions[idx] ?? ''}
                      onChange={(e) =>
                        setQtOptions((prev) => {
                          const next = [...prev] as [string, string, string, string];
                          next[idx] = e.target.value;
                          return next;
                        })
                      }
                      className="flex-1 rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#101318]"
                    />
                  </div>
                ))}
              </div>

              <textarea
                rows={2}
                value={qtExplanation}
                onChange={(e) => setQtExplanation(e.target.value)}
                placeholder="شرح مختصر يظهر في شريحة الإجابة"
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />
            </div>
          )}

          {/* Extra Game: Rank 3 Anime */}
          {puzzleTab === 'rank_three' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold">معيار الترتيب</label>
                <button
                  type="button"
                  onClick={() => applySmartRankThree(items, rtMetric)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>توليد مجموعة عشوائية</span>
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {RANK_METRIC_OPTIONS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setRtMetric(m.id);
                      applySmartRankThree(items, m.id);
                    }}
                    className={`rounded-lg border px-2 py-2 text-[11px] font-bold transition-colors whitespace-nowrap ${
                      rtMetric === m.id
                        ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                        : 'border-[#101318]/12 dark:border-white/12'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-bold">الأنميات الثلاثة (أ · ب · ج في شريحة السؤال)</label>
                {([0, 1, 2] as const).map((slot) => (
                  <div key={slot} className="flex items-center gap-2">
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E60066] text-xs font-bold text-white">
                      {['أ', 'ب', 'ج'][slot]}
                    </span>
                    <select
                      value={rtIds?.[slot] ?? ''}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setRtIds((prev) => {
                          const base: [number, number, number] = prev
                            ? [...prev] as [number, number, number]
                            : [items[0]?.id ?? val, items[1]?.id ?? val, items[2]?.id ?? val];
                          base[slot] = val;
                          return base;
                        });
                      }}
                      className="flex-1 rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-1.5 text-xs font-semibold dark:border-white/15 dark:bg-[#101318]"
                    >
                      {items.slice(0, 120).map((it) => (
                        <option key={it.id} value={it.id}>
                          {formatItemOptionLabel(it)}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5 rounded-xl border border-[#101318]/10 bg-[#F6F7F9] p-3 dark:border-white/10 dark:bg-[#101318]">
                <p className="text-[11px] font-bold text-[#9A721E] dark:text-[#F2D27A]">
                  الترتيب الصحيح في شريحة الإجابة (#1 ← #3)
                </p>
                {rtOrder.map((itemIdx, pos) => {
                  const id = rtIds?.[itemIdx];
                  const anime = id ? itemMap.get(id) : undefined;
                  return (
                    <div
                      key={pos}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#101318]/10 bg-white px-2.5 py-1.5 text-xs dark:border-white/10 dark:bg-[#181B22]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono-nums font-black text-[#D4AF37]">#{pos + 1}</span>
                        <span className="truncate font-semibold">
                          {anime ? getDisplayTitle(anime).primary : `(${['أ', 'ب', 'ج'][itemIdx]})`}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={pos === 0}
                          onClick={() =>
                            setRtOrder((prev) => {
                              const next = [...prev] as [number, number, number];
                              [next[pos], next[pos - 1]] = [next[pos - 1], next[pos]];
                              return next;
                            })
                          }
                          aria-label="رفع الترتيب"
                          className="rounded p-1 hover:bg-[#EBEEF3] disabled:opacity-30 dark:hover:bg-white/10"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={pos === 2}
                          onClick={() =>
                            setRtOrder((prev) => {
                              const next = [...prev] as [number, number, number];
                              [next[pos], next[pos + 1]] = [next[pos + 1], next[pos]];
                              return next;
                            })
                          }
                          aria-label="خفض الترتيب"
                          className="rounded p-1 hover:bg-[#EBEEF3] disabled:opacity-30 dark:hover:bg-white/10"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <input
                type="text"
                value={rtPrompt}
                onChange={(e) => setRtPrompt(e.target.value)}
                placeholder="سؤال التحدي"
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />
              <textarea
                rows={2}
                value={rtNote}
                onChange={(e) => setRtNote(e.target.value)}
                placeholder="ملاحظة الحل في الشريحة الثانية"
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />

              <div className="flex flex-wrap gap-4 text-xs font-semibold">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={rtShowTitles} onChange={(e) => setRtShowTitles(e.target.checked)} />
                  <span>إظهار الأسماء في السؤال</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={rtShowMetric} onChange={(e) => setRtShowMetric(e.target.checked)} />
                  <span>إظهار القيمة/الرقم في الحل</span>
                </label>
              </div>
            </div>
          )}

          {/* 1. Poster Guess & 2. Clue Riddle */}
          {(puzzleTab === 'poster_guess' || puzzleTab === 'clue_riddle') && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold">الأنمي المطلوب تخمينه</label>
                <button
                  type="button"
                  onClick={handleRandomTargetAnime}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Shuffle className="h-3 w-3" />
                  <span>اختيار عشوائي</span>
                </button>
              </div>

              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ابحث عن أنمي..."
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318]"
              />
              <select
                value={targetAnime?.id ?? ''}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setTargetAnimeId(id);
                  const found = itemMap.get(id);
                  if (found) applyClueDefaultsForAnime(found);
                }}
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold dark:border-white/15 dark:bg-[#101318]"
              >
                {filteredSearchItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {formatItemOptionLabel(item)}
                  </option>
                ))}
              </select>

              {puzzleTab === 'poster_guess' ? (
                <>
                  <div>
                    <label className="mb-1.5 block text-xs font-bold">نمط الإخفاء والتشويش</label>
                    <div className="grid grid-cols-2 gap-2">
                      {DISTORTION_MODES.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setDistortionMode(m.id)}
                          className={`rounded-lg border px-2.5 py-2 text-xs font-bold transition-colors ${
                            distortionMode === m.id
                              ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                              : 'border-[#101318]/12 dark:border-white/12'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold">
                      درجة الصعوبة / قوة التشويش ({intensity}%)
                    </label>
                    <input
                      type="range"
                      min={20}
                      max={95}
                      value={intensity}
                      onChange={(e) => setIntensity(Number(e.target.value))}
                      className="w-full accent-[#E60066]"
                    />
                  </div>

                  {distortionMode === 'zoom_crop' && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold">نقطة التكبير أفقياً</label>
                        <input
                          type="range"
                          min={0.15}
                          max={0.85}
                          step={0.05}
                          value={cropAnchorX}
                          onChange={(e) => setCropAnchorX(Number(e.target.value))}
                          className="w-full accent-[#D4AF37]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold">نقطة التكبير عمودياً</label>
                        <input
                          type="range"
                          min={0.15}
                          max={0.85}
                          step={0.05}
                          value={cropAnchorY}
                          onChange={(e) => setCropAnchorY(Number(e.target.value))}
                          className="w-full accent-[#D4AF37]"
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-xs font-bold">مستوى الصعوبة</label>
                      <select
                        value={difficultyLabel}
                        onChange={(e) => setDifficultyLabel(e.target.value)}
                        className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                      >
                        <option value="سهل">سهل</option>
                        <option value="متوسط">متوسط</option>
                        <option value="صعب">صعب</option>
                        <option value="مستحيل">للمحترفين</option>
                      </select>
                    </div>
                    <div className="flex items-end pb-1">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={showHintsOnQuestion}
                          onChange={(e) => setShowHintsOnQuestion(e.target.checked)}
                        />
                        <span>إظهار التلميحات بالسؤال</span>
                      </label>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold">نص السؤال</label>
                    <input
                      type="text"
                      value={posterPrompt}
                      onChange={(e) => setPosterPrompt(e.target.value)}
                      className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-bold">سؤال اللغز</label>
                    <input
                      type="text"
                      value={riddlePrompt}
                      onChange={(e) => setRiddlePrompt(e.target.value)}
                      className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold">رموز الإيموجي (افصل بمسافة)</label>
                    <input
                      type="text"
                      value={emojiInput}
                      onChange={(e) => setEmojiInput(e.target.value)}
                      className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-base dark:border-white/15 dark:bg-[#101318]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold">التلميحات (سطر لكل تلميح)</label>
                    <textarea
                      rows={3}
                      value={clueBulletsInput}
                      onChange={(e) => setClueBulletsInput(e.target.value)}
                      className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold">ملخص القصة المشفّر</label>
                    <textarea
                      rows={3}
                      value={redactedSynopsisInput}
                      onChange={(e) => setRedactedSynopsisInput(e.target.value)}
                      className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {/* 3. Odd One Out */}
          {puzzleTab === 'odd_one_out' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">تحدي استخرج المختلف (4 أعمال)</span>
                <button
                  type="button"
                  onClick={() => applySmartOddOneOut(items)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>توليد ذكي تلقائي</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2">
                {([0, 1, 2, 3] as const).map((idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setOddIndex(idx)}
                      className={`shrink-0 rounded-lg border px-2.5 py-2 text-[11px] font-bold ${
                        oddIndex === idx
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'border-[#101318]/12 text-[#646B7A] dark:border-white/12'
                      }`}
                    >
                      {idx + 1} {oddIndex === idx ? '✓' : ''}
                    </button>
                    <select
                      value={oddIds?.[idx] ?? ''}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setOddIds((prev) => {
                          const base = prev ? [...prev] : [items[0]?.id, items[1]?.id, items[2]?.id, items[3]?.id];
                          base[idx] = val;
                          return base as [number, number, number, number];
                        });
                      }}
                      className="flex-1 rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs font-semibold dark:border-white/15 dark:bg-[#101318]"
                    >
                      {items.slice(0, 120).map((it) => (
                        <option key={it.id} value={it.id}>
                          {formatItemOptionLabel(it)}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <input
                type="text"
                value={oddPrompt}
                onChange={(e) => setOddPrompt(e.target.value)}
                placeholder="سؤال التحدي"
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />
              <input
                type="text"
                value={oddHint}
                onChange={(e) => setOddHint(e.target.value)}
                placeholder="التلميح"
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />
              <textarea
                rows={2}
                value={oddReason}
                onChange={(e) => setOddReason(e.target.value)}
                placeholder="سبب الاختلاف (يظهر في شريحة الإجابة)"
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input type="checkbox" checked={oddShowTitles} onChange={(e) => setOddShowTitles(e.target.checked)} />
                <span>إظهار الأسماء في شريحة السؤال</span>
              </label>
            </div>
          )}

          {/* 4. Bingo 3x3 */}
          {puzzleTab === 'bingo_3x3' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">إعداد لوحة 3×3 (9 أعمال)</span>
                <button
                  type="button"
                  onClick={randomizeBingo9}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Shuffle className="h-3 w-3" />
                  <span>توليد 9 عشوائيًا</span>
                </button>
              </div>

              <input
                type="text"
                value={bingoTitle}
                onChange={(e) => setBingoTitle(e.target.value)}
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />
              <input
                type="text"
                value={bingoSubtitle}
                onChange={(e) => setBingoSubtitle(e.target.value)}
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />

              <div className="space-y-1.5 max-h-52 overflow-y-auto">
                {Array.from({ length: 9 }).map((_, idx) => {
                  const picked = bingoPicks.includes(idx);
                  return (
                    <div key={idx} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleBingoPick(idx)}
                        className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold ${
                          picked
                            ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'border-[#101318]/12 text-[#646B7A] dark:border-white/12'
                        }`}
                      >
                        {idx + 1} {picked ? '✓' : ''}
                      </button>
                      <select
                        value={bingoIds[idx] ?? ''}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setBingoIds((prev) => {
                            const next = [...prev];
                            next[idx] = val;
                            return next;
                          });
                        }}
                        className="flex-1 rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#101318]"
                      >
                        {items.slice(0, 120).map((it) => (
                          <option key={it.id} value={it.id}>
                            {formatItemOptionLabel(it)}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>

              <div className="flex gap-4 text-xs font-semibold">
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" checked={bingoShowTitles} onChange={(e) => setBingoShowTitles(e.target.checked)} />
                  <span>عرض العناوين</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" checked={bingoShowNumbers} onChange={(e) => setBingoShowNumbers(e.target.checked)} />
                  <span>أرقام 1–9</span>
                </label>
              </div>
            </div>
          )}

          {/* 5. This or That */}
          {puzzleTab === 'this_or_that' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">جولات هذا أو ذاك</span>
                <button
                  type="button"
                  onClick={randomizeMatchups}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Shuffle className="h-3 w-3" />
                  <span>جولات عشوائية</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2">
                <input
                  type="text"
                  value={totTitle}
                  onChange={(e) => setTotTitle(e.target.value)}
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
                <input
                  type="text"
                  value={totSubtitle}
                  onChange={(e) => setTotSubtitle(e.target.value)}
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
              </div>

              <div className="space-y-2.5 max-h-60 overflow-y-auto">
                {matchupIds.map((m, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-[#101318]/10 bg-[#F6F7F9] p-2.5 space-y-2 dark:border-white/10 dark:bg-[#101318]"
                  >
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span>الجولة {idx + 1}</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setMatchupIds((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, pick: 'A' } : x))
                            )
                          }
                          className={`rounded px-2 py-0.5 ${
                            m.pick === 'A' ? 'bg-emerald-500 text-white' : 'bg-white dark:bg-[#181B22]'
                          }`}
                        >
                          اختيار A
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setMatchupIds((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, pick: 'B' } : x))
                            )
                          }
                          className={`rounded px-2 py-0.5 ${
                            m.pick === 'B' ? 'bg-emerald-500 text-white' : 'bg-white dark:bg-[#181B22]'
                          }`}
                        >
                          اختيار B
                        </button>
                      </div>
                    </div>
                    <select
                      value={m.a}
                      onChange={(e) =>
                        setMatchupIds((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, a: Number(e.target.value) } : x))
                        )
                      }
                      className="w-full rounded-lg border border-[#101318]/12 bg-white px-2.5 py-1.5 text-xs dark:border-white/12 dark:bg-[#181B22]"
                    >
                      {items.slice(0, 120).map((it) => (
                        <option key={it.id} value={it.id}>
                          A: {formatItemOptionLabel(it)}
                        </option>
                      ))}
                    </select>
                    <select
                      value={m.b}
                      onChange={(e) =>
                        setMatchupIds((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, b: Number(e.target.value) } : x))
                        )
                      }
                      className="w-full rounded-lg border border-[#101318]/12 bg-white px-2.5 py-1.5 text-xs dark:border-white/12 dark:bg-[#181B22]"
                    >
                      {items.slice(0, 120).map((it) => (
                        <option key={it.id} value={it.id}>
                          B: {formatItemOptionLabel(it)}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 6. Tournament Bracket (8 or 16) */}
          {puzzleTab === 'tournament_bracket' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 rounded-lg bg-[#EBEEF3] p-1 dark:bg-[#101318]">
                  {([8, 16] as const).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => {
                        setBracketSize(sz);
                        setupTournamentFromPool(items, sz, false);
                      }}
                      className={`rounded-md px-3 py-1 text-xs font-bold font-mono-nums ${
                        bracketSize === sz
                          ? 'bg-[#E60066] text-white'
                          : 'text-[#4B5563] dark:text-[#BEBBB5]'
                      }`}
                    >
                      {sz} أنميات
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setupTournamentFromPool(items, bracketSize, true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Shuffle className="h-3 w-3" />
                  <span>قرعة وتوليد أبطال</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2">
                <input
                  type="text"
                  value={bracketTitle}
                  onChange={(e) => setBracketTitle(e.target.value)}
                  placeholder="عنوان البطولة"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
                <input
                  type="text"
                  value={bracketSubtitle}
                  onChange={(e) => setBracketSubtitle(e.target.value)}
                  placeholder="العنوان الفرعي"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
              </div>

              {/* Matchup Round Winners Interactive Builder */}
              <div className="space-y-2.5 max-h-64 overflow-y-auto rounded-xl border border-[#101318]/10 bg-[#F6F7F9] p-3 dark:border-white/10 dark:bg-[#101318]">
                <p className="text-[11px] font-bold text-[#9A721E] dark:text-[#F2D27A]">
                  مواجهات الدور الأول (انقر على الفائز للتأهل لشريحة الإجابة)
                </p>
                {Array.from({ length: bracketSize / 2 }).map((_, mIdx) => {
                  const sA = mIdx * 2;
                  const sB = mIdx * 2 + 1;
                  const aItem = bracketItems[sA];
                  const bItem = bracketItems[sB];
                  const winner = round1Winners[mIdx] ?? sA;
                  return (
                    <div key={mIdx} className="rounded-lg border border-[#101318]/10 bg-white p-2 space-y-1.5 dark:border-white/10 dark:bg-[#181B22]">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => selectR1Winner(mIdx, sA)}
                          className={`flex-1 truncate rounded px-2 py-1 text-[11px] font-bold text-right ${
                            winner === sA ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/50' : 'bg-[#F6F7F9] dark:bg-[#101318]'
                          }`}
                        >
                          {sA + 1}. {aItem ? getDisplayTitle(aItem).primary : '...'}
                        </button>
                        <span className="text-[10px] font-black text-[#E60066]">VS</span>
                        <button
                          type="button"
                          onClick={() => selectR1Winner(mIdx, sB)}
                          className={`flex-1 truncate rounded px-2 py-1 text-[11px] font-bold text-right ${
                            winner === sB ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/50' : 'bg-[#F6F7F9] dark:bg-[#101318]'
                          }`}
                        >
                          {sB + 1}. {bItem ? getDisplayTitle(bItem).primary : '...'}
                        </button>
                      </div>
                    </div>
                  );
                })}

                <p className="pt-1 text-[11px] font-bold text-[#9A721E] dark:text-[#F2D27A]">
                  الأدوار المتقدمة والبطل النهائي
                </p>
                {Array.from({ length: bracketSize === 8 ? 2 : 4 }).map((_, mIdx) => {
                  const sA = round1Winners[mIdx * 2] ?? mIdx * 4;
                  const sB = round1Winners[mIdx * 2 + 1] ?? mIdx * 4 + 2;
                  const aItem = bracketItems[sA];
                  const bItem = bracketItems[sB];
                  const winner = round2Winners[mIdx] ?? sA;
                  return (
                    <div key={mIdx} className="flex items-center gap-1.5 rounded-lg bg-white p-1.5 dark:bg-[#181B22]">
                      <button
                        type="button"
                        onClick={() => selectR2Winner(mIdx, sA)}
                        className={`flex-1 truncate rounded px-2 py-1 text-[11px] font-bold ${
                          winner === sA ? 'bg-[#D4AF37]/25 text-[#9A721E] dark:text-[#F2D27A]' : 'opacity-75'
                        }`}
                      >
                        {aItem ? getDisplayTitle(aItem).primary : '...'}
                      </button>
                      <button
                        type="button"
                        onClick={() => selectR2Winner(mIdx, sB)}
                        className={`flex-1 truncate rounded px-2 py-1 text-[11px] font-bold ${
                          winner === sB ? 'bg-[#D4AF37]/25 text-[#9A721E] dark:text-[#F2D27A]' : 'opacity-75'
                        }`}
                      >
                        {bItem ? getDisplayTitle(bItem).primary : '...'}
                      </button>
                    </div>
                  );
                })}

                {bracketSize === 16 && (
                  <div className="space-y-1.5">
                    {[0, 1].map((mIdx) => {
                      const sA = round2Winners[mIdx * 2] ?? 0;
                      const sB = round2Winners[mIdx * 2 + 1] ?? 4;
                      const winner = round3Winners[mIdx] ?? sA;
                      return (
                        <div key={mIdx} className="flex items-center gap-1.5 rounded-lg bg-white p-1.5 dark:bg-[#181B22]">
                          <button
                            type="button"
                            onClick={() => selectR3Winner(mIdx, sA)}
                            className={`flex-1 truncate rounded px-2 py-1 text-[11px] font-bold ${
                              winner === sA ? 'bg-[#E60066]/20 text-[#E60066]' : 'opacity-75'
                            }`}
                          >
                            نصف {mIdx + 1}: {bracketItems[sA] ? getDisplayTitle(bracketItems[sA]).primary : '...'}
                          </button>
                          <button
                            type="button"
                            onClick={() => selectR3Winner(mIdx, sB)}
                            className={`flex-1 truncate rounded px-2 py-1 text-[11px] font-bold ${
                              winner === sB ? 'bg-[#E60066]/20 text-[#E60066]' : 'opacity-75'
                            }`}
                          >
                            {bracketItems[sB] ? getDisplayTitle(bracketItems[sB]).primary : '...'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Champion Picker */}
                {(() => {
                  const fA = bracketSize === 8 ? round2Winners[0] ?? 0 : round3Winners[0] ?? 0;
                  const fB = bracketSize === 8 ? round2Winners[1] ?? 4 : round3Winners[1] ?? 8;
                  return (
                    <div className="flex items-center gap-2 rounded-lg border border-[#D4AF37]/50 bg-[#D4AF37]/10 p-2">
                      <span className="text-[11px] font-bold text-[#9A721E] dark:text-[#F2D27A] shrink-0">
                        🏆 البطل:
                      </span>
                      <button
                        type="button"
                        onClick={() => setChampionSlot(fA)}
                        className={`flex-1 truncate rounded px-2 py-1 text-[11px] font-bold ${
                          championSlot === fA ? 'bg-[#D4AF37] text-[#101318]' : 'bg-white dark:bg-[#181B22]'
                        }`}
                      >
                        {bracketItems[fA] ? getDisplayTitle(bracketItems[fA]).primary : '...'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setChampionSlot(fB)}
                        className={`flex-1 truncate rounded px-2 py-1 text-[11px] font-bold ${
                          championSlot === fB ? 'bg-[#D4AF37] text-[#101318]' : 'bg-white dark:bg-[#181B22]'
                        }`}
                      >
                        {bracketItems[fB] ? getDisplayTitle(bracketItems[fB]).primary : '...'}
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {/* 7. Trivia Quiz (MCQ or True/False) */}
          {puzzleTab === 'trivia_quiz' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 rounded-lg bg-[#EBEEF3] p-1 dark:bg-[#101318]">
                  {(
                    [
                      { id: 'mcq', label: 'اختيار من متعدد' },
                      { id: 'true_false', label: 'صح أم خطأ' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setTriviaMode(m.id);
                        if (triviaAnime) applySmartTriviaForAnime(triviaAnime, m.id, items);
                      }}
                      className={`rounded-md px-3 py-1 text-xs font-bold ${
                        triviaMode === m.id
                          ? 'bg-[#E60066] text-white'
                          : 'text-[#4B5563] dark:text-[#BEBBB5]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (items.length === 0) return;
                    const pick = items[Math.floor(Math.random() * Math.min(items.length, 40))];
                    setTriviaAnimeId(pick.id);
                    applySmartTriviaForAnime(pick, triviaMode, items);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>توليد سؤال تلقائي</span>
                </button>
              </div>

              <div className="space-y-2">
                <select
                  value={triviaAnime?.id ?? ''}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    setTriviaAnimeId(id);
                    const found = itemMap.get(id);
                    if (found) applySmartTriviaForAnime(found, triviaMode, items);
                  }}
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold dark:border-white/15 dark:bg-[#101318]"
                >
                  {items.slice(0, 120).map((it) => (
                    <option key={it.id} value={it.id}>
                      {formatItemOptionLabel(it)}
                    </option>
                  ))}
                </select>

                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={triviaShowPoster}
                    onChange={(e) => setTriviaShowPoster(e.target.checked)}
                  />
                  <span>إظهار بوستر الأنمي في شريحة السؤال</span>
                </label>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold">نص السؤال</label>
                <textarea
                  rows={2}
                  value={triviaQuestion}
                  onChange={(e) => setTriviaQuestion(e.target.value)}
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-bold">الخيارات والإجابة الصحيحة</label>
                {(triviaMode === 'true_false' ? [0, 1] : [0, 1, 2, 3]).map((idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTriviaCorrectIdx(idx)}
                      className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-bold font-mono-nums ${
                        triviaCorrectIdx === idx
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                          : 'border-[#101318]/12 text-[#646B7A] dark:border-white/12'
                      }`}
                    >
                      {triviaMode === 'true_false' ? (idx === 0 ? 'صح' : 'خطأ') : ['A', 'B', 'C', 'D'][idx]}{' '}
                      {triviaCorrectIdx === idx ? '✓' : ''}
                    </button>
                    <input
                      type="text"
                      value={triviaOptions[idx] ?? ''}
                      onChange={(e) =>
                        setTriviaOptions((prev) => {
                          const next = [...prev];
                          next[idx] = e.target.value;
                          return next;
                        })
                      }
                      className="flex-1 rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#101318]"
                    />
                  </div>
                ))}
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold">تفسير الإجابة (يظهر في الشريحة الثانية)</label>
                <textarea
                  rows={2}
                  value={triviaExplanation}
                  onChange={(e) => setTriviaExplanation(e.target.value)}
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
              </div>
            </div>
          )}

              </div>
            }
            exportSlot={
              <div className="space-y-4">
          {/* Export Paired Question + Answer Buttons */}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => void handleDownloadPairedZip()}
              disabled={!renderedPair || rendering || zipExporting}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#E60066] px-4 py-3 text-xs font-bold text-white hover:bg-[#FF1A75] disabled:opacity-60 whitespace-nowrap"
            >
              <FolderArchive className="h-4 w-4 shrink-0" />
              <span>
                {zipExporting
                  ? 'جارٍ الضغط...'
                  : 'تحميل السؤال + الإجابة + النص (ZIP)'}
              </span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleDownloadSlide('question')}
                disabled={!renderedPair || rendering}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#101318]/15 px-3 py-2 text-xs font-bold hover:border-[#E60066] dark:border-white/15"
              >
                <Download className="h-3.5 w-3.5" />
                <span>تحميل السؤال فقط</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadSlide('answer')}
                disabled={!renderedPair || rendering}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/45 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>تحميل الإجابة فقط</span>
              </button>
            </div>

            {captionText && (
              <div className="rounded-xl border border-[#101318]/10 bg-[#F6F7F9] p-3 dark:border-white/10 dark:bg-[#101318]">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#9A721E] dark:text-[#F2D27A]">
                    نص التفاعل والهاشتاجات
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCaption}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold text-[#E60066] hover:bg-[#E60066]/10"
                  >
                    {copiedCaption ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedCaption ? 'تم النسخ' : 'نسخ النص'}</span>
                  </button>
                </div>
                <pre className="max-h-28 overflow-y-auto whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-[#434956] dark:text-[#D4D2CD]">
                  {captionText}
                </pre>
              </div>
            )}
          </div>

          <StudioPresetsQueuePanel
            studioKind="puzzle"
            templateKind={puzzleTab}
            seasonKey={seasonMode === 'all' ? 'ALL_SEASONS' : seasonKey}
            aspect={aspect}
            style={style}
            socialHandle={socialHandle}
            suggestedTitle={suggestedQueueTitle}
            caption={captionText}
            animeTitles={queueAnimeTitles}
            configJson={compactConfigJson}
            onApplyPreset={handleApplyPreset}
            onToast={onToast}
            onBatchExportAllAspects={handleBatchExportAllAspects}
            batchExporting={zipExporting}
            batchExportLabel="تصدير دفعي للثلاث مقاسات (4:5 · 9:16 · 1:1)"
            quickEnqueueRef={quickEnqueueRef}
          />
              </div>
            }
          />
        </div>

        {/* Paired Question / Answer Live Stage */}
        <div
          className={`${
            focusMode ? 'xl:col-span-12' : 'xl:col-span-7 xl:sticky xl:top-20'
          } order-1 xl:order-2 min-w-0 max-w-full flex flex-col items-center rounded-2xl border border-[#101318]/10 bg-[#EBEEF3] p-3.5 sm:p-7 dark:border-white/10 dark:bg-[#14171F]`}
        >
          <div className="mb-4 flex flex-wrap w-full items-center justify-between gap-2.5">
            <div className="inline-flex items-center gap-1 rounded-xl bg-white p-1 dark:bg-[#181B22]">
              <button
                type="button"
                onClick={() => setActiveSlideRole('question')}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors ${
                  activeSlideRole === 'question'
                    ? 'bg-[#E60066] text-white'
                    : 'text-[#434956] dark:text-[#BEBBB5]'
                }`}
              >
                شريحة السؤال (1)
              </button>
              <button
                type="button"
                onClick={() => setActiveSlideRole('answer')}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors ${
                  activeSlideRole === 'answer'
                    ? 'bg-emerald-600 text-white'
                    : 'text-[#434956] dark:text-[#BEBBB5]'
                }`}
              >
                شريحة الإجابة (2)
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowSafeZones((prev) => !prev)}
                aria-pressed={showSafeZones}
                title="دليل بصري لحدود الأمان فوق المعاينة فقط — لا يظهر في الصورة المصدّرة"
                className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
                  showSafeZones
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-[#101318]/15 bg-white text-[#101318] hover:border-emerald-500/50 dark:border-white/15 dark:bg-[#181B22] dark:text-white'
                }`}
              >
                <Scan className="h-3.5 w-3.5" />
                <span>حدود الأمان</span>
              </button>
              <button
                type="button"
                onClick={() => setFocusMode((prev) => !prev)}
                aria-pressed={focusMode}
                title={focusMode ? 'إظهار لوحة التحكم' : 'طي لوحة التحكم وتكبير المعاينة'}
                className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
                  focusMode
                    ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                    : 'border-[#101318]/15 bg-white text-[#101318] hover:border-[#E60066] dark:border-white/15 dark:bg-[#181B22] dark:text-white'
                }`}
              >
                {focusMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                <span>{focusMode ? 'إظهار الأدوات' : 'وضع التركيز'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleGeneratePair()}
                disabled={rendering}
                className="inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-lg border border-[#101318]/15 bg-white px-3 py-1.5 text-[11px] font-bold text-[#101318] hover:border-[#E60066] dark:border-white/15 dark:bg-[#181B22] dark:text-white whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${rendering ? 'animate-spin' : ''}`} />
                <span>تحديث الشريحتين</span>
              </button>
            </div>
          </div>

          {loadingSeason ? (
            <div className="flex h-[320px] sm:h-[520px] w-full max-w-[440px] animate-pulse items-center justify-center rounded-2xl bg-white/60 dark:bg-white/[0.04]">
              <span className="text-xs font-semibold text-[#646B7A]">
                {seasonMode === 'all' ? 'جارٍ تجميع أنميات كل المواسم...' : 'جارٍ تحميل الموسم...'}
              </span>
            </div>
          ) : activePreviewUrl ? (
            <div className="flex flex-col items-center gap-3 sm:gap-4 w-full max-w-full">
              <div className="relative inline-block max-w-full overflow-hidden rounded-2xl border border-white/15 shadow-2xl leading-none">
                <img
                  src={activePreviewUrl}
                  alt={activeSlideRole === 'question' ? 'معاينة سؤال اللغز' : 'معاينة إجابة اللغز'}
                  className={`${focusMode ? 'max-h-[70vh] md:max-h-[78vh]' : 'max-h-[54vh] md:max-h-[70vh]'} block h-auto max-w-full w-auto object-contain`}
                />
                {showSafeZones && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none select-none absolute inset-0"
                  >
                    {aspect === 'story_9x16' ? (
                      <>
                        <div className="absolute inset-x-0 top-0 h-[13.5%] border-b border-dashed border-rose-400/90 bg-rose-500/20 flex items-end justify-center pb-1.5">
                          <span className="rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-rose-200">
                            واجهة الحساب / العنوان (14%)
                          </span>
                        </div>
                        <div className="absolute inset-x-0 bottom-0 h-[19%] border-t border-dashed border-rose-400/90 bg-rose-500/20 flex items-start justify-center pt-1.5">
                          <span className="rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-rose-200">
                            منطقة التفاعل والوصف (19%)
                          </span>
                        </div>
                        <div className="absolute left-0 top-[42%] bottom-[19%] w-[13%] border-r border-dashed border-amber-300/85 bg-amber-500/18 flex items-center justify-center">
                          <span className="-rotate-90 whitespace-nowrap rounded bg-black/70 px-1 py-0.5 text-[9px] font-bold text-amber-200">
                            أزرار التفاعل
                          </span>
                        </div>
                        <div className="absolute inset-x-[6%] top-[13.5%] bottom-[19%] rounded-md border-2 border-dashed border-emerald-400/85">
                          <span className="absolute right-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                            المنطقة الآمنة (9:16)
                          </span>
                        </div>
                      </>
                    ) : aspect === 'portrait_4x5' ? (
                      <div className="absolute inset-[6%] rounded-md border-2 border-dashed border-emerald-400/85">
                        <span className="absolute right-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                          منطقة الأمان (4:5)
                        </span>
                      </div>
                    ) : (
                      <div className="absolute inset-[7%] rounded-md border-2 border-dashed border-emerald-400/85">
                        <span className="absolute right-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                          منطقة الأمان (1:1)
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {renderedPair && (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveSlideRole('question')}
                    className={`overflow-hidden rounded-xl border-2 transition-transform ${
                      activeSlideRole === 'question'
                        ? 'border-[#E60066] scale-105'
                        : 'border-transparent opacity-65 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={renderedPair.question.dataUrl}
                      alt="مصغر السؤال"
                      className="h-20 w-16 object-cover"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveSlideRole('answer')}
                    className={`overflow-hidden rounded-xl border-2 transition-transform ${
                      activeSlideRole === 'answer'
                        ? 'border-emerald-500 scale-105'
                        : 'border-transparent opacity-65 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={renderedPair.answer.dataUrl}
                      alt="مصغر الإجابة"
                      className="h-20 w-16 object-cover"
                    />
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex h-[320px] sm:h-[480px] w-full max-w-[440px] items-center justify-center rounded-2xl border border-dashed border-[#101318]/20 text-xs text-[#646B7A] dark:border-white/15">
              <span>اختر نوع اللعبة للبدء</span>
            </div>
          )}

          {/* Mobile Quick Aspect Ratio Switcher */}
          <div className="mt-3 grid w-full grid-cols-3 gap-1.5 md:hidden">
            {(Object.keys(SOCIAL_ASPECT_PRESETS) as SocialAspectPreset[]).map((pKey) => {
              const spec = SOCIAL_ASPECT_PRESETS[pKey];
              const active = aspect === pKey;
              return (
                <button
                  key={pKey}
                  type="button"
                  onClick={() => setAspect(pKey)}
                  className={`min-h-[44px] rounded-xl border px-2 py-2 text-center transition-colors ${
                    active
                      ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                      : 'border-[#101318]/12 bg-white text-[#4B5563] dark:border-white/12 dark:bg-[#181B22] dark:text-[#BEBBB5]'
                  }`}
                >
                  <span className="block text-[11px] font-bold whitespace-nowrap">{spec.shortLabel}</span>
                  <span className="block font-mono-nums text-[10px] opacity-80">{spec.ratioLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Mobile Sticky Bottom Export & Queue Bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#101318]/12 bg-white/95 px-3 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.12)] backdrop-blur-md dark:border-white/12 dark:bg-[#181B22]/95 md:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => handleDownloadSlide(activeSlideRole)}
            disabled={!renderedPair || rendering}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#E60066] px-3 py-2.5 text-xs font-bold text-white hover:bg-[#FF1A75] disabled:opacity-60 whitespace-nowrap"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span className="truncate">
              {activeSlideRole === 'question' ? 'حفظ السؤال' : 'حفظ الإجابة'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void quickEnqueueRef.current?.()}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#D4AF37]/60 bg-[#D4AF37]/15 px-3 py-2.5 text-xs font-bold text-[#9A721E] dark:text-[#F2D27A] whitespace-nowrap"
          >
            <CalendarClock className="h-4 w-4 shrink-0" />
            <span>إضافة للطابور</span>
          </button>
        </div>
      </div>
    </div>
  );
}
