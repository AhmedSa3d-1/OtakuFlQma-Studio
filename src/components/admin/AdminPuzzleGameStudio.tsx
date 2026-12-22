import {
  ArrowDown,
  ArrowUp,
  Brain,
  CalendarClock,
  Coins,
  Download,
  Eye,
  Flame,
  FolderArchive,
  Globe,
  Grid3X3,
  HelpCircle,
  Image as ImageIcon,
  ListOrdered,
  Loader2,
  Maximize2,
  Minimize2,
  Quote,
  RefreshCw,
  Scale,
  Scan,
  Search,
  Shuffle,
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
  OddOneOutCriterion,
  QuickTriviaStyle,
  RankThreeMetric,
} from '../../types/anime';
import { getDisplayTitle, normalizeSearchText } from '../../utils/animeFilter';
import {
  buildAutoRankThreeSet,
  buildCaptionForExtendedPuzzle,
  buildOddOneOutByCriterion,
  buildQuickTriviaQuestion,
  renderPairedExtendedPuzzleCanvases,
  renderPairedPuzzleCanvases,
  type BudgetSquadGameConfig,
  type ExtendedPuzzleGameConfig,
} from '../../utils/puzzlePostRenderer';
import {
  buildAutoClueBulletsForAnime,
  buildAutoTournamentWinners,
  buildSocialCaptionForPuzzle,
  DEFAULT_STUDIO_STYLE,
  redactTitleWordsFromSynopsis,
  SOCIAL_ASPECT_PRESETS,
  suggestEmojiCluesForAnime,
  type PairedPuzzleRenderResult,
  type PosterDistortionMode,
  type PuzzleRenderConfig,
  type PuzzleSlideRole,
  type SocialAspectPreset,
  type StudioStyleConfig,
  type ThisOrThatMatchup,
  type TournamentBracketSize,
} from '../../utils/socialStudioTypes';
import type { SeasonOption } from '../../utils/season';
import { createZipBlob, triggerBlobDownload } from '../../utils/zipBuilder';
import { StudioPresetsQueuePanel } from './StudioPresetsQueuePanel';
import { MultiPlatformCaptionBox } from './MultiPlatformCaptionBox';
import { StudioStyleControls } from './StudioStyleControls';
import { useStudioUndoHistory } from '../../hooks/useStudioUndoHistory';
import { useStudioAnimeCatalog } from './useStudioAnimeCatalog';
import {
  buildAutoBudgetSquadPool,
  buildHotTakeTrialForAnime,
  buildProgressiveCluesForAnime,
  fetchRandomAnimeQuote,
  fetchRandomPerkVsCurseDilemma,
  pickRandomItems,
} from '../../utils/studioSmartFill';

interface AdminPuzzleGameStudioProps {
  seasons: SeasonOption[];
  activeSeasonKey: string;
  customLogoUrl?: string | null;
  token: string | null;
  onToast: (type: 'success' | 'error', text: string) => void;
}

type StudioPuzzleTab =
  | 'poster_guess'
  | 'clue_riddle'
  | 'who_am_i_cards'
  | 'odd_one_out_grid'
  | 'quick_trivia'
  | 'budget_squad'
  | 'perk_vs_curse'
  | 'hot_take_trial'
  | 'rank_three'
  | 'bingo_3x3'
  | 'this_or_that'
  | 'tournament_bracket';

function isAlwaysExtendedTab(
  tab: StudioPuzzleTab
): tab is 'odd_one_out_grid' | 'quick_trivia' | ExtraPuzzleGameKind {
  return (
    tab === 'odd_one_out_grid' ||
    tab === 'quick_trivia' ||
    tab === 'rank_three' ||
    tab === 'budget_squad' ||
    tab === 'perk_vs_curse' ||
    tab === 'hot_take_trial' ||
    tab === 'who_am_i_cards'
  );
}

const RANK_METRIC_OPTIONS: Array<{ id: RankThreeMetric; label: string }> = [
  { id: 'score', label: 'التقييم' },
  { id: 'popularity', label: 'الشعبية' },
  { id: 'year', label: 'السنة' },
  { id: 'custom', label: 'مخصص' },
];

const PUZZLE_TABS: Array<{ id: StudioPuzzleTab; label: string; Icon: typeof ImageIcon }> = [
  { id: 'poster_guess', label: 'تخمين البوستر والظل', Icon: ImageIcon },
  { id: 'clue_riddle', label: 'لغز الإيموجي والقصة', Icon: HelpCircle },
  { id: 'who_am_i_cards', label: 'من أنا؟ 5 تلميحات', Icon: Brain },
  { id: 'odd_one_out_grid', label: 'اكتشف الدخيل', Icon: Search },
  { id: 'quick_trivia', label: 'كويز وصح/خطأ واقتباس', Icon: Quote },
  { id: 'budget_squad', label: 'كوّن فريقك بـ 15$', Icon: Coins },
  { id: 'perk_vs_curse', label: 'تضغط الزر؟ ميزة × لعنة', Icon: Scale },
  { id: 'hot_take_trial', label: 'محاكمة رأي أوتاكو', Icon: Flame },
  { id: 'rank_three', label: 'ترتيب 3 أنميات', Icon: ListOrdered },
  { id: 'bingo_3x3', label: 'لوحة بينجو 3×3', Icon: Grid3X3 },
  { id: 'this_or_that', label: 'هذا أو ذاك', Icon: SplitSquareHorizontal },
  { id: 'tournament_bracket', label: 'بطولة خروج المغلوب', Icon: Trophy },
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
  { id: 'custom', label: 'تحدي خاص' },
];

const DISTORTION_MODES: Array<{ id: PosterDistortionMode; label: string }> = [
  { id: 'blur', label: 'تمويه ضبابي' },
  { id: 'zoom_crop', label: 'قص مكبّر (Zoom)' },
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

  // Unified Clue + Emoji Riddle state
  const [clueVariant, setClueVariant] = useState<'dossier' | 'emoji_focus'>('dossier');
  const [emojiInput, setEmojiInput] = useState('⚔️ 🔥 🪄 📺');
  const [clueBulletsInput, setClueBulletsInput] = useState('');
  const [redactedSynopsisInput, setRedactedSynopsisInput] = useState('');
  const [riddlePrompt, setRiddlePrompt] = useState('خمن الأنمي من الرموز والتلميحات!');
  const [emHintType, setEmHintType] = useState<EmojiHintType>('studio');
  const [emCustomHint, setEmCustomHint] = useState('');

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

  // Unified Odd One Out Detective Grid state (Studio / Genre / Year / Custom)
  const [oddCrit, setOddCrit] = useState<OddOneOutCriterion>('studio');
  const [oddGridIds, setOddGridIds] = useState<[number, number, number, number] | null>(null);
  const [oddGridIndex, setOddGridIndex] = useState<0 | 1 | 2 | 3>(0);
  const [oddGridSharedLabel, setOddGridSharedLabel] = useState('');
  const [oddGridPrompt, setOddGridPrompt] = useState('اكتشف الدخيل! أي أنمي مختلف عن البقية؟');
  const [oddGridReason, setOddGridReason] = useState('');
  const [oddGridShowTitles, setOddGridShowTitles] = useState(true);

  // Unified Quiz state (MCQ / True-False / Quote)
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

  // New Creative Game 1: Budget Squad ($15 Draft)
  const [budgetHeadline, setBudgetHeadline] = useState('كوّن أقوى قائمة مشاهدة بميزانية 15$ فقط!');
  const [budgetTierIds, setBudgetTierIds] = useState<number[][]>([]);
  const [budgetPickedSlots, setBudgetPickedSlots] = useState<Array<{ tierIndex: number; colIndex: number }>>([
    { tierIndex: 0, colIndex: 0 },
    { tierIndex: 1, colIndex: 1 },
    { tierIndex: 2, colIndex: 0 },
    { tierIndex: 3, colIndex: 2 },
    { tierIndex: 4, colIndex: 1 },
  ]);
  const [budgetSynergyNote, setBudgetSynergyNote] = useState('');

  // New Creative Game 2: Perk vs Curse ("Would you press the button?")
  const [pvcAnimeId, setPvcAnimeId] = useState<number | null>(null);
  const [pvcPromptTitle, setPvcPromptTitle] = useState('هل تضغط الزر؟ 🔴');
  const [pvcPerk, setPvcPerk] = useState(
    'تُمحى ذاكرتك تماماً لمشاهدة أنميك المفضل لأول مرة من جديد بنفس الانبهار!'
  );
  const [pvcCurse, setPvcCurse] = useState(
    'لكنك ممنوع نهائياً من قراءة أي تقييمات أو نقاشات عن الحلقات لمدة سنة.'
  );
  const [pvcPressPct, setPvcPressPct] = useState(74);
  const [pvcVerdict, setPvcVerdict] = useState(
    'أغلبية الأوتاكو يضغطون فوراً! تجربة المشاهدة الأولى لا تُعوض بأي نقاش.'
  );

  // New Creative Game 3: Hot Take Trial (1..10 Meter)
  const [httAnimeId, setHttAnimeId] = useState<number | null>(null);
  const [httHotTake, setHttHotTake] = useState(
    'الإخراج والتحريك في هذا الأنمي هو السبب الرئيسي لشهرته أكثر من عمق القصة نفسه!'
  );
  const [httMeterScore, setHttMeterScore] = useState(7);
  const [httDefense, setHttDefense] = useState(
    'المعارك البصرية والموسيقى ترفع التجربة لمستوى لا يُنسى في كل حلقة.'
  );
  const [httProsecution, setHttProsecution] = useState(
    'الكتابة وبناء العالم والدوافع هما الأساس الحقيقي لتعلق الجمهور بالعمل.'
  );
  const [httVerdict, setHttVerdict] = useState('جدل مشتعل 7/10 🔥');

  // New Creative Game 4: Who Am I? (5 Progressive Clues)
  const [whoamiAnimeId, setWhoamiAnimeId] = useState<number | null>(null);
  const [whoamiPrompt, setWhoamiPrompt] = useState('من أي تلميح ستكتشف اسم هذا الأنمي؟');
  const [whoamiClues, setWhoamiClues] = useState<[string, string, string, string, string]>([
    'صدر لأول مرة خلال السنوات الأخيرة كمسلسل تلفزيوني.',
    'يتألف من 24 حلقة وحقق تقييماً جماهيرياً مرتفعاً.',
    'من تصنيف الأكشن والفانتازيا والدراما.',
    'من إنتاج أحد أشهر استوديوهات التحريك اليابانية.',
    'عمل تصدر قوائم المشاهدة العالمية في موسمه.',
  ]);

  // Preview output
  const [rendering, setRendering] = useState(false);
  const [zipExporting, setZipExporting] = useState(false);
  const [renderedPair, setRenderedPair] = useState<PairedPuzzleRenderResult | null>(null);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const styleHistory = useStudioUndoHistory(style, setStyle, { limit: 25 });
  const [smartFillLoading, setSmartFillLoading] = useState(false);

  const activeSeasonLabelAr =
    seasonMode === 'all' ? 'مختارات كل المواسم' : selectedSeason?.labelAr || seasonKey;

  const applyClueDefaultsForAnime = useCallback((anime: AnimeItem) => {
    setEmojiInput(suggestEmojiCluesForAnime(anime).join(' '));
    setClueBulletsInput(buildAutoClueBulletsForAnime(anime).join('\n'));
    setRedactedSynopsisInput(redactTitleWordsFromSynopsis(anime.arabicSynopsis, anime));
  }, []);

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
    if (crit === 'custom') return;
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

  const applySmartBudgetSquad = useCallback((pool: AnimeItem[]) => {
    const setup = buildAutoBudgetSquadPool(pool);
    if (!setup) return;
    setBudgetHeadline(setup.headline);
    setBudgetTierIds(setup.tiers.map((t) => t.items.map((it) => it.id)));
    setBudgetPickedSlots(setup.pickedSlots);
    setBudgetSynergyNote(setup.synergyNote);
  }, []);

  const applySmartHotTakeForAnime = useCallback((anime: AnimeItem) => {
    const trial = buildHotTakeTrialForAnime(anime);
    setHttAnimeId(anime.id);
    setHttHotTake(trial.hotTake);
    setHttMeterScore(trial.meterScore);
    setHttDefense(trial.defenseNote);
    setHttProsecution(trial.prosecutionNote);
    setHttVerdict(trial.verdictLabel);
  }, []);

  const applySmartWhoAmIForAnime = useCallback((anime: AnimeItem) => {
    setWhoamiAnimeId(anime.id);
    setWhoamiClues(buildProgressiveCluesForAnime(anime));
  }, []);

  useEffect(() => {
    if (items.length === 0) return;
    const first = items[0];
    setTargetAnimeId((prev) => (prev && itemMap.has(prev) ? prev : first.id));
    setQtAnimeId((prev) => (prev && itemMap.has(prev) ? prev : first.id));
    setPvcAnimeId((prev) => (prev && itemMap.has(prev) ? prev : first.id));
    applyClueDefaultsForAnime(first);
    applySmartOddGrid(items, oddCrit === 'custom' ? 'studio' : oddCrit);
    applySmartRankThree(items, rtMetric);
    applySmartQuickTrivia(first, qtStyle, items);
    applySmartBudgetSquad(items);
    applySmartHotTakeForAnime(items[Math.min(1, items.length - 1)] ?? first);
    applySmartWhoAmIForAnime(items[Math.min(2, items.length - 1)] ?? first);
    const pvcInit = fetchRandomPerkVsCurseDilemma(items);
    if (pvcInit.matchedAnime) setPvcAnimeId(pvcInit.matchedAnime.id);
    setPvcPerk(pvcInit.perkText);
    setPvcCurse(pvcInit.curseText);
    setPvcPressPct(pvcInit.pressPct);
    setPvcVerdict(pvcInit.verdictNote);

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

  const qtAnime = useMemo(
    () => (qtAnimeId ? itemMap.get(qtAnimeId) ?? items[0] : items[0]) ?? null,
    [qtAnimeId, itemMap, items]
  );

  const pvcAnime = useMemo(
    () => (pvcAnimeId ? itemMap.get(pvcAnimeId) ?? items[0] : items[0]) ?? null,
    [pvcAnimeId, itemMap, items]
  );

  const httAnime = useMemo(
    () => (httAnimeId ? itemMap.get(httAnimeId) ?? items[0] : items[0]) ?? null,
    [httAnimeId, itemMap, items]
  );

  const whoamiAnime = useMemo(
    () => (whoamiAnimeId ? itemMap.get(whoamiAnimeId) ?? items[0] : items[0]) ?? null,
    [whoamiAnimeId, itemMap, items]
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

      if (puzzleTab === 'clue_riddle' && clueVariant === 'dossier') {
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
      clueVariant,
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
      bingoIds,
      itemMap,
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
      matchupIds,
      totTitle,
      totSubtitle,
    ]
  );

  const usesExtendedRenderer =
    isAlwaysExtendedTab(puzzleTab) || (puzzleTab === 'clue_riddle' && clueVariant === 'emoji_focus');

  const buildExtendedPuzzleConfig = useCallback(
    (targetAspect: SocialAspectPreset): ExtendedPuzzleGameConfig | null => {
      const brand = {
        customLogoUrl,
        socialHandle,
        socialPlatforms: ['Facebook', 'Instagram', 'Threads'],
      };

      if (puzzleTab === 'clue_riddle' && clueVariant === 'emoji_focus') {
        if (!targetAnime) return null;
        const parsedEmojis = emojiInput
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
          promptQuestion: riddlePrompt,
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

      if (puzzleTab === 'budget_squad') {
        if (items.length === 0) return null;
        const tiers = [5, 4, 3, 2, 1].map((price, tIdx) => {
          const rowIds = budgetTierIds[tIdx] ?? [];
          const resolved: AnimeItem[] = [0, 1, 2].map((cIdx) => {
            const id = rowIds[cIdx];
            return (id ? itemMap.get(id) : undefined) ?? items[(tIdx * 3 + cIdx) % items.length];
          });
          return {
            price,
            items: resolved as [AnimeItem, AnimeItem, AnimeItem],
          };
        }) as BudgetSquadGameConfig['tiers'];

        return {
          kind: 'budget_squad',
          headline: budgetHeadline,
          budgetTotal: 15,
          tiers,
          pickedSlots: budgetPickedSlots,
          synergyNote: budgetSynergyNote,
          seasonLabelAr: activeSeasonLabelAr,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (puzzleTab === 'perk_vs_curse') {
        return {
          kind: 'perk_vs_curse',
          anime: pvcAnime,
          promptTitle: pvcPromptTitle,
          perkText: pvcPerk,
          curseText: pvcCurse,
          pressPct: pvcPressPct,
          verdictNote: pvcVerdict,
          seasonLabelAr: activeSeasonLabelAr,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (puzzleTab === 'hot_take_trial') {
        if (!httAnime) return null;
        return {
          kind: 'hot_take_trial',
          anime: httAnime,
          hotTake: httHotTake,
          meterScore: httMeterScore,
          defenseNote: httDefense,
          prosecutionNote: httProsecution,
          verdictLabel: httVerdict,
          seasonLabelAr: activeSeasonLabelAr,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (puzzleTab === 'who_am_i_cards') {
        if (!whoamiAnime) return null;
        return {
          kind: 'who_am_i_cards',
          anime: whoamiAnime,
          clues: whoamiClues,
          promptQuestion: whoamiPrompt,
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
      clueVariant,
      targetAnime,
      emojiInput,
      emHintType,
      emCustomHint,
      riddlePrompt,
      difficultyLabel,
      activeSeasonLabelAr,
      style,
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
      items,
      budgetTierIds,
      budgetHeadline,
      budgetPickedSlots,
      budgetSynergyNote,
      pvcAnime,
      pvcPromptTitle,
      pvcPerk,
      pvcCurse,
      pvcPressPct,
      pvcVerdict,
      httAnime,
      httHotTake,
      httMeterScore,
      httDefense,
      httProsecution,
      httVerdict,
      whoamiAnime,
      whoamiClues,
      whoamiPrompt,
    ]
  );

  const handleGeneratePair = useCallback(async () => {
    setRendering(true);
    try {
      if (usesExtendedRenderer) {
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
  }, [aspect, usesExtendedRenderer, buildExtendedPuzzleConfig, buildPuzzleConfig, onToast]);

  useEffect(() => {
    if (loadingSeason || items.length === 0) return;
    const t = window.setTimeout(() => {
      void handleGeneratePair();
    }, 240);
    return () => window.clearTimeout(t);
  }, [loadingSeason, items.length, handleGeneratePair]);

  const captionText = useMemo(() => {
    if (usesExtendedRenderer) {
      const extCfg = buildExtendedPuzzleConfig(aspect);
      if (!extCfg) return '';
      return buildCaptionForExtendedPuzzle(extCfg, socialHandle);
    }
    const cfg = buildPuzzleConfig(aspect);
    if (!cfg) return '';
    return buildSocialCaptionForPuzzle(cfg, socialHandle);
  }, [usesExtendedRenderer, buildExtendedPuzzleConfig, buildPuzzleConfig, aspect, socialHandle]);

  const handleRandomTargetAnime = () => {
    if (items.length === 0) return;
    const pick = items[Math.floor(Math.random() * Math.min(items.length, 36))];
    setTargetAnimeId(pick.id);
    applyClueDefaultsForAnime(pick);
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
        if (usesExtendedRenderer) {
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

  const smartFillPuzzleMeta = useMemo((): {
    label: string;
    subtitle: string;
  } => {
    switch (puzzleTab) {
      case 'poster_guess':
        return {
          label: 'توليد تحدي بوستر أو ظل عشوائي',
          subtitle: 'ينتقي أنمي مع نمط إخفاء (تمويه، قص مكبّر، بكسل، أو ظل) وزاوية جاهزة.',
        };
      case 'clue_riddle':
        return {
          label:
            clueVariant === 'emoji_focus'
              ? 'توليد لغز إيموجي عشوائي'
              : 'توليد لغز تلميحات وقصة عشوائي',
          subtitle:
            clueVariant === 'emoji_focus'
              ? 'يولّد 3–5 رموز تعبيرية مع تلميح الاستوديو أو السنة أو التصنيف.'
              : 'ينتقي أنمي بملخص عربي ويجهّز التلميحات والملخص المشطوب.',
        };
      case 'who_am_i_cards':
        return {
          label: 'توليد 5 بطاقات تلميح تنازلية',
          subtitle: 'ينشئ 5 أدلة متدرجة من الأصعب (5 نقاط) حتى الأسهل (نقطة واحدة).',
        };
      case 'odd_one_out_grid':
        return {
          label: 'توليد لغز الدخيل الذكي (2×2)',
          subtitle: 'يركّب 3 أعمال مشتركة + أنمي دخيل مع شرح سبب الاختلاف تلقائياً.',
        };
      case 'quick_trivia':
        return {
          label:
            qtStyle === 'quote'
              ? 'جلب اقتباس حقيقي وتوليد خيارات الاختبار'
              : qtStyle === 'true_false'
                ? 'توليد تحدي صح أم خطأ عشوائي'
                : 'توليد سؤال كويز سريع من قاعدة البيانات',
          subtitle:
            qtStyle === 'quote'
              ? 'يجلب اقتباساً عشوائياً ويترجمه ويكوّن 4 خيارات جاهزة للإجابة.'
              : qtStyle === 'true_false'
                ? 'يصيغ عبارة حقيقية أو خادعة عن الأنمي ببطاقتي ✓ و ✕.'
                : 'يصيغ سؤال اختيارات سريعة تلقائياً حول أنمي عشوائي.',
        };
      case 'budget_squad':
        return {
          label: 'توليد لوحة ميزانية 15$ وتشكيلة جاهزة',
          subtitle: 'يوزّع 15 أنمي على 5 فئات أسعار ($5 ← $1) ويقترح تشكيلة في الميزانية.',
        };
      case 'perk_vs_curse':
        return {
          label: 'سحب معضلة ميزة × لعنة جديدة',
          subtitle: 'يجلب معضلة أوتاكو مشوقة من بنك المعضلات مع نسبة التصويت والحكم.',
        };
      case 'hot_take_trial':
        return {
          label: 'توليد قضية محاكمة رأي ساخن',
          subtitle: 'يصيغ رأياً جدلياً لعمل عشوائي مع حجتي الدفاع والادعاء ومقياس الإدانة.',
        };
      case 'rank_three':
        return {
          label: 'توليد تحدي ترتيب 3 أنميات جديد',
          subtitle: 'يختار 3 أعمال عشوائية مع الترتيب الصحيح حسب التقييم أو الشعبية أو السنة.',
        };
      case 'bingo_3x3':
        return {
          label: 'تعبئة شبكة بينجو 3×3 عشوائية',
          subtitle: 'يملأ 9 مربعات بأنميات متنوعة ويحدد 3 اختيارات مميزة.',
        };
      case 'this_or_that':
        return {
          label: 'توليد 4 مواجهات هذا أم ذاك جديدة',
          subtitle: 'ينشئ 4 ثنائيات متنافسة بأسماء عشوائية سريعة.',
        };
      case 'tournament_bracket':
        return {
          label: `سحب قرعة بطولة (${bracketSize} أنميات) عشوائياً`,
          subtitle: 'يعيد توزيع المواجهات وتحديد الفائزين في الشجرة تلقائياً.',
        };
      default:
        return {
          label: 'توليد لغز عشوائي ذكي',
          subtitle: 'تعبئة تلقائية مناسبة لنمط اللعبة الحالي.',
        };
    }
  }, [puzzleTab, clueVariant, qtStyle, bracketSize]);

  const handleSmartFillPuzzle = useCallback(async () => {
    if (items.length === 0) return;
    setSmartFillLoading(true);
    try {
      const topPool = items.slice(0, Math.min(items.length, 48));

      if (puzzleTab === 'poster_guess') {
        const picked = pickRandomItems(topPool, 1, (x) => x.id === targetAnimeId)[0] ?? topPool[0];
        if (picked) {
          const modes: PosterDistortionMode[] = ['blur', 'zoom_crop', 'pixelate', 'silhouette'];
          const nextMode = modes[Math.floor(Math.random() * modes.length)];
          setTargetAnimeId(picked.id);
          setDistortionMode(nextMode);
          setIntensity(nextMode === 'silhouette' ? 88 : nextMode === 'zoom_crop' ? 76 : 62);
          setCropAnchorX(Number((0.35 + Math.random() * 0.3).toFixed(2)));
          setCropAnchorY(Number((0.2 + Math.random() * 0.3).toFixed(2)));
          applyClueDefaultsForAnime(picked);
          onToast('success', `تم توليد لغز بوستر لـ "${getDisplayTitle(picked).primary}".`);
        }
        return;
      }

      if (puzzleTab === 'clue_riddle') {
        const withSynopsis = topPool.filter((x) => Boolean(x.arabicSynopsis?.trim()));
        const candidatePool =
          clueVariant === 'dossier' && withSynopsis.length > 1 ? withSynopsis : topPool;
        const picked = pickRandomItems(candidatePool, 1, (x) => x.id === targetAnimeId)[0] ?? topPool[0];
        if (picked) {
          setTargetAnimeId(picked.id);
          applyClueDefaultsForAnime(picked);
          if (clueVariant === 'emoji_focus') {
            const hints: EmojiHintType[] = ['studio', 'year', 'genre'];
            setEmHintType(hints[Math.floor(Math.random() * hints.length)]);
          }
          onToast('success', `تم توليد لغز التلميحات لـ "${getDisplayTitle(picked).primary}".`);
        }
        return;
      }

      if (puzzleTab === 'who_am_i_cards') {
        const picked = pickRandomItems(topPool, 1, (x) => x.id === whoamiAnimeId)[0] ?? topPool[0];
        if (picked) {
          applySmartWhoAmIForAnime(picked);
          onToast('success', `تم توليد بطاقات "من أنا؟" لـ "${getDisplayTitle(picked).primary}".`);
        }
        return;
      }

      if (puzzleTab === 'rank_three') {
        const metrics: RankThreeMetric[] = ['score', 'popularity', 'year'];
        const nextMetric = metrics[(metrics.indexOf(rtMetric) + 1) % metrics.length];
        setRtMetric(nextMetric);
        const shuffledPool = pickRandomItems(topPool, Math.min(topPool.length, 24));
        applySmartRankThree(shuffledPool, nextMetric);
        onToast('success', 'تم توليد تحدي ترتيب 3 أنميات جديد.');
        return;
      }

      if (puzzleTab === 'odd_one_out_grid') {
        const crits: OddOneOutCriterion[] = ['studio', 'genre', 'year'];
        const curIdx = crits.indexOf(oddCrit as 'studio' | 'genre' | 'year');
        const nextCrit = crits[(curIdx === -1 ? 0 : curIdx + 1) % crits.length];
        setOddCrit(nextCrit);
        const shuffledPool = pickRandomItems(topPool, Math.min(topPool.length, 32));
        applySmartOddGrid(shuffledPool, nextCrit);
        onToast('success', 'تم توليد شبكة دخيل جديدة مع السبب.');
        return;
      }

      if (puzzleTab === 'quick_trivia') {
        if (qtStyle === 'quote') {
          const q = await fetchRandomAnimeQuote({
            preferArabic: true,
            excludeText: qtQuestion,
            catalog: items,
          });
          const distractorPool = pickRandomItems(
            topPool,
            6,
            (a) =>
              getDisplayTitle(a).primary.toLowerCase() === q.animeTitle.toLowerCase() ||
              (a.title.english || '').toLowerCase() === q.animeTitle.toLowerCase()
          );
          const distractors = distractorPool
            .map((d) => getDisplayTitle(d).primary)
            .filter((t) => t && t !== q.animeTitle)
            .slice(0, 3);
          while (distractors.length < 3) {
            const extras = ['One Piece', 'Naruto', 'Attack on Titan', 'Jujutsu Kaisen', 'Death Note'];
            const nextExtra = extras.find((e) => e !== q.animeTitle && !distractors.includes(e));
            if (!nextExtra) break;
            distractors.push(nextExtra);
          }
          const combined = [
            { label: q.animeTitle, isCorrect: true },
            ...distractors.map((label) => ({ label, isCorrect: false })),
          ];
          for (let i = combined.length - 1; i > 0; i -= 1) {
            const j = Math.floor(Math.random() * (i + 1));
            [combined[i], combined[j]] = [combined[j], combined[i]];
          }
          const correctIndex = Math.max(
            0,
            combined.findIndex((c) => c.isCorrect)
          ) as 0 | 1 | 2 | 3;

          const matchedCatalog = items.find(
            (a) =>
              (a.title.english || '').toLowerCase().includes(q.searchTitle.toLowerCase()) ||
              (a.title.romaji || '').toLowerCase().includes(q.searchTitle.toLowerCase())
          );
          if (matchedCatalog) setQtAnimeId(matchedCatalog.id);
          setQtQuestion(`"${q.quoteAr}"`);
          setQtQuoteSpeaker(q.characterName);
          setQtOptions([
            combined[0]?.label || q.animeTitle,
            combined[1]?.label || 'One Piece',
            combined[2]?.label || 'Naruto',
            combined[3]?.label || 'Death Note',
          ]);
          setQtCorrectIdx(correctIndex);
          setQtExplanation(`القائل: ${q.characterName} — من أنمي ${q.animeTitle} (${q.sourceLabel}).`);
          onToast('success', `تم جلب اختبار اقتباس حي (${q.characterName}).`);
          return;
        }

        const picked = pickRandomItems(topPool, 1, (x) => x.id === qtAnimeId)[0] ?? topPool[0];
        if (picked) {
          setQtAnimeId(picked.id);
          applySmartQuickTrivia(picked, qtStyle, topPool);
          onToast('success', `تم توليد سؤال سريع لـ "${getDisplayTitle(picked).primary}".`);
        }
        return;
      }

      if (puzzleTab === 'budget_squad') {
        const shuffledPool = pickRandomItems(topPool, Math.min(topPool.length, 36));
        applySmartBudgetSquad(shuffledPool);
        onToast('success', 'تم توليد لوحة ميزانية 15$ جديدة بـ 15 عملاً.');
        return;
      }

      if (puzzleTab === 'perk_vs_curse') {
        const dilemma = fetchRandomPerkVsCurseDilemma(items, pvcPerk);
        if (dilemma.matchedAnime) setPvcAnimeId(dilemma.matchedAnime.id);
        setPvcPerk(dilemma.perkText);
        setPvcCurse(dilemma.curseText);
        setPvcPressPct(dilemma.pressPct);
        setPvcVerdict(dilemma.verdictNote);
        onToast('success', 'تم سحب معضلة جديدة (ميزة × لعنة).');
        return;
      }

      if (puzzleTab === 'hot_take_trial') {
        const picked = pickRandomItems(topPool, 1, (x) => x.id === httAnimeId)[0] ?? topPool[0];
        if (picked) {
          applySmartHotTakeForAnime(picked);
          onToast('success', `تم توليد قضية محاكمة لـ "${getDisplayTitle(picked).primary}".`);
        }
        return;
      }

      if (puzzleTab === 'bingo_3x3') {
        const picked = pickRandomItems(topPool, 9);
        setBingoIds(picked.map((i) => i.id));
        const pickIndices = pickRandomItems([0, 1, 2, 3, 4, 5, 6, 7, 8], 3);
        setBingoPicks(pickIndices);
        onToast('success', 'تم توليد لوحة بينغو 3×3 عشوائية.');
        return;
      }

      if (puzzleTab === 'this_or_that') {
        const shuffled = pickRandomItems(topPool, 8);
        const next: Array<{ a: number; b: number; pick: 'A' | 'B' | null }> = [];
        for (let i = 0; i < Math.min(4, Math.floor(shuffled.length / 2)); i++) {
          next.push({
            a: shuffled[i * 2].id,
            b: shuffled[i * 2 + 1].id,
            pick: Math.random() > 0.5 ? 'A' : 'B',
          });
        }
        setMatchupIds(next);
        onToast('success', 'تم توليد 4 مواجهات عشوائية جديدة.');
        return;
      }

      if (puzzleTab === 'tournament_bracket') {
        setupTournamentFromPool(items, bracketSize, true);
        onToast('success', `تم سحب قرعة بطولة (${bracketSize} أنميات) عشوائياً.`);
      }
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر توليد اللغز عشوائياً.');
    } finally {
      setSmartFillLoading(false);
    }
  }, [
    items,
    puzzleTab,
    targetAnimeId,
    clueVariant,
    applyClueDefaultsForAnime,
    onToast,
    whoamiAnimeId,
    applySmartWhoAmIForAnime,
    rtMetric,
    applySmartRankThree,
    oddCrit,
    applySmartOddGrid,
    qtStyle,
    qtQuestion,
    qtAnimeId,
    applySmartQuickTrivia,
    applySmartBudgetSquad,
    pvcPerk,
    httAnimeId,
    applySmartHotTakeForAnime,
    setupTournamentFromPool,
    bracketSize,
  ]);

  const { suggestedQueueTitle, queueAnimeTitles, compactConfigJson } = useMemo(() => {
    let title = 'لغز OtakuFlQma';
    let picked: AnimeItem[] = [];
    if ((puzzleTab === 'poster_guess' || puzzleTab === 'clue_riddle') && targetAnime) {
      const label =
        puzzleTab === 'poster_guess'
          ? 'تخمين بوستر'
          : clueVariant === 'emoji_focus'
            ? 'لغز إيموجي'
            : 'لغز تلميحات';
      title = `${label}: ${getDisplayTitle(targetAnime).primary}`;
      picked = [targetAnime];
    } else if (puzzleTab === 'who_am_i_cards' && whoamiAnime) {
      title = `من أنا؟: ${getDisplayTitle(whoamiAnime).primary}`;
      picked = [whoamiAnime];
    } else if (puzzleTab === 'rank_three' && rtIds) {
      title = rtPrompt.slice(0, 90);
      picked = rtIds.map((id) => itemMap.get(id)).filter((x): x is AnimeItem => Boolean(x));
    } else if (puzzleTab === 'odd_one_out_grid' && oddGridIds) {
      title = oddGridPrompt;
      picked = oddGridIds.map((id) => itemMap.get(id)).filter((x): x is AnimeItem => Boolean(x));
    } else if (puzzleTab === 'budget_squad') {
      title = budgetHeadline.slice(0, 90);
      picked = budgetTierIds
        .flat()
        .map((id) => itemMap.get(id))
        .filter((x): x is AnimeItem => Boolean(x));
    } else if (puzzleTab === 'perk_vs_curse') {
      title = `${pvcPromptTitle}: ${pvcPerk.slice(0, 56)}`;
      picked = pvcAnime ? [pvcAnime] : [];
    } else if (puzzleTab === 'hot_take_trial' && httAnime) {
      title = `محاكمة: ${getDisplayTitle(httAnime).primary} (${httMeterScore}/10)`;
      picked = [httAnime];
    } else if (puzzleTab === 'bingo_3x3') {
      title = bingoTitle;
      picked = bingoIds.map((id) => itemMap.get(id)).filter((x): x is AnimeItem => Boolean(x));
    } else if (puzzleTab === 'tournament_bracket') {
      title = `${bracketTitle} (${bracketSize})`;
      picked = bracketItems;
    } else if (puzzleTab === 'quick_trivia') {
      title = qtQuestion.slice(0, 90);
      picked = qtAnime ? [qtAnime] : [];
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
    clueVariant,
    targetAnime,
    whoamiAnime,
    rtIds,
    rtPrompt,
    oddGridIds,
    oddGridPrompt,
    itemMap,
    budgetHeadline,
    budgetTierIds,
    pvcPromptTitle,
    pvcPerk,
    pvcAnime,
    httAnime,
    httMeterScore,
    bingoTitle,
    bingoIds,
    bracketTitle,
    bracketSize,
    bracketItems,
    qtQuestion,
    qtAnime,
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
    <div className="min-w-0 space-y-4 sm:space-y-6 pb-4 md:pb-0">
      {/* Header & Game Tabs */}
      <div className="flex flex-col gap-3 sm:gap-4 border-b border-[#101318]/10 pb-3.5 sm:pb-5 dark:border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-extrabold text-[#101318] dark:text-white">
              صانع ألعاب وألغاز الأنمي (السؤال + الإجابة)
            </h1>
            <p className="mt-1 hidden text-xs text-[#4B5563] sm:block dark:text-[#BEBBB5]">
              12 لعبة وتحدي أنمي متفرد: كوّن فريقك بـ15$، تضغط الزر؟، محاكمة رأي، من أنا، الدخيل، كويز وصح/خطأ، وبطولات.
            </p>
          </div>

          <div className="flex w-full sm:w-auto flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-[#101318]/15 bg-[#EBEEF3] p-0.5 dark:border-white/15 dark:bg-[#181B22]">
              <button
                type="button"
                onClick={() => setSeasonMode('single')}
                className={`min-h-[38px] sm:min-h-0 rounded-md px-2.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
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
                className={`min-h-[38px] sm:min-h-0 inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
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
                className="min-h-[40px] sm:min-h-0 flex-1 sm:flex-initial rounded-lg border border-[#101318]/15 bg-white px-3 py-2 text-xs font-bold text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#181B22] dark:text-white"
              >
                {seasons.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.labelAr} ({s.labelEn})
                  </option>
                ))}
              </select>
            )}

            <span className="font-mono-nums inline-flex min-h-[38px] sm:min-h-0 items-center rounded-lg border border-[#101318]/12 bg-white px-2.5 py-1.5 sm:py-2 text-[11px] font-bold text-[#4B5563] dark:border-white/12 dark:bg-[#181B22] dark:text-[#BEBBB5]">
              {items.length} أنمي
            </span>
          </div>
        </div>

        <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto overscroll-x-contain rounded-xl bg-[#EBEEF3] p-1.5 md:flex-wrap dark:bg-[#181B22]">
          {PUZZLE_TABS.map(({ id, label, Icon }) => {
            const active = puzzleTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setPuzzleTab(id)}
                className={`inline-flex min-h-[44px] md:min-h-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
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
            canUndo={styleHistory.canUndo}
            canRedo={styleHistory.canRedo}
            onUndo={styleHistory.undo}
            onRedo={styleHistory.redo}
            contentSlot={
              <div className="space-y-4">
                {/* Per-Puzzle Contextual Smart Random Fill / Live Quote Fetch */}
                <div className="rounded-xl border border-[#D4AF37]/45 bg-gradient-to-l from-[#D4AF37]/12 via-[#E60066]/8 to-transparent p-3 dark:from-[#D4AF37]/15 dark:via-[#E60066]/10">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-extrabold text-[#101318] dark:text-white flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" />
                        <span>ملء عشوائي / توليد ذكي للعبة</span>
                      </p>
                      <p className="mt-0.5 text-[10px] text-[#4B5563] dark:text-[#BEBBB5]">
                        {smartFillPuzzleMeta.subtitle}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSmartFillPuzzle()}
                      disabled={smartFillLoading}
                      className="inline-flex min-h-[42px] sm:min-h-[38px] w-full sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#101318] px-3 py-2 text-[11px] font-extrabold text-[#F2D27A] shadow-sm transition hover:bg-[#1E2430] disabled:opacity-60 dark:bg-[#D4AF37] dark:text-[#101318] dark:hover:bg-[#E7C658]"
                    >
                      {smartFillLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      <span>{smartFillLoading ? 'جارٍ التوليد...' : smartFillPuzzleMeta.label}</span>
                    </button>
                  </div>
                </div>
          {/* Unified Game: Odd One Out Detective Grid (Studio / Genre / Year / Custom) */}
          {puzzleTab === 'odd_one_out_grid' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold">معيار التجميع (3 متشابهين + 1 دخيل)</span>
                {oddCrit !== 'custom' && (
                  <button
                    type="button"
                    onClick={() => applySmartOddGrid(items, oddCrit)}
                    className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>توليد ذكي</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {ODD_CRITERION_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setOddCrit(opt.id);
                      if (opt.id !== 'custom') applySmartOddGrid(items, opt.id);
                    }}
                    className={`min-h-[42px] sm:min-h-[40px] rounded-lg border px-2 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
                      oddCrit === opt.id
                        ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                        : 'border-[#101318]/12 dark:border-white/12'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {oddCrit === 'custom' && (
                <div>
                  <label className="mb-1 block text-xs font-bold">العامل المشترك بين الثلاثة (يظهر بالتلميح والحل)</label>
                  <input
                    type="text"
                    value={oddGridSharedLabel}
                    onChange={(e) => setOddGridSharedLabel(e.target.value)}
                    placeholder="مثال: نفس المخرج أو نفس استوديو الموسيقى"
                    className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 gap-2">
                {([0, 1, 2, 3] as const).map((idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setOddGridIndex(idx)}
                      className={`min-h-[42px] sm:min-h-0 shrink-0 rounded-lg border px-2.5 py-2 text-[11px] font-bold whitespace-nowrap ${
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
                      className="min-w-0 flex-1 rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs font-semibold dark:border-white/15 dark:bg-[#101318]"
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
              <label className="inline-flex min-h-[42px] md:min-h-0 items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={oddGridShowTitles}
                  onChange={(e) => setOddGridShowTitles(e.target.checked)}
                />
                <span>إظهار أسماء الأنميات في شريحة السؤال</span>
              </label>
            </div>
          )}

          {/* Unified Quiz: MCQ / True-False / Live Quote */}
          {puzzleTab === 'quick_trivia' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#EBEEF3] p-1 dark:bg-[#101318]">
                  {(
                    [
                      { id: 'trivia', label: 'اختيار من متعدد' },
                      { id: 'true_false', label: 'صح أم خطأ ✓✕' },
                      { id: 'quote', label: 'اقتباس 💬' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setQtStyle(m.id);
                        if (qtAnime) applySmartQuickTrivia(qtAnime, m.id, items);
                      }}
                      className={`min-h-[38px] sm:min-h-0 rounded-md px-2.5 py-1.5 text-[11px] font-bold whitespace-nowrap transition-colors ${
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
                  className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A] whitespace-nowrap"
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

              <label className="inline-flex min-h-[42px] md:min-h-0 items-center gap-2 text-xs font-semibold cursor-pointer">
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
                placeholder={
                  qtStyle === 'quote'
                    ? 'نص الاقتباس أو اللقطة...'
                    : qtStyle === 'true_false'
                      ? 'اكتب العبارة المراد التحقق منها (صح أم خطأ)...'
                      : 'نص السؤال...'
                }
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
                <label className="block text-xs font-bold">
                  {qtStyle === 'true_false'
                    ? 'الإجابة الصحيحة (صح ✓ أم خطأ ✕)'
                    : 'الخيارات (A / B / C / D) وتحديد الصحيح'}
                </label>
                {(qtStyle === 'true_false' ? ([0, 1] as const) : ([0, 1, 2, 3] as const)).map((idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setQtCorrectIdx(idx)}
                      className={`min-h-[42px] sm:min-h-0 shrink-0 rounded-lg border px-3 sm:px-2.5 py-1.5 font-mono-nums text-xs font-bold whitespace-nowrap ${
                        qtCorrectIdx === idx
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                          : 'border-[#101318]/12 text-[#646B7A] dark:border-white/12'
                      }`}
                    >
                      {qtStyle === 'true_false' ? (idx === 0 ? 'صح ✓' : 'خطأ ✕') : ['A', 'B', 'C', 'D'][idx]}{' '}
                      {qtStyle !== 'true_false' && qtCorrectIdx === idx ? '✓' : ''}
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
                  className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>توليد مجموعة عشوائية</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {RANK_METRIC_OPTIONS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setRtMetric(m.id);
                      applySmartRankThree(items, m.id);
                    }}
                    className={`min-h-[42px] sm:min-h-0 rounded-lg border px-2 py-2 text-[11px] font-bold transition-colors whitespace-nowrap ${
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
                    <span className="inline-flex h-10 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg bg-[#E60066] text-xs font-bold text-white">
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
                      className="min-w-0 flex-1 rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-1.5 text-xs font-semibold dark:border-white/15 dark:bg-[#101318]"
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
                          className="inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded p-1 hover:bg-[#EBEEF3] disabled:opacity-30 dark:hover:bg-white/10"
                        >
                          <ArrowUp className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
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
                          className="inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded p-1 hover:bg-[#EBEEF3] disabled:opacity-30 dark:hover:bg-white/10"
                        >
                          <ArrowDown className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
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
                <label className="inline-flex min-h-[42px] md:min-h-0 items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={rtShowTitles} onChange={(e) => setRtShowTitles(e.target.checked)} />
                  <span>إظهار الأسماء في السؤال</span>
                </label>
                <label className="inline-flex min-h-[42px] md:min-h-0 items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={rtShowMetric} onChange={(e) => setRtShowMetric(e.target.checked)} />
                  <span>إظهار القيمة/الرقم في الحل</span>
                </label>
              </div>
            </div>
          )}

          {/* 1. Poster Guess & Silhouette / 2. Unified Clue & Emoji Riddle */}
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
                          className={`min-h-[42px] sm:min-h-0 rounded-lg border px-2.5 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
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

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
                        <option value="للمحترفين">للمحترفين</option>
                      </select>
                    </div>
                    <div className="flex items-end pb-1">
                      <label className="inline-flex min-h-[42px] md:min-h-0 items-center gap-2 text-xs font-semibold cursor-pointer">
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
                    <label className="mb-1.5 block text-xs font-bold">أسلوب عرض اللغز</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setClueVariant('dossier')}
                        className={`min-h-[42px] sm:min-h-[38px] rounded-lg border px-2 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
                          clueVariant === 'dossier'
                            ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                            : 'border-[#101318]/12 dark:border-white/12'
                        }`}
                      >
                        التلميحات والقصة المشفرة
                      </button>
                      <button
                        type="button"
                        onClick={() => setClueVariant('emoji_focus')}
                        className={`min-h-[42px] sm:min-h-[38px] rounded-lg border px-2 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
                          clueVariant === 'emoji_focus'
                            ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                            : 'border-[#101318]/12 dark:border-white/12'
                        }`}
                      >
                        بطاقة الإيموجي العملاقة
                      </button>
                    </div>
                  </div>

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
                      className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-lg dark:border-white/15 dark:bg-[#101318]"
                    />
                  </div>

                  {clueVariant === 'emoji_focus' ? (
                    <>
                      <div>
                        <label className="mb-1.5 block text-xs font-bold">التلميح أسفل البطاقات</label>
                        <div className="flex flex-wrap gap-1.5">
                          {EMOJI_HINT_TYPES.map((ht) => (
                            <button
                              key={ht.id}
                              type="button"
                              onClick={() => setEmHintType(ht.id)}
                              className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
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
                    </>
                  ) : (
                    <>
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
                </>
              )}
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

              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {Array.from({ length: 9 }).map((_, idx) => {
                  const picked = bingoPicks.includes(idx);
                  return (
                    <div key={idx} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleBingoPick(idx)}
                        className={`min-h-[42px] sm:min-h-0 shrink-0 rounded-lg border px-3 sm:px-2.5 py-1.5 text-[11px] font-bold ${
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
                        className="min-w-0 flex-1 rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#101318]"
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

              <div className="flex flex-wrap gap-4 text-xs font-semibold">
                <label className="inline-flex min-h-[42px] md:min-h-0 items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={bingoShowTitles} onChange={(e) => setBingoShowTitles(e.target.checked)} />
                  <span>عرض العناوين</span>
                </label>
                <label className="inline-flex min-h-[42px] md:min-h-0 items-center gap-2 cursor-pointer">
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
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setMatchupIds((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, pick: 'A' } : x))
                            )
                          }
                          className={`min-h-[36px] sm:min-h-0 rounded px-2.5 py-1 sm:py-0.5 ${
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
                          className={`min-h-[36px] sm:min-h-0 rounded px-2.5 py-1 sm:py-0.5 ${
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
                          className={`min-h-[38px] sm:min-h-0 flex-1 truncate rounded px-2 py-1.5 sm:py-1 text-[11px] font-bold text-right ${
                            winner === sA ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/50' : 'bg-[#F6F7F9] dark:bg-[#101318]'
                          }`}
                        >
                          {sA + 1}. {aItem ? getDisplayTitle(aItem).primary : '...'}
                        </button>
                        <span className="text-[10px] font-black text-[#E60066]">VS</span>
                        <button
                          type="button"
                          onClick={() => selectR1Winner(mIdx, sB)}
                          className={`min-h-[38px] sm:min-h-0 flex-1 truncate rounded px-2 py-1.5 sm:py-1 text-[11px] font-bold text-right ${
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

          {/* Creative Game 1: Budget Squad ($15 Draft Board) */}
          {puzzleTab === 'budget_squad' && (() => {
            const budgetSpent = budgetPickedSlots.reduce((sum, s) => sum + (5 - s.tierIndex), 0);
            const overBudget = budgetSpent > 15;
            return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`rounded-lg border px-2.5 py-1 font-mono-nums text-xs font-extrabold ${
                      overBudget
                        ? 'border-rose-500/60 bg-rose-500/15 text-rose-600 dark:text-rose-300'
                        : 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    المصروف المختار: ${budgetSpent} / $15
                  </span>
                  <button
                    type="button"
                    onClick={() => applySmartBudgetSquad(items)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                  >
                    <Shuffle className="h-3 w-3" />
                    <span>توزيع 15 أنمي عشوائياً</span>
                  </button>
                </div>

                <input
                  type="text"
                  value={budgetHeadline}
                  onChange={(e) => setBudgetHeadline(e.target.value)}
                  placeholder="عنوان التحدي (مثال: كوّن أقوى قائمة مشاهدة بـ 15$)"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />

                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-0.5">
                  {[5, 4, 3, 2, 1].map((price, tIdx) => {
                    const rowIds = budgetTierIds[tIdx] ?? [];
                    return (
                      <div
                        key={price}
                        className="rounded-xl border border-[#101318]/10 bg-[#F6F7F9] p-2.5 space-y-1.5 dark:border-white/10 dark:bg-[#101318]"
                      >
                        <div className="flex items-center justify-between text-[11px] font-extrabold text-[#9A721E] dark:text-[#F2D27A]">
                          <span className="font-mono-nums">فئة ${price}</span>
                          <span className="text-[10px] font-normal text-[#646B7A] dark:text-[#9CA3AF]">
                            اضغط ✓ لتحديد اختيار الاستوديو في شريحة الحل
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          {[0, 1, 2].map((cIdx) => {
                            const selectedId =
                              rowIds[cIdx] ?? items[(tIdx * 3 + cIdx) % Math.max(1, items.length)]?.id ?? '';
                            const isPicked = budgetPickedSlots.some(
                              (s) => s.tierIndex === tIdx && s.colIndex === cIdx
                            );
                            return (
                              <div key={cIdx} className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setBudgetPickedSlots((prev) => {
                                      const exists = prev.some(
                                        (s) => s.tierIndex === tIdx && s.colIndex === cIdx
                                      );
                                      if (exists) {
                                        return prev.filter(
                                          (s) => !(s.tierIndex === tIdx && s.colIndex === cIdx)
                                        );
                                      }
                                      return [...prev, { tierIndex: tIdx, colIndex: cIdx }];
                                    })
                                  }
                                  className={`min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 shrink-0 rounded-lg border px-2 py-1.5 text-xs sm:text-[11px] font-bold ${
                                    isPicked
                                      ? 'border-emerald-500 bg-emerald-500 text-white'
                                      : 'border-[#101318]/15 bg-white text-[#646B7A] dark:border-white/15 dark:bg-[#181B22]'
                                  }`}
                                >
                                  {isPicked ? '✓' : '+'}
                                </button>
                                <select
                                  value={selectedId}
                                  onChange={(e) => {
                                    const val = Number(e.target.value);
                                    setBudgetTierIds((prev) => {
                                      const next = [0, 1, 2, 3, 4].map((r) => [
                                        ...(prev[r] ?? [
                                          items[(r * 3) % items.length]?.id ?? val,
                                          items[(r * 3 + 1) % items.length]?.id ?? val,
                                          items[(r * 3 + 2) % items.length]?.id ?? val,
                                        ]),
                                      ]);
                                      next[tIdx][cIdx] = val;
                                      return next;
                                    });
                                  }}
                                  className="flex-1 min-w-0 rounded-lg border border-[#101318]/12 bg-white px-2 py-1.5 text-xs dark:border-white/12 dark:bg-[#181B22]"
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
                      </div>
                    );
                  })}
                </div>

                <textarea
                  rows={2}
                  value={budgetSynergyNote}
                  onChange={(e) => setBudgetSynergyNote(e.target.value)}
                  placeholder="سبب اختيار هذه التشكيلة (يظهر في شريحة الإجابة)"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
              </div>
            );
          })()}

          {/* Creative Game 2: Perk vs Curse ("Would you press the button?") */}
          {puzzleTab === 'perk_vs_curse' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold">معضلة الأوتاكو (ميزة مغرية × لعنة مزعجة)</span>
                <button
                  type="button"
                  onClick={() => {
                    const d = fetchRandomPerkVsCurseDilemma(items, pvcPerk);
                    if (d.matchedAnime) setPvcAnimeId(d.matchedAnime.id);
                    setPvcPerk(d.perkText);
                    setPvcCurse(d.curseText);
                    setPvcPressPct(d.pressPct);
                    setPvcVerdict(d.verdictNote);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>معضلة جديدة</span>
                </button>
              </div>

              <input
                type="text"
                value={pvcPromptTitle}
                onChange={(e) => setPvcPromptTitle(e.target.value)}
                placeholder="عنوان التحدي"
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />

              <div>
                <label className="mb-1 block text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  الميزة (الجانب الأخضر ✓)
                </label>
                <textarea
                  rows={2}
                  value={pvcPerk}
                  onChange={(e) => setPvcPerk(e.target.value)}
                  className="w-full rounded-lg border border-emerald-500/35 bg-emerald-500/5 px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-rose-700 dark:text-rose-300">
                  اللعنة / الثمن (الجانب الأحمر ✕)
                </label>
                <textarea
                  rows={2}
                  value={pvcCurse}
                  onChange={(e) => setPvcCurse(e.target.value)}
                  className="w-full rounded-lg border border-rose-500/35 bg-rose-500/5 px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold">
                  نسبة الذين ضغطوا الزر في شريحة النتيجة ({pvcPressPct}% نعم · {100 - pvcPressPct}% لا)
                </label>
                <input
                  type="range"
                  min={10}
                  max={90}
                  value={pvcPressPct}
                  onChange={(e) => setPvcPressPct(Number(e.target.value))}
                  className="w-full accent-[#E60066]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold">أنمي مرتبط بالخلفية (اختياري)</label>
                <select
                  value={pvcAnime?.id ?? ''}
                  onChange={(e) => setPvcAnimeId(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold dark:border-white/15 dark:bg-[#101318]"
                >
                  {items.slice(0, 120).map((it) => (
                    <option key={it.id} value={it.id}>
                      {formatItemOptionLabel(it)}
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                rows={2}
                value={pvcVerdict}
                onChange={(e) => setPvcVerdict(e.target.value)}
                placeholder="تعليق الحكم في الشريحة الثانية"
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />
            </div>
          )}

          {/* Creative Game 3: Hot Take Trial (1..10 Meter) */}
          {puzzleTab === 'hot_take_trial' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold">الأنمي موضوع المحاكمة</label>
                <button
                  type="button"
                  onClick={() => {
                    if (items.length === 0) return;
                    const pick = items[Math.floor(Math.random() * Math.min(items.length, 40))];
                    applySmartHotTakeForAnime(pick);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>قضية عشوائية</span>
                </button>
              </div>

              <select
                value={httAnime?.id ?? ''}
                onChange={(e) => {
                  const found = itemMap.get(Number(e.target.value));
                  if (found) applySmartHotTakeForAnime(found);
                }}
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold dark:border-white/15 dark:bg-[#101318]"
              >
                {items.slice(0, 120).map((it) => (
                  <option key={it.id} value={it.id}>
                    {formatItemOptionLabel(it)}
                  </option>
                ))}
              </select>

              <div>
                <label className="mb-1 block text-xs font-bold">الرأي الجدلي الساخن (Hot Take)</label>
                <textarea
                  rows={2}
                  value={httHotTake}
                  onChange={(e) => setHttHotTake(e.target.value)}
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold">
                  مقياس حرارة الجدل في شريحة الحكم ({httMeterScore} / 10)
                </label>
                <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5 sm:gap-1">
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setHttMeterScore(val)}
                      className={`min-h-[42px] sm:min-h-0 rounded-md py-2 sm:py-1.5 font-mono-nums text-xs sm:text-[11px] font-extrabold border transition-colors ${
                        httMeterScore === val
                          ? 'border-[#E60066] bg-[#E60066] text-white'
                          : val <= httMeterScore
                            ? 'border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : 'border-[#101318]/12 dark:border-white/12'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2">
                <textarea
                  rows={2}
                  value={httDefense}
                  onChange={(e) => setHttDefense(e.target.value)}
                  placeholder="حجة الدفاع (منطقي)"
                  className="w-full rounded-lg border border-emerald-500/35 bg-emerald-500/5 px-3 py-2 text-xs"
                />
                <textarea
                  rows={2}
                  value={httProsecution}
                  onChange={(e) => setHttProsecution(e.target.value)}
                  placeholder="حجة المعارضة (جريمة بحق الأنمي)"
                  className="w-full rounded-lg border border-rose-500/35 bg-rose-500/5 px-3 py-2 text-xs"
                />
              </div>

              <input
                type="text"
                value={httVerdict}
                onChange={(e) => setHttVerdict(e.target.value)}
                placeholder="حكم المحكمة النهائي"
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />
            </div>
          )}

          {/* Creative Game 4: Who Am I? (5 Progressive Clue Cards) */}
          {puzzleTab === 'who_am_i_cards' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold">الأنمي السري المطلوب كشفه</label>
                <button
                  type="button"
                  onClick={() => {
                    if (items.length === 0) return;
                    const pick = items[Math.floor(Math.random() * Math.min(items.length, 40))];
                    applySmartWhoAmIForAnime(pick);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Shuffle className="h-3 w-3" />
                  <span>أنمي عشوائي</span>
                </button>
              </div>

              <select
                value={whoamiAnime?.id ?? ''}
                onChange={(e) => {
                  const found = itemMap.get(Number(e.target.value));
                  if (found) applySmartWhoAmIForAnime(found);
                }}
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold dark:border-white/15 dark:bg-[#101318]"
              >
                {items.slice(0, 120).map((it) => (
                  <option key={it.id} value={it.id}>
                    {formatItemOptionLabel(it)}
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={whoamiPrompt}
                onChange={(e) => setWhoamiPrompt(e.target.value)}
                placeholder="عنوان التحدي"
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />

              <div className="space-y-2">
                <label className="block text-xs font-bold">التلميحات الخمسة (من الأصعب 5 نقاط للأسهل نقطة 1)</label>
                {(['5 نقاط', '4 نقاط', '3 نقاط', 'نقطتان', 'نقطة 1'] as const).map((ptsLabel, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <span className="shrink-0 w-14 text-center rounded-lg border border-[#D4AF37]/45 bg-[#D4AF37]/10 px-1.5 py-1.5 text-[10px] font-extrabold text-[#9A721E] dark:text-[#F2D27A]">
                      {ptsLabel}
                    </span>
                    <input
                      type="text"
                      value={whoamiClues[idx] ?? ''}
                      onChange={(e) =>
                        setWhoamiClues((prev) => {
                          const next = [...prev] as [string, string, string, string, string];
                          next[idx] = e.target.value;
                          return next;
                        })
                      }
                      className="flex-1 rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#101318]"
                    />
                  </div>
                ))}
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleDownloadSlide('question')}
                disabled={!renderedPair || rendering}
                className="inline-flex min-h-[44px] sm:min-h-0 items-center justify-center gap-1.5 rounded-xl border border-[#101318]/15 px-3 py-2 text-xs font-bold hover:border-[#E60066] dark:border-white/15"
              >
                <Download className="h-3.5 w-3.5" />
                <span>تحميل السؤال فقط</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadSlide('answer')}
                disabled={!renderedPair || rendering}
                className="inline-flex min-h-[44px] sm:min-h-0 items-center justify-center gap-1.5 rounded-xl border border-emerald-500/45 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>تحميل الإجابة فقط</span>
              </button>
            </div>

            {captionText && (
              <MultiPlatformCaptionBox
                baseCaption={captionText}
                headline="تحدي ألغاز الأنمي"
                kindLabel="ألغاز وتحديات أنمي"
                socialHandle={socialHandle}
                onToast={(_k, m) => onToast(_k === 'error' ? 'error' : 'success', m)}
              />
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
          } order-1 xl:order-2 min-w-0 max-w-full flex flex-col items-center rounded-2xl border border-[#101318]/10 bg-[#EBEEF3] p-2.5 sm:p-5 lg:p-7 dark:border-white/10 dark:bg-[#14171F]`}
        >
          <div className="mb-3 sm:mb-4 flex flex-wrap w-full items-center justify-between gap-2">
            <div className="inline-flex w-full sm:w-auto items-center gap-1 rounded-xl bg-white p-1 dark:bg-[#181B22]">
              <button
                type="button"
                onClick={() => setActiveSlideRole('question')}
                className={`min-h-[42px] sm:min-h-0 flex-1 sm:flex-initial rounded-lg px-3.5 py-2 sm:py-1.5 text-xs font-bold transition-colors ${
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
                className={`min-h-[42px] sm:min-h-0 flex-1 sm:flex-initial rounded-lg px-3.5 py-2 sm:py-1.5 text-xs font-bold transition-colors ${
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
            <div className="flex h-[280px] sm:h-[460px] w-full max-w-[440px] animate-pulse items-center justify-center rounded-2xl bg-white/60 dark:bg-white/[0.04]">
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
                  className={`${focusMode ? 'studio-preview-img-focus' : 'studio-preview-img'} block h-auto max-w-full w-auto object-contain`}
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
            <div className="flex h-[280px] sm:h-[440px] w-full max-w-[440px] items-center justify-center rounded-2xl border border-dashed border-[#101318]/20 text-xs text-[#646B7A] dark:border-white/15">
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

          {/* Mobile & Tablet Quick Save, ZIP & Queue Dock (replaces bottom-bar overlap) */}
          <div className="mt-3 w-full space-y-2 border-t border-[#101318]/10 pt-3 xl:hidden dark:border-white/10">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleDownloadSlide(activeSlideRole)}
                disabled={!renderedPair || rendering}
                className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl bg-[#E60066] px-3 py-2 text-xs font-extrabold text-white shadow-sm transition-colors hover:bg-[#FF1A75] disabled:opacity-60 whitespace-nowrap"
              >
                <Download className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {activeSlideRole === 'question' ? 'حفظ السؤال (PNG)' : 'حفظ الإجابة (PNG)'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadPairedZip()}
                disabled={!renderedPair || rendering || zipExporting}
                className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-[#D4AF37]/55 bg-[#D4AF37]/15 px-3 py-2 text-xs font-extrabold text-[#9A721E] transition-colors hover:bg-[#D4AF37]/25 disabled:opacity-60 dark:text-[#F2D27A] whitespace-nowrap"
              >
                <FolderArchive className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {zipExporting ? 'جارٍ الضغط...' : 'السؤال + الإجابة ZIP'}
                </span>
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  setActiveSlideRole((prev) => (prev === 'question' ? 'answer' : 'question'))
                }
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#101318]/15 bg-white px-3 py-2 text-xs font-bold text-[#101318] transition-colors hover:border-[#E60066] dark:border-white/15 dark:bg-[#181B22] dark:text-white whitespace-nowrap"
              >
                <Eye className="h-4 w-4 shrink-0 text-[#E60066]" />
                <span>
                  {activeSlideRole === 'question' ? 'عرض شريحة الإجابة' : 'عرض شريحة السؤال'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void quickEnqueueRef.current?.()}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#101318]/12 bg-white px-3 py-2 text-xs font-bold text-[#434956] transition-colors hover:border-[#D4AF37] dark:border-white/12 dark:bg-[#181B22] dark:text-[#F2D27A] whitespace-nowrap"
              >
                <CalendarClock className="h-4 w-4 shrink-0 text-[#D4AF37]" />
                <span>إضافة للطابور</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
