import React, { useState, useMemo, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Download,
  FileText,
  Columns2,
  CheckSquare,
  EyeOff,
  SlidersHorizontal,
  Loader2,
  AlertCircle,
  ClipboardCheck,
  Shuffle,
  Sparkles,
  BookOpen,
  ListChecks,
  HelpCircle,
  Clock,
  FileCheck2,
  Layers,
} from 'lucide-react';
import { WordItem, CustomWordList, LEAP_PARTS } from '../types';
import { parseWordEntries, stripWordMarkup } from '../utils/wordFormat';
import { getWordPhonetic } from '../utils/phonetics';
import { getWordInsights, getUserWordNotes } from '../utils/wordInsights';
import {
  getWeakWords,
  getMasteredWords,
  getVagueWords,
  getWordBookmarks,
  getWordMissCounts,
} from '../utils/wordbook';
import {
  PrintScopeMode,
  PrintStatusFilter,
  PrintSortMode,
  PrintLayoutMode,
  SingleTestFormat,
  RedSheetInkMode,
  CheckboxCountMode,
  MeaningLimitMode,
  OutputBundleMode,
  TEST_FORMAT_META,
  PdfRenderSettings,
  GeneratedPdfQuestion,
  isTestLayoutMode,
  parseBoldSegments,
  extractClozeData,
  buildPdfTestSections,
  generateVocabularyPdf,
} from '../utils/pdfTestGenerator';

interface WordbookPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  allWords: WordItem[];
  filteredWords: WordItem[];
  customLists: CustomWordList[];
  initialScopeLabel?: string;
}

type PreviewTab = 'questions' | 'answer_sheet' | 'answers';

const ALL_SINGLE_TEST_FORMATS: SingleTestFormat[] = [
  'mc_en_to_jp',
  'mc_jp_to_en',
  'cloze_write',
  'cloze_choice',
  'test_en_to_jp',
  'test_jp_to_en',
  'spell_hint',
];

const TEST_MODE_CARDS: Array<{
  id: PrintLayoutMode;
  title: string;
  desc: string;
}> = [
  { id: 'mc_en_to_jp', title: '4択クイズ (英 → 日)', desc: '単語から和訳を4択で解答' },
  { id: 'mc_jp_to_en', title: '4択クイズ (日 → 英)', desc: '意味に合う英単語を4択' },
  { id: 'cloze_write', title: '例文穴埋め (記述)', desc: '文脈から空欄の語を筆記' },
  { id: 'cloze_choice', title: '例文穴埋め (4択)', desc: '例文の空欄に当てはまる語を選択' },
  { id: 'test_en_to_jp', title: '記述テスト (英 → 日)', desc: '英単語から和訳を記述' },
  { id: 'test_jp_to_en', title: '記述テスト (日 → 英)', desc: '意味から英単語を記述' },
  { id: 'spell_hint', title: 'スペルヒント記述', desc: '頭文字＋文字数ヒント付き' },
  { id: 'mixed_comprehensive', title: '総合小テスト (複合)', desc: '複数形式を大問別に組み合わせ' },
];

const PdfStyledText: React.FC<{ text: string; redMode: RedSheetInkMode; isExampleJp?: boolean }> = ({
  text,
  redMode,
  isExampleJp = false,
}) => {
  const segs = parseBoldSegments(text);
  return (
    <>
      {segs.map((seg, i) => {
        if (seg.isBold) {
          const colorCls =
            redMode === 'bold_only' || redMode === 'all'
              ? 'text-[#e11d48] font-extrabold'
              : 'text-gray-950 font-extrabold';
          return (
            <span key={i} className={colorCls}>
              {seg.text}
            </span>
          );
        }
        const normalCls =
          redMode === 'all'
            ? 'text-[#e11d48]'
            : isExampleJp
            ? 'text-gray-600'
            : 'text-gray-900';
        return (
          <span key={i} className={normalCls}>
            {seg.text}
          </span>
        );
      })}
    </>
  );
};

export const WordbookPrintModal: React.FC<WordbookPrintModalProps> = ({
  isOpen,
  onClose,
  allWords,
  filteredWords,
  customLists,
  initialScopeLabel = '現在の表示範囲',
}) => {
  // Scope, Filter & Sort
  const [scopeMode, setScopeMode] = useState<PrintScopeMode>('filtered');
  const [selectedPartId, setSelectedPartId] = useState<string>('part1');
  const [selectedListId, setSelectedListId] = useState<string>(customLists[0]?.id || '');
  const [rangeStartInput, setRangeStartInput] = useState<string>('1');
  const [rangeEndInput, setRangeEndInput] = useState<string>('100');

  const [statusFilter, setStatusFilter] = useState<PrintStatusFilter>('all');
  const [sortMode, setSortMode] = useState<PrintSortMode>('id_asc');
  const [shuffleSeed, setShuffleSeed] = useState<number>(1);
  const [testSeed, setTestSeed] = useState<number>(1);
  const [wordLimit, setWordLimit] = useState<number>(0); // 0 = all
  const [customTitle, setCustomTitle] = useState<string>('');

  // Layout & Test Format
  const [layoutMode, setLayoutMode] = useState<PrintLayoutMode>('detailed_1col');
  const [mixedFormats, setMixedFormats] = useState<SingleTestFormat[]>([
    'mc_en_to_jp',
    'cloze_write',
    'test_jp_to_en',
    'spell_hint',
  ]);

  // Study / Shared Options
  const [checkboxCount, setCheckboxCount] = useState<CheckboxCountMode>(3);
  const [redSheetMode, setRedSheetMode] = useState<RedSheetInkMode>('bold_only');
  const [meaningLimit, setMeaningLimit] = useState<MeaningLimitMode>(99);
  const [showWordId, setShowWordId] = useState<boolean>(true);
  const [showPhonetics, setShowPhonetics] = useState<boolean>(true);
  const [showPosTags, setShowPosTags] = useState<boolean>(true);
  const [showExampleEn, setShowExampleEn] = useState<boolean>(true);
  const [showExampleJp, setShowExampleJp] = useState<boolean>(true);
  const [showMemoryTip, setShowMemoryTip] = useState<boolean>(true);
  const [showGrammarNote, setShowGrammarNote] = useState<boolean>(false);
  const [showDerivativesIdioms, setShowDerivativesIdioms] = useState<boolean>(false);
  const [showPersonalNote, setShowPersonalNote] = useState<boolean>(true);
  const [showScoreHeader, setShowScoreHeader] = useState<boolean>(false);

  // Test-Specific Features
  const [outputBundleMode, setOutputBundleMode] = useState<OutputBundleMode>('questions_and_answers');
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<number>(10);
  const [passingScorePercent, setPassingScorePercent] = useState<number>(80);
  const [clozeShowJp, setClozeShowJp] = useState<boolean>(true);
  const [clozeShowInitialHint, setClozeShowInitialHint] = useState<boolean>(true);
  const [clozeShowWordBank, setClozeShowWordBank] = useState<boolean>(false);
  const [clozeSkipWithoutExample, setClozeSkipWithoutExample] = useState<boolean>(true);
  const [answerIncludeExamples, setAnswerIncludeExamples] = useState<boolean>(true);
  const [answerIncludeNotes, setAnswerIncludeNotes] = useState<boolean>(false);

  // Preview Tab & Export Progress
  const [previewTab, setPreviewTab] = useState<PreviewTab>('questions');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState<boolean>(false);
  const [pdfProgress, setPdfProgress] = useState<{ current: number; total: number } | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const cancelRequestedRef = useRef<boolean>(false);

  const userNotes = useMemo(() => (isOpen ? getUserWordNotes() : {}), [isOpen]);
  const missCounts = useMemo(() => (isOpen ? getWordMissCounts() : {}), [isOpen]);

  const isTestMode = isTestLayoutMode(layoutMode);
  const hasClozeActive = useMemo(() => {
    if (layoutMode === 'cloze_write' || layoutMode === 'cloze_choice') return true;
    if (layoutMode === 'mixed_comprehensive') {
      return mixedFormats.includes('cloze_write') || mixedFormats.includes('cloze_choice');
    }
    return false;
  }, [layoutMode, mixedFormats]);

  const isPureClozeMode = layoutMode === 'cloze_write' || layoutMode === 'cloze_choice';

  // Ensure previewTab stays valid when outputBundleMode changes
  useEffect(() => {
    if (previewTab === 'answer_sheet' && outputBundleMode !== 'full_with_answer_sheet') {
      setPreviewTab('questions');
    } else if (previewTab === 'answers' && outputBundleMode === 'questions_only') {
      setPreviewTab('questions');
    }
  }, [outputBundleMode, previewTab]);

  const parsedRange = useMemo(() => {
    const maxId = Math.max(allWords.length, 1);
    const s = Math.max(1, Math.min(Number(rangeStartInput) || 1, maxId));
    const e = Math.max(s, Math.min(Number(rangeEndInput) || maxId, maxId));
    return { start: s, end: e };
  }, [rangeStartInput, rangeEndInput, allWords.length]);

  const { scopedBeforeClozeFilter, wordsWithExampleCount, targetWords } = useMemo(() => {
    let base: WordItem[] = [];
    if (scopeMode === 'filtered') base = [...filteredWords];
    else if (scopeMode === 'part') {
      if (selectedPartId === 'all') base = [...allWords];
      else {
        const p = LEAP_PARTS.find(item => item.id === selectedPartId);
        base = p ? allWords.filter(w => w.id >= p.start && w.id <= p.end) : [...allWords];
      }
    } else if (scopeMode === 'range') {
      base = allWords.filter(w => w.id >= parsedRange.start && w.id <= parsedRange.end);
    } else if (scopeMode === 'custom_list') {
      const list = customLists.find(l => l.id === selectedListId);
      if (list) {
        const set = new Set(list.wordIds);
        base = allWords.filter(w => set.has(w.id));
      }
    } else if (scopeMode === 'weak') {
      base = getWeakWords(allWords);
    }

    if (statusFilter !== 'all') {
      const mastered = getMasteredWords();
      const vague = getVagueWords();
      const bookmarks = getWordBookmarks();
      base = base.filter(w => {
        if (statusFilter === 'mastered') return mastered.has(w.id);
        if (statusFilter === 'unmemorized') return !mastered.has(w.id) && !vague.has(w.id);
        if (statusFilter === 'not_mastered') return !mastered.has(w.id);
        if (statusFilter === 'bookmarked') return bookmarks.has(w.id);
        return true;
      });
    }

    if (sortMode === 'id_desc') {
      base.sort((a, b) => b.id - a.id);
    } else if (sortMode === 'alpha_asc') {
      base.sort((a, b) => stripWordMarkup(a.word).localeCompare(stripWordMarkup(b.word)));
    } else if (sortMode === 'miss_desc') {
      base.sort((a, b) => {
        const diff = (missCounts[b.id] || 0) - (missCounts[a.id] || 0);
        return diff !== 0 ? diff : a.id - b.id;
      });
    } else if (sortMode === 'random') {
      let seed = shuffleSeed * 9301 + 49297;
      for (let i = base.length - 1; i > 0; i--) {
        seed = (seed * 9301 + 49297) % 233280;
        const j = Math.floor((seed / 233280) * (i + 1));
        [base[i], base[j]] = [base[j], base[i]];
      }
    } else {
      base.sort((a, b) => a.id - b.id);
    }

    const withEx = base.filter(w => extractClozeData(w).hasExample);
    const filteredForCloze =
      hasClozeActive && clozeSkipWithoutExample ? withEx : base;

    const finalWords =
      wordLimit > 0 && filteredForCloze.length > wordLimit
        ? filteredForCloze.slice(0, wordLimit)
        : filteredForCloze;

    return {
      scopedBeforeClozeFilter: base.length,
      wordsWithExampleCount: withEx.length,
      targetWords: finalWords,
    };
  }, [
    scopeMode,
    filteredWords,
    allWords,
    selectedPartId,
    parsedRange,
    customLists,
    selectedListId,
    statusFilter,
    sortMode,
    missCounts,
    shuffleSeed,
    hasClozeActive,
    clozeSkipWithoutExample,
    wordLimit,
  ]);

  const autoScopeTitle = useMemo(() => {
    if (scopeMode === 'filtered') return initialScopeLabel;
    if (scopeMode === 'part') {
      if (selectedPartId === 'all') return `全単語 (1〜${allWords.length})`;
      return LEAP_PARTS.find(p => p.id === selectedPartId)?.name || 'パート別';
    }
    if (scopeMode === 'range') return `番号指定 No.${parsedRange.start}〜${parsedRange.end}`;
    if (scopeMode === 'custom_list') {
      return customLists.find(l => l.id === selectedListId)?.name || 'マイリスト';
    }
    return '苦手・要注意単語';
  }, [scopeMode, initialScopeLabel, selectedPartId, parsedRange, customLists, selectedListId, allWords.length]);

  const effectiveTitle = customTitle.trim() || autoScopeTitle;

  const pdfSettings: PdfRenderSettings = useMemo(
    () => ({
      effectiveTitle,
      layoutMode,
      showWordId,
      showPhonetics,
      showPosTags,
      meaningLimit,
      showExampleEn,
      showExampleJp,
      showMemoryTip,
      showGrammarNote,
      showDerivativesIdioms,
      showPersonalNote,
      checkboxCount,
      redSheetMode,
      showScoreHeader,
      timeLimitMinutes,
      passingScorePercent,
      outputBundleMode,
      clozeShowJp,
      clozeShowInitialHint,
      clozeShowWordBank,
      answerIncludeExamples,
      answerIncludeNotes,
      mixedFormats,
      seed: shuffleSeed * 97 + testSeed * 13,
      userNotes,
    }),
    [
      effectiveTitle,
      layoutMode,
      showWordId,
      showPhonetics,
      showPosTags,
      meaningLimit,
      showExampleEn,
      showExampleJp,
      showMemoryTip,
      showGrammarNote,
      showDerivativesIdioms,
      showPersonalNote,
      checkboxCount,
      redSheetMode,
      showScoreHeader,
      timeLimitMinutes,
      passingScorePercent,
      outputBundleMode,
      clozeShowJp,
      clozeShowInitialHint,
      clozeShowWordBank,
      answerIncludeExamples,
      answerIncludeNotes,
      mixedFormats,
      shuffleSeed,
      testSeed,
      userNotes,
    ]
  );

  const previewSections = useMemo(() => {
    if (!isOpen || !isTestMode || targetWords.length === 0) return [];
    return buildPdfTestSections(targetWords, allWords, pdfSettings);
  }, [isOpen, isTestMode, targetWords, allWords, pdfSettings]);

  const previewQuestionsFlat = useMemo(
    () => previewSections.flatMap(sec => sec.questions),
    [previewSections]
  );

  const handleSelectLayout = (nextLayout: PrintLayoutMode) => {
    setLayoutMode(nextLayout);
    if (nextLayout === 'detailed_1col') {
      setShowExampleEn(true);
      setShowExampleJp(true);
      setShowMemoryTip(true);
      setShowScoreHeader(false);
      setMeaningLimit(99);
    } else if (nextLayout === 'compact_2col') {
      setShowExampleEn(false);
      setShowExampleJp(false);
      setShowMemoryTip(false);
      setShowGrammarNote(false);
      setShowDerivativesIdioms(false);
      setShowScoreHeader(false);
      setMeaningLimit(2);
    } else {
      setShowScoreHeader(true);
      setCheckboxCount(1);
      setMeaningLimit(2);
      if (nextLayout === 'cloze_choice') {
        setClozeShowWordBank(false);
      }
      if (!isTestLayoutMode(layoutMode)) {
        setPreviewTab('questions');
      }
    }
  };

  const toggleMixedFormat = (fmt: SingleTestFormat) => {
    setMixedFormats(prev => {
      if (prev.includes(fmt)) {
        if (prev.length <= 1) return prev;
        return prev.filter(item => item !== fmt);
      }
      return ALL_SINGLE_TEST_FORMATS.filter(item => item === fmt || prev.includes(item));
    });
  };

  if (!isOpen) return null;

  const estimatedPages = (() => {
    if (targetWords.length === 0) return 0;
    if (layoutMode === 'detailed_1col') return Math.max(1, Math.ceil(targetWords.length / 6));
    if (layoutMode === 'compact_2col') return Math.max(1, Math.ceil(targetWords.length / 14));

    const qPerPage =
      layoutMode === 'mc_en_to_jp' ||
      layoutMode === 'mc_jp_to_en' ||
      layoutMode === 'cloze_choice'
        ? 8
        : layoutMode === 'cloze_write'
        ? 9
        : layoutMode === 'mixed_comprehensive'
        ? 10
        : 18;
    const qPages = Math.max(1, Math.ceil(targetWords.length / qPerPage));
    const sheetPages =
      outputBundleMode === 'full_with_answer_sheet'
        ? Math.max(1, Math.ceil(targetWords.length / 40))
        : 0;
    const ansPerPage = answerIncludeExamples || answerIncludeNotes ? 11 : 32;
    const ansPages =
      outputBundleMode !== 'questions_only'
        ? Math.max(1, Math.ceil(targetWords.length / ansPerPage))
        : 0;
    return qPages + sheetPages + ansPages;
  })();

  const handleDownloadPdf = async () => {
    if (targetWords.length === 0 || isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    setPdfError(null);
    setPdfProgress(null);
    cancelRequestedRef.current = false;

    try {
      await generateVocabularyPdf({
        targetWords,
        allWords,
        settings: pdfSettings,
        onProgress: (current, total) => setPdfProgress({ current, total }),
        shouldCancel: () => cancelRequestedRef.current,
      });
    } catch (err) {
      console.error('PDF generation failed:', err);
      setPdfError('PDFの生成中にエラーが発生しました。単語数を絞って再度お試しください。');
    } finally {
      setIsGeneratingPdf(false);
      setPdfProgress(null);
    }
  };

  const handleClose = () => {
    if (isGeneratingPdf) {
      cancelRequestedRef.current = true;
    }
    onClose();
  };

  const renderPreviewAnswerText = (q: GeneratedPdfQuestion) => {
    if (q.format === 'mc_en_to_jp' || q.format === 'mc_jp_to_en' || q.format === 'cloze_choice') {
      const chosen = q.choices.find(c => c.isCorrect);
      return chosen ? chosen.text : q.baseWordText;
    }
    if (q.format === 'cloze_write') {
      return q.clozeAnswerForm.toLowerCase() !== q.baseWordText.toLowerCase()
        ? `${q.clozeAnswerForm} (原形: ${q.baseWordText})`
        : q.clozeAnswerForm;
    }
    return q.baseWordText;
  };

  const commonToggles: Array<{ label: string; checked: boolean; toggle: () => void; studyOnly?: boolean }> = [
    { label: '単語番号 (No.)', checked: showWordId, toggle: () => setShowWordId(v => !v) },
    { label: '発音記号 (IPA)', checked: showPhonetics, toggle: () => setShowPhonetics(v => !v) },
    { label: '品詞タグ', checked: showPosTags, toggle: () => setShowPosTags(v => !v) },
    { label: '氏名・得点欄ヘッダー', checked: showScoreHeader, toggle: () => setShowScoreHeader(v => !v) },
    { label: '例文（英語）', checked: showExampleEn, toggle: () => setShowExampleEn(v => !v), studyOnly: true },
    { label: '例文（和訳）', checked: showExampleJp, toggle: () => setShowExampleJp(v => !v), studyOnly: true },
    { label: '覚え方ポイント', checked: showMemoryTip, toggle: () => setShowMemoryTip(v => !v), studyOnly: true },
    { label: '語法・備考', checked: showGrammarNote, toggle: () => setShowGrammarNote(v => !v), studyOnly: true },
    {
      label: '派生語・頻出熟語',
      checked: showDerivativesIdioms,
      toggle: () => setShowDerivativesIdioms(v => !v),
      studyOnly: true,
    },
    { label: '自分用マイメモ', checked: showPersonalNote, toggle: () => setShowPersonalNote(v => !v), studyOnly: true },
  ];

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-2 sm:p-4 bg-black/55 backdrop-blur-sm animate-backdrop-fade"
      onClick={handleClose}
    >
      <div
        className="relative w-full max-w-5xl max-h-[93vh] bg-white dark:bg-[#1B142B] border border-purple-200 dark:border-purple-800 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-[#241738] dark:text-white animate-modal-enter"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-purple-100 dark:border-purple-900/50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300">
              <Download className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold truncate">
                PDF カスタマイズ・小テスト出力
              </h2>
              <p className="text-[11px] text-[#5D4B7A] dark:text-purple-300/75 truncate">
                学習シート・4択・例文穴埋め・総合テスト・独立解答用紙・赤シート解答を高品質A4出力
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-2 rounded-xl border border-purple-200 dark:border-purple-800 hover:bg-purple-50 dark:hover:bg-purple-900/40 cursor-pointer shrink-0"
            aria-label="閉じる"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {pdfError && (
            <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{pdfError}</span>
            </div>
          )}

          {/* 1. Scope & Filter & Sort */}
          <div className="space-y-3">
            <label className="text-xs font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300 flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>1. 範囲・絞り込み・並び順</span>
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {(
                [
                  { id: 'filtered', label: `現在の絞り込み (${filteredWords.length})` },
                  { id: 'part', label: 'パート別' },
                  { id: 'range', label: '番号指定' },
                  { id: 'custom_list', label: 'マイリスト' },
                  { id: 'weak', label: '苦手単語' },
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isGeneratingPdf || (opt.id === 'custom_list' && customLists.length === 0)}
                  onClick={() => setScopeMode(opt.id)}
                  className={`px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer disabled:opacity-40 whitespace-nowrap truncate ${
                    scopeMode === opt.id
                      ? 'bg-purple-600 border-purple-600 text-white shadow-sm'
                      : 'bg-purple-50/70 dark:bg-[#251B3D] border-purple-200 dark:border-purple-800/60 text-[#3D2B5A] dark:text-purple-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {scopeMode === 'part' && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {[
                  ...LEAP_PARTS.map(p => ({ id: p.id, label: p.name })),
                  { id: 'all', label: `全単語 (${allWords.length})` },
                ].map(p => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={isGeneratingPdf}
                    onClick={() => setSelectedPartId(p.id)}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                      selectedPartId === p.id
                        ? 'bg-[#2D1F4B] dark:bg-purple-400 text-white dark:text-[#170F29] border-transparent'
                        : 'bg-white dark:bg-[#161024] border-purple-200 dark:border-purple-800 text-[#4B386B] dark:text-purple-200'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}

            {scopeMode === 'range' && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <input
                  type="number"
                  min={1}
                  max={allWords.length}
                  disabled={isGeneratingPdf}
                  value={rangeStartInput}
                  onChange={e => setRangeStartInput(e.target.value)}
                  className="w-24 px-3 py-1.5 rounded-xl bg-purple-50 dark:bg-[#251B3D] border border-purple-200 dark:border-purple-700 text-sm font-mono font-bold tabular-nums"
                />
                <span className="text-xs font-bold">〜</span>
                <input
                  type="number"
                  min={1}
                  max={allWords.length}
                  disabled={isGeneratingPdf}
                  value={rangeEndInput}
                  onChange={e => setRangeEndInput(e.target.value)}
                  className="w-24 px-3 py-1.5 rounded-xl bg-purple-50 dark:bg-[#251B3D] border border-purple-200 dark:border-purple-700 text-sm font-mono font-bold tabular-nums"
                />
              </div>
            )}

            {scopeMode === 'custom_list' && customLists.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {customLists.map(list => (
                  <button
                    key={list.id}
                    type="button"
                    disabled={isGeneratingPdf}
                    onClick={() => setSelectedListId(list.id)}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                      selectedListId === list.id
                        ? 'bg-purple-600 text-white border-purple-500'
                        : 'bg-white dark:bg-[#161024] border-purple-200 dark:border-purple-800'
                    }`}
                  >
                    {list.name} ({list.wordIds.length}語)
                  </button>
                ))}
              </div>
            )}

            {/* Status filter, Sort, Limit & Custom Title */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
              <div className="space-y-1">
                <span className="text-[11px] font-bold text-[#5D4B7A] dark:text-purple-300/80">
                  習得状態フィルタ
                </span>
                <select
                  value={statusFilter}
                  disabled={isGeneratingPdf}
                  onChange={e => setStatusFilter(e.target.value as PrintStatusFilter)}
                  className="w-full px-3 py-2 rounded-xl bg-purple-50/70 dark:bg-[#251B3D] border border-purple-200 dark:border-purple-800 text-xs font-bold outline-none"
                >
                  <option value="all">すべて</option>
                  <option value="unmemorized">未暗記のみ</option>
                  <option value="not_mastered">未暗記 + 微妙</option>
                  <option value="mastered">習得済のみ</option>
                  <option value="bookmarked">要復習スターのみ</option>
                </select>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] font-bold text-[#5D4B7A] dark:text-purple-300/80">
                  並び順
                </span>
                <div className="flex items-center gap-1.5">
                  <select
                    value={sortMode}
                    disabled={isGeneratingPdf}
                    onChange={e => setSortMode(e.target.value as PrintSortMode)}
                    className="flex-1 px-3 py-2 rounded-xl bg-purple-50/70 dark:bg-[#251B3D] border border-purple-200 dark:border-purple-800 text-xs font-bold outline-none"
                  >
                    <option value="id_asc">番号順 (昇順)</option>
                    <option value="id_desc">番号順 (降順)</option>
                    <option value="alpha_asc">A → Z 順</option>
                    <option value="miss_desc">誤答が多い順 (苦手優先)</option>
                    <option value="random">ランダム (シャッフル)</option>
                  </select>
                  {sortMode === 'random' && (
                    <button
                      type="button"
                      disabled={isGeneratingPdf}
                      onClick={() => setShuffleSeed(s => s + 1)}
                      className="p-2 rounded-xl border border-purple-300 dark:border-purple-700 bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-200 cursor-pointer shrink-0"
                      title="もう一度シャッフル"
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] font-bold text-[#5D4B7A] dark:text-purple-300/80">
                  出題・出力上限数
                </span>
                <select
                  value={wordLimit}
                  disabled={isGeneratingPdf}
                  onChange={e => setWordLimit(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-purple-50/70 dark:bg-[#251B3D] border border-purple-200 dark:border-purple-800 text-xs font-bold outline-none"
                >
                  <option value={0}>上限なし (すべて)</option>
                  <option value={10}>先頭 10 語</option>
                  <option value={15}>先頭 15 語</option>
                  <option value={20}>先頭 20 語</option>
                  <option value={30}>先頭 30 語</option>
                  <option value={50}>先頭 50 語</option>
                  <option value={100}>先頭 100 語</option>
                </select>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] font-bold text-[#5D4B7A] dark:text-purple-300/80">
                  ヘッダー見出し (任意)
                </span>
                <input
                  type="text"
                  disabled={isGeneratingPdf}
                  value={customTitle}
                  onChange={e => setCustomTitle(e.target.value)}
                  placeholder={autoScopeTitle}
                  className="w-full px-3 py-2 rounded-xl bg-purple-50/70 dark:bg-[#251B3D] border border-purple-200 dark:border-purple-800 text-xs font-semibold outline-none placeholder:text-[#8E7CA8] dark:placeholder:text-purple-300/40"
                />
              </div>
            </div>
          </div>

          {/* 2. Layout Mode (Study Sheets vs 8 Test Formats) */}
          <div className="space-y-2.5">
            <div className="text-xs font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300 flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5" />
              <span>2. 紙面タイプ・テスト形式を選択</span>
            </div>

            {/* Study Sheets */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(
                [
                  {
                    id: 'detailed_1col',
                    title: '学習シート · 1列・詳細',
                    desc: '意味・例文・覚え方・メモまで全部入り',
                    Icon: FileText,
                  },
                  {
                    id: 'compact_2col',
                    title: '学習シート · 2列・コンパクト',
                    desc: '省スペースで高速周回・一覧暗記向け',
                    Icon: Columns2,
                  },
                ] as const
              ).map(m => (
                <button
                  key={m.id}
                  type="button"
                  disabled={isGeneratingPdf}
                  onClick={() => handleSelectLayout(m.id)}
                  className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
                    layoutMode === m.id
                      ? 'bg-purple-50 dark:bg-purple-950/60 border-purple-500 ring-1 ring-purple-400/50'
                      : 'border-purple-200 dark:border-purple-800/60 hover:border-purple-400'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-extrabold">
                    <m.Icon className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                    <span className="truncate">{m.title}</span>
                  </div>
                  <p className="text-[11px] text-[#5D4B7A] dark:text-purple-300/75 mt-1 leading-snug">
                    {m.desc}
                  </p>
                </button>
              ))}
            </div>

            {/* 8 Mini-Test Formats */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-[#5D4B7A] dark:text-purple-300/80 flex items-center gap-1.5">
                <ClipboardCheck className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                <span>小テスト形式（8種類）</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {TEST_MODE_CARDS.map(m => {
                  const active = layoutMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={isGeneratingPdf}
                      onClick={() => handleSelectLayout(m.id)}
                      className={`p-2.5 rounded-2xl border text-left transition cursor-pointer ${
                        active
                          ? 'bg-purple-600 border-purple-600 text-white shadow-sm'
                          : 'bg-purple-50/40 dark:bg-[#23193A] border-purple-200 dark:border-purple-800/60 hover:border-purple-400 text-[#241738] dark:text-purple-100'
                      }`}
                    >
                      <div className="text-xs font-extrabold truncate">{m.title}</div>
                      <p
                        className={`text-[10px] mt-0.5 leading-snug line-clamp-2 ${
                          active ? 'text-purple-100' : 'text-[#5D4B7A] dark:text-purple-300/75'
                        }`}
                      >
                        {m.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mixed Comprehensive Sub-Selector */}
            {layoutMode === 'mixed_comprehensive' && (
              <div className="p-3 rounded-2xl border border-purple-300 dark:border-purple-700/70 bg-purple-50/60 dark:bg-[#251B3D] space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs font-bold flex items-center gap-1.5 text-purple-800 dark:text-purple-200">
                    <Layers className="w-3.5 h-3.5" />
                    <span>総合テストに含める形式（大問順に均等配分）</span>
                  </div>
                  <span className="text-[10px] font-mono text-[#5D4B7A] dark:text-purple-300">
                    {mixedFormats.length}形式を選択中
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_SINGLE_TEST_FORMATS.map(fmt => {
                    const selected = mixedFormats.includes(fmt);
                    return (
                      <button
                        key={fmt}
                        type="button"
                        disabled={isGeneratingPdf}
                        onClick={() => toggleMixedFormat(fmt)}
                        className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition cursor-pointer flex items-center gap-1 ${
                          selected
                            ? 'bg-purple-600 border-purple-600 text-white'
                            : 'bg-white dark:bg-[#161024] border-purple-200 dark:border-purple-800 text-[#4B386B] dark:text-purple-200'
                        }`}
                      >
                        <span>{selected ? '✓' : '＋'}</span>
                        <span>{TEST_FORMAT_META[fmt].shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 3. Test Features / Hints / Study Content Customization */}
          <div className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {isTestMode
                  ? '3. 小テスト機能・穴埋めヒント・解答ページ設定'
                  : '3. 赤シート・収録内容を自由にカスタマイズ'}
              </span>
            </div>

            {isTestMode ? (
              <div className="space-y-3">
                {/* Main Test Configuration Grid */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {/* Output Bundle */}
                  <div className="p-3 rounded-2xl border border-purple-200/80 dark:border-purple-800/60 bg-purple-50/40 dark:bg-[#23193A] space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      <FileCheck2 className="w-3.5 h-3.5 text-purple-500" />
                      <span>出力用紙の構成</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'questions_only', label: '問題のみ' },
                          { id: 'questions_and_answers', label: '問題＋解答' },
                          { id: 'full_with_answer_sheet', label: '解答用紙付' },
                        ] as const
                      ).map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={isGeneratingPdf}
                          onClick={() => setOutputBundleMode(opt.id)}
                          className={`px-1.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                            outputBundleMode === opt.id
                              ? 'bg-purple-600 text-white'
                              : 'bg-white dark:bg-[#161024] border border-purple-200 dark:border-purple-800 text-[#4B386B] dark:text-purple-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-[#5D4B7A] dark:text-purple-300/75 leading-snug">
                      {outputBundleMode === 'full_with_answer_sheet'
                        ? '問題用紙の後に独立した解答用紙(マーク/記述)と解答解説を出力します。'
                        : outputBundleMode === 'questions_and_answers'
                        ? '問題用紙の末尾に採点・復習用の解答解説ページを付けます。'
                        : '問題用紙のみを出力します。'}
                    </p>
                  </div>

                  {/* Time Limit, Passing Line & Choice Reshuffle */}
                  <div className="p-3 rounded-2xl border border-purple-200/80 dark:border-purple-800/60 bg-purple-50/40 dark:bg-[#23193A] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <Clock className="w-3.5 h-3.5 text-purple-500" />
                        <span>制限時間・合格ライン</span>
                      </div>
                      <button
                        type="button"
                        disabled={isGeneratingPdf}
                        onClick={() => setTestSeed(s => s + 1)}
                        className="px-2 py-1 rounded-lg border border-purple-300 dark:border-purple-700 bg-white dark:bg-[#161024] text-[10px] font-bold text-purple-700 dark:text-purple-200 flex items-center gap-1 cursor-pointer hover:border-purple-500"
                        title="選択肢や語群の並びを再抽選します"
                      >
                        <Shuffle className="w-3 h-3" />
                        <span>再抽選</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={timeLimitMinutes}
                        disabled={isGeneratingPdf}
                        onChange={e => setTimeLimitMinutes(Number(e.target.value))}
                        className="px-2 py-1.5 rounded-lg bg-white dark:bg-[#161024] border border-purple-200 dark:border-purple-800 text-[11px] font-bold outline-none"
                      >
                        <option value={0}>時間目安: 非表示</option>
                        <option value={3}>目安: 3分</option>
                        <option value={5}>目安: 5分</option>
                        <option value={10}>目安: 10分</option>
                        <option value={15}>目安: 15分</option>
                        <option value={20}>目安: 20分</option>
                        <option value={30}>目安: 30分</option>
                      </select>
                      <select
                        value={passingScorePercent}
                        disabled={isGeneratingPdf}
                        onChange={e => setPassingScorePercent(Number(e.target.value))}
                        className="px-2 py-1.5 rounded-lg bg-white dark:bg-[#161024] border border-purple-200 dark:border-purple-800 text-[11px] font-bold outline-none"
                      >
                        <option value={0}>合格ライン: 非表示</option>
                        <option value={70}>合格: 70%</option>
                        <option value={80}>合格: 80%</option>
                        <option value={90}>合格: 90%</option>
                      </select>
                    </div>
                    <p className="text-[10px] text-[#5D4B7A] dark:text-purple-300/75 leading-snug">
                      ヘッダーに制限時間と目標点を表示し、選択肢の順番をいつでも再抽選できます。
                    </p>
                  </div>

                  {/* Answer Key Customization */}
                  <div className="p-3 rounded-2xl border border-purple-200/80 dark:border-purple-800/60 bg-purple-50/40 dark:bg-[#23193A] space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      <EyeOff className="w-3.5 h-3.5 text-rose-500" />
                      <span>解答ページの赤シート・補足</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'off', label: 'OFF' },
                          { id: 'bold_only', label: '解答+太字' },
                          { id: 'all', label: '全体赤字' },
                        ] as const
                      ).map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={isGeneratingPdf || outputBundleMode === 'questions_only'}
                          onClick={() => setRedSheetMode(opt.id)}
                          className={`px-1.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer disabled:opacity-40 whitespace-nowrap ${
                            redSheetMode === opt.id
                              ? opt.id === 'off'
                                ? 'bg-purple-600 text-white'
                                : 'bg-rose-600 text-white'
                              : 'bg-white dark:bg-[#161024] border border-purple-200 dark:border-purple-800 text-[#4B386B] dark:text-purple-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        disabled={isGeneratingPdf || outputBundleMode === 'questions_only'}
                        onClick={() => setAnswerIncludeExamples(v => !v)}
                        className={`px-2 py-1 rounded-lg border text-[10px] font-bold cursor-pointer disabled:opacity-40 ${
                          answerIncludeExamples
                            ? 'bg-purple-600 border-purple-600 text-white'
                            : 'bg-white dark:bg-[#161024] border-purple-200 dark:border-purple-800 text-[#5D4B7A] dark:text-purple-300'
                        }`}
                      >
                        {answerIncludeExamples ? '✓' : '＋'} 例文・和訳
                      </button>
                      <button
                        type="button"
                        disabled={isGeneratingPdf || outputBundleMode === 'questions_only'}
                        onClick={() => setAnswerIncludeNotes(v => !v)}
                        className={`px-2 py-1 rounded-lg border text-[10px] font-bold cursor-pointer disabled:opacity-40 ${
                          answerIncludeNotes
                            ? 'bg-purple-600 border-purple-600 text-white'
                            : 'bg-white dark:bg-[#161024] border-purple-200 dark:border-purple-800 text-[#5D4B7A] dark:text-purple-300'
                        }`}
                      >
                        {answerIncludeNotes ? '✓' : '＋'} 覚え方・メモ
                      </button>
                    </div>
                  </div>
                </div>

                {/* Cloze Hint Customization Banner (when cloze active) */}
                {hasClozeActive && (
                  <div className="p-3 rounded-2xl border border-purple-300/80 dark:border-purple-700/70 bg-purple-50/70 dark:bg-[#251B3D] space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="text-xs font-bold flex items-center gap-1.5 text-purple-900 dark:text-purple-200">
                        <HelpCircle className="w-3.5 h-3.5 text-purple-600 dark:text-purple-300" />
                        <span>例文穴埋めテストのヒント・語群設定</span>
                      </div>
                      <span className="text-[11px] font-mono text-[#5D4B7A] dark:text-purple-300 tabular-nums">
                        範囲内の例文あり: {wordsWithExampleCount} / {scopedBeforeClozeFilter} 語
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          {
                            label: '日本語訳ヒントを表示',
                            checked: clozeShowJp,
                            toggle: () => setClozeShowJp(v => !v),
                          },
                          {
                            label: '頭文字＋文字数ヒント (記述用)',
                            checked: clozeShowInitialHint,
                            toggle: () => setClozeShowInitialHint(v => !v),
                          },
                          {
                            label: '語群ボックスを大問冒頭に出す',
                            checked: clozeShowWordBank,
                            toggle: () => setClozeShowWordBank(v => !v),
                          },
                          {
                            label: isPureClozeMode
                              ? '例文のない単語を除外する'
                              : '例文のない単語を除外 (穴埋め向け)',
                            checked: clozeSkipWithoutExample,
                            toggle: () => setClozeSkipWithoutExample(v => !v),
                          },
                        ] as const
                      ).map(opt => (
                        <button
                          key={opt.label}
                          type="button"
                          disabled={isGeneratingPdf}
                          onClick={opt.toggle}
                          className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                            opt.checked
                              ? 'bg-purple-600 border-purple-600 text-white shadow-xs'
                              : 'bg-white dark:bg-[#161024] border-purple-200 dark:border-purple-800 text-[#5D4B7A] dark:text-purple-300'
                          }`}
                        >
                          <span>{opt.checked ? '✓' : '＋'}</span>
                          <span>{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Secondary Test Options (Checkboxes, Meaning Limit, Common Toggles) */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {commonToggles
                    .filter(t => !t.studyOnly)
                    .map(t => (
                      <button
                        key={t.label}
                        type="button"
                        disabled={isGeneratingPdf}
                        onClick={t.toggle}
                        className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                          t.checked
                            ? 'bg-purple-600 border-purple-600 text-white shadow-xs'
                            : 'bg-white dark:bg-[#161024] border-purple-200 dark:border-purple-800 text-[#5D4B7A] dark:text-purple-300'
                        }`}
                      >
                        <span>{t.checked ? '✓' : '＋'}</span>
                        <span>{t.label}</span>
                      </button>
                    ))}

                  <select
                    value={checkboxCount}
                    disabled={isGeneratingPdf}
                    onChange={e => setCheckboxCount(Number(e.target.value) as CheckboxCountMode)}
                    className="px-3 py-1.5 rounded-xl bg-purple-50/70 dark:bg-[#251B3D] border border-purple-200 dark:border-purple-800 text-xs font-bold outline-none"
                  >
                    <option value={0}>チェック欄: なし</option>
                    <option value={1}>チェック欄: 1枠 (□)</option>
                    <option value={3}>チェック欄: 3枠 (□□□)</option>
                  </select>

                  <select
                    value={meaningLimit}
                    disabled={isGeneratingPdf}
                    onChange={e => setMeaningLimit(Number(e.target.value) as MeaningLimitMode)}
                    className="px-3 py-1.5 rounded-xl bg-purple-50/70 dark:bg-[#251B3D] border border-purple-200 dark:border-purple-800 text-xs font-bold outline-none"
                  >
                    <option value={1}>意味出題数: 第1のみ</option>
                    <option value={2}>意味出題数: 最大2件</option>
                    <option value={99}>意味出題数: すべて</option>
                  </select>
                </div>
              </div>
            ) : (
              /* Study Sheet Mode Controls */
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="p-3 rounded-2xl border border-purple-200/80 dark:border-purple-800/60 bg-purple-50/40 dark:bg-[#23193A] space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      <EyeOff className="w-3.5 h-3.5 text-rose-500" />
                      <span>赤シート対応カラー</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'off', label: 'OFF' },
                          { id: 'bold_only', label: '太字のみ赤' },
                          { id: 'all', label: '意味全体赤' },
                        ] as const
                      ).map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={isGeneratingPdf}
                          onClick={() => setRedSheetMode(opt.id)}
                          className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                            redSheetMode === opt.id
                              ? opt.id === 'off'
                                ? 'bg-purple-600 text-white'
                                : 'bg-rose-600 text-white'
                              : 'bg-white dark:bg-[#161024] border border-purple-200 dark:border-purple-800 text-[#4B386B] dark:text-purple-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-[#5D4B7A] dark:text-purple-300/75 leading-snug">
                      {redSheetMode === 'bold_only'
                        ? '単語帳で太字マーカーになっている最重要箇所だけを朱色で印字します。'
                        : redSheetMode === 'all'
                        ? '日本語の意味・例文和訳・覚え方の全体を朱色で印字します。'
                        : '通常の黒字・グレーで視認性重視で印字します。'}
                    </p>
                  </div>

                  <div className="p-3 rounded-2xl border border-purple-200/80 dark:border-purple-800/60 bg-purple-50/40 dark:bg-[#23193A] space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      <CheckSquare className="w-3.5 h-3.5 text-purple-500" />
                      <span>チェック欄</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 0, label: 'なし' },
                          { id: 1, label: '1枠 (□)' },
                          { id: 3, label: '3枠 (□□□)' },
                        ] as const
                      ).map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={isGeneratingPdf}
                          onClick={() => setCheckboxCount(opt.id)}
                          className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                            checkboxCount === opt.id
                              ? 'bg-purple-600 text-white'
                              : 'bg-white dark:bg-[#161024] border border-purple-200 dark:border-purple-800 text-[#4B386B] dark:text-purple-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-[#5D4B7A] dark:text-purple-300/75 leading-snug">
                      周回記録やテスト前のチェック用ボックスを配置します。
                    </p>
                  </div>

                  <div className="p-3 rounded-2xl border border-purple-200/80 dark:border-purple-800/60 bg-purple-50/40 dark:bg-[#23193A] space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      <FileText className="w-3.5 h-3.5 text-purple-500" />
                      <span>意味の収録数</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 1, label: '第1のみ' },
                          { id: 2, label: '最大2件' },
                          { id: 99, label: 'すべて' },
                        ] as const
                      ).map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={isGeneratingPdf}
                          onClick={() => setMeaningLimit(opt.id)}
                          className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                            meaningLimit === opt.id
                              ? 'bg-purple-600 text-white'
                              : 'bg-white dark:bg-[#161024] border border-purple-200 dark:border-purple-800 text-[#4B386B] dark:text-purple-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-[#5D4B7A] dark:text-purple-300/75 leading-snug">
                      多義語を核の意味だけに絞るか、全意味を出力するか選べます。
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {commonToggles.map(t => (
                    <button
                      key={t.label}
                      type="button"
                      disabled={isGeneratingPdf}
                      onClick={t.toggle}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                        t.checked
                          ? 'bg-purple-600 border-purple-600 text-white shadow-xs'
                          : 'bg-white dark:bg-[#161024] border-purple-200 dark:border-purple-800 text-[#5D4B7A] dark:text-purple-300'
                      }`}
                    >
                      <span>{t.checked ? '✓' : '＋'}</span>
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 4. Paper Preview */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-[#241738] dark:text-white flex items-center gap-1.5">
                  <ListChecks className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                  <span>PDFプレビュー（先頭サンプル · 「{effectiveTitle}」）</span>
                </span>
                {isTestMode && (
                  <div className="inline-flex items-center rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50/70 dark:bg-[#251B3D] p-0.5">
                    <button
                      type="button"
                      onClick={() => setPreviewTab('questions')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                        previewTab === 'questions'
                          ? 'bg-purple-600 text-white'
                          : 'text-[#5D4B7A] dark:text-purple-300'
                      }`}
                    >
                      問題用紙
                    </button>
                    {outputBundleMode === 'full_with_answer_sheet' && (
                      <button
                        type="button"
                        onClick={() => setPreviewTab('answer_sheet')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                          previewTab === 'answer_sheet'
                            ? 'bg-purple-600 text-white'
                            : 'text-[#5D4B7A] dark:text-purple-300'
                        }`}
                      >
                        解答用紙
                      </button>
                    )}
                    {outputBundleMode !== 'questions_only' && (
                      <button
                        type="button"
                        onClick={() => setPreviewTab('answers')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                          previewTab === 'answers'
                            ? 'bg-purple-600 text-white'
                            : 'text-[#5D4B7A] dark:text-purple-300'
                        }`}
                      >
                        解答・解説
                      </button>
                    )}
                  </div>
                )}
              </div>

              <span className="font-mono text-[#5D4B7A] dark:text-purple-300 tabular-nums">
                対象 {targetWords.length}語 · A4 約{estimatedPages}ページ
              </span>
            </div>

            <div className="rounded-2xl border border-purple-200 dark:border-purple-800/60 bg-slate-100 dark:bg-[#120D1D] p-3 sm:p-5 max-h-[290px] overflow-y-auto">
              {targetWords.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  {hasClozeActive && clozeSkipWithoutExample && scopedBeforeClozeFilter > 0
                    ? '選択された範囲内に例文を持つ単語がありません。「例文のない単語を除外する」をオフにするか、範囲を変更してください。'
                    : '選択された範囲・フィルタに出力できる単語がありません。'}
                </div>
              ) : isTestMode ? (
                previewTab === 'answer_sheet' ? (
                  /* Separate Answer Sheet Preview */
                  <div className="space-y-2 max-w-2xl mx-auto">
                    <div className="text-[11px] font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg px-3 py-1.5 flex items-center justify-between gap-2 flex-wrap">
                      <span>
                        解答用紙 · 氏名: ＿＿＿＿＿＿　得点: ＿＿＿ / {previewQuestionsFlat.length}
                      </span>
                      {passingScorePercent > 0 && (
                        <span className="font-mono text-[10px] text-gray-500">
                          合格ライン: {Math.max(1, Math.round((previewQuestionsFlat.length * passingScorePercent) / 100))}点 ({passingScorePercent}%)
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {previewQuestionsFlat.slice(0, 12).map(q => {
                        const isChoice = TEST_FORMAT_META[q.format].isChoice;
                        return (
                          <div
                            key={q.qIndex}
                            className="border border-gray-300 rounded-lg bg-white px-3 py-2 text-gray-900 flex items-center justify-between gap-2"
                          >
                            <span className="font-mono text-[11px] font-bold text-gray-700 shrink-0">
                              ({q.qIndex})
                            </span>
                            {isChoice ? (
                              <div className="flex items-center gap-2">
                                {(['A', 'B', 'C', 'D'] as const).map(letter => (
                                  <span
                                    key={letter}
                                    className="inline-flex items-center justify-center w-6 h-5 rounded-full border border-gray-400 font-mono text-[10px] font-bold text-gray-700"
                                  >
                                    {letter}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <div className="flex-1 flex flex-col items-stretch">
                                <span className="text-[9px] text-gray-400 leading-none mb-1.5">
                                  {TEST_FORMAT_META[q.format].shortLabel}
                                </span>
                                <div className="border-b border-gray-400 w-full" />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    {previewQuestionsFlat.length > 12 && (
                      <div className="text-center text-[10px] font-mono text-gray-500">
                        ...全 {previewQuestionsFlat.length} 問分の解答欄が出力されます
                      </div>
                    )}
                  </div>
                ) : previewTab === 'answers' ? (
                  /* Answer Key Preview (Red Sheet + Examples + Notes) */
                  <div className="space-y-2 max-w-2xl mx-auto">
                    <div
                      className={`text-[10px] font-semibold px-1 ${
                        redSheetMode === 'off' ? 'text-gray-600' : 'text-[#e11d48]'
                      }`}
                    >
                      {redSheetMode === 'off'
                        ? '※ すべての解答と解説を表示しています。'
                        : '※ 赤シート対応カラーで解答を印字します（PDF上で赤シートで隠して復習可能）。'}
                    </div>
                    <div
                      className={
                        answerIncludeExamples || answerIncludeNotes
                          ? 'space-y-2'
                          : 'grid grid-cols-1 sm:grid-cols-2 gap-2'
                      }
                    >
                      {previewQuestionsFlat.slice(0, 6).map(q => {
                        const answerStr = renderPreviewAnswerText(q);
                        const insights = answerIncludeNotes ? getWordInsights(q.word) : null;
                        const note = answerIncludeNotes ? userNotes[q.word.id] : '';
                        return (
                          <div
                            key={q.qIndex}
                            className="border border-gray-300 rounded-lg bg-white p-2.5 text-gray-900 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-mono text-[10px] font-extrabold text-gray-500">
                                  ({q.qIndex})
                                </span>
                                {q.correctChoiceLabel && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-extrabold text-white ${
                                      redSheetMode === 'off' ? 'bg-gray-900' : 'bg-[#e11d48]'
                                    }`}
                                  >
                                    {q.correctChoiceLabel}
                                  </span>
                                )}
                                <span
                                  className={`text-xs font-extrabold truncate ${
                                    redSheetMode === 'off' ? 'text-gray-950' : 'text-[#e11d48]'
                                  }`}
                                >
                                  {answerStr}
                                </span>
                              </div>
                              {showWordId && (
                                <span className="font-mono text-[10px] text-gray-400 shrink-0">
                                  No.{q.word.id}
                                </span>
                              )}
                            </div>

                            <div className="text-[11px] leading-snug">
                              <PdfStyledText text={q.meaningPromptRaw} redMode={redSheetMode} />
                            </div>

                            {answerIncludeExamples && q.hasExample && q.clozeFullEnRaw && (
                              <div className="pt-1 border-t border-gray-200 text-[10px] space-y-0.5">
                                <div className="text-gray-800">
                                  <PdfStyledText
                                    text={q.clozeFullEnRaw}
                                    redMode={redSheetMode === 'off' ? 'off' : 'bold_only'}
                                  />
                                </div>
                                {q.clozeJpRaw && (
                                  <div>
                                    <PdfStyledText
                                      text={q.clozeJpRaw}
                                      redMode={redSheetMode}
                                      isExampleJp={true}
                                    />
                                  </div>
                                )}
                              </div>
                            )}

                            {answerIncludeNotes && (insights?.memoryTip || note) && (
                              <div className="text-[10px] text-gray-600">
                                {[
                                  insights?.memoryTip ? `覚え方: ${insights.memoryTip}` : '',
                                  note ? `メモ: ${note}` : '',
                                ]
                                  .filter(Boolean)
                                  .join(' / ')}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  /* Question Sheet Preview */
                  <div className="space-y-2.5 max-w-2xl mx-auto">
                    {(showScoreHeader || timeLimitMinutes > 0 || passingScorePercent > 0) && (
                      <div className="text-[11px] font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg px-3 py-1.5 flex items-center justify-between gap-2 flex-wrap">
                        <span>
                          {showScoreHeader
                            ? `氏名: ＿＿＿＿＿＿　日付: ＿＿/＿＿　得点: ＿＿＿ / ${previewQuestionsFlat.length}`
                            : `全 ${previewQuestionsFlat.length} 問`}
                        </span>
                        <span className="font-mono text-[10px] text-gray-500">
                          {[
                            timeLimitMinutes > 0 ? `目安 ${timeLimitMinutes}分` : '',
                            passingScorePercent > 0
                              ? `合格 ${Math.max(
                                  1,
                                  Math.round((previewQuestionsFlat.length * passingScorePercent) / 100)
                                )}点`
                              : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                    )}

                    {(() => {
                      let remainingSample = 6;
                      return previewSections.map(sec => {
                        if (remainingSample <= 0) return null;
                        const slice = sec.questions.slice(0, remainingSample);
                        remainingSample -= slice.length;
                        return (
                          <div key={sec.sectionIndex} className="space-y-2">
                            {(layoutMode === 'mixed_comprehensive' || previewSections.length > 1) && (
                              <div className="px-3 py-1.5 rounded-lg bg-gray-200/80 border border-gray-300 text-gray-900">
                                <div className="text-[11px] font-extrabold">
                                  大問 {sec.sectionIndex}：{sec.title}（{sec.questions.length}問）
                                </div>
                                <div className="text-[10px] text-gray-600">{sec.instruction}</div>
                              </div>
                            )}

                            {sec.wordBank.length > 0 && (
                              <div className="p-2.5 rounded-lg bg-gray-50 border border-gray-300 space-y-1.5">
                                <div className="text-[10px] font-bold text-gray-700">
                                  【語群】空欄に入る語を選びなさい
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {sec.wordBank.slice(0, 14).map((word, wi) => (
                                    <span
                                      key={wi}
                                      className="px-2 py-0.5 rounded border border-gray-300 bg-white text-[10px] font-bold text-gray-900"
                                    >
                                      {word}
                                    </span>
                                  ))}
                                  {sec.wordBank.length > 14 && (
                                    <span className="text-[10px] text-gray-500 self-center">
                                      ...他 {sec.wordBank.length - 14}語
                                    </span>
                                  )}
                                </div>
                              </div>
                            )}

                            {slice.map(q => {
                              if (q.format === 'cloze_write' || q.format === 'cloze_choice') {
                                const blankedText =
                                  clozeShowInitialHint && q.format === 'cloze_write'
                                    ? q.clozeBlankedEn.replace('________', `[ ${q.clozeInitialHint} ]`)
                                    : q.clozeBlankedEn;
                                return (
                                  <div
                                    key={q.qIndex}
                                    className="border border-gray-300 rounded-lg bg-white px-3 py-2 text-gray-900 space-y-1.5"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="flex items-start gap-2 min-w-0">
                                        <span className="font-mono text-[10px] font-extrabold text-gray-600 pt-0.5 shrink-0">
                                          ({q.qIndex})
                                        </span>
                                        <div className="space-y-0.5">
                                          <div className="text-xs font-medium text-gray-950 leading-snug">
                                            {blankedText}
                                          </div>
                                          {clozeShowJp && q.clozeJpRaw && (
                                            <div className="text-[10px] text-gray-600">
                                              {stripWordMarkup(q.clozeJpRaw)}
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                      {showWordId && (
                                        <span className="font-mono text-[10px] text-gray-400 shrink-0">
                                          No.{q.word.id}
                                        </span>
                                      )}
                                    </div>
                                    {q.format === 'cloze_choice' ? (
                                      <div className="grid grid-cols-2 gap-x-3 gap-y-1 pl-6 text-[11px]">
                                        {q.choices.map(c => (
                                          <div key={c.label} className="truncate">
                                            <span className="font-mono font-extrabold mr-1">{c.label}.</span>
                                            <span className="font-semibold">{c.text}</span>
                                          </div>
                                        ))}
                                      </div>
                                    ) : (
                                      <div className="pl-6 flex items-center gap-2 text-[10px] text-gray-500">
                                        <span>解答:</span>
                                        <div className="w-44 border-b border-gray-400" />
                                      </div>
                                    )}
                                  </div>
                                );
                              }

                              if (q.format === 'mc_en_to_jp' || q.format === 'mc_jp_to_en') {
                                return (
                                  <div
                                    key={q.qIndex}
                                    className="border border-gray-300 rounded-lg bg-white px-3 py-2 text-gray-900 space-y-1.5"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="flex items-baseline gap-2 min-w-0">
                                        <span className="font-mono text-[10px] font-extrabold text-gray-600 shrink-0">
                                          ({q.qIndex})
                                        </span>
                                        {q.format === 'mc_en_to_jp' ? (
                                          <div className="flex items-baseline gap-2 flex-wrap">
                                            <span className="text-sm font-extrabold text-gray-950">
                                              {q.baseWordText}
                                            </span>
                                            {q.phoneticText && (
                                              <span className="font-ipa text-[10px] text-gray-600">
                                                {q.phoneticText}
                                              </span>
                                            )}
                                          </div>
                                        ) : (
                                          <div className="text-[11px] font-medium text-gray-900">
                                            {stripWordMarkup(q.meaningPromptRaw)}
                                          </div>
                                        )}
                                      </div>
                                      {showWordId && (
                                        <span className="font-mono text-[10px] text-gray-400 shrink-0">
                                          No.{q.word.id}
                                        </span>
                                      )}
                                    </div>
                                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 pl-6 text-[11px]">
                                      {q.choices.map(c => (
                                        <div key={c.label} className="truncate">
                                          <span className="font-mono font-extrabold mr-1">{c.label}.</span>
                                          <span>{c.text}</span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                );
                              }

                              // Written formats: test_en_to_jp, test_jp_to_en, spell_hint
                              return (
                                <div
                                  key={q.qIndex}
                                  className="border border-gray-300 rounded-lg bg-white px-3 py-2 text-gray-900 flex items-center justify-between gap-3"
                                >
                                  <div className="w-[48%] min-w-0">
                                    <div className="flex items-baseline gap-2 flex-wrap">
                                      <span className="font-mono text-[10px] font-bold text-gray-500">
                                        {showWordId ? `(${q.qIndex}) No.${q.word.id}` : `(${q.qIndex})`}
                                      </span>
                                      {q.format === 'test_en_to_jp' ? (
                                        <span className="text-sm font-extrabold text-gray-950">
                                          {q.baseWordText}
                                        </span>
                                      ) : (
                                        <span className="text-[11px] font-medium text-gray-900">
                                          {stripWordMarkup(q.meaningPromptRaw)}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex-1 flex items-end gap-2">
                                    <div className="flex-1 border-b border-gray-400 pb-0.5 text-[10px] text-gray-600 truncate">
                                      {q.format === 'spell_hint' ? (
                                        <span className="font-mono font-semibold">{q.spellHintText}</span>
                                      ) : q.format === 'test_en_to_jp' ? (
                                        [q.posTag, q.phoneticText].filter(Boolean).join(' ') || '\u00A0'
                                      ) : (
                                        q.phoneticText || '\u00A0'
                                      )}
                                    </div>
                                    {checkboxCount > 0 && (
                                      <div className="flex items-center gap-0.5 shrink-0">
                                        {Array.from({ length: checkboxCount }).map((_, ci) => (
                                          <span
                                            key={ci}
                                            className="inline-block w-3 h-3 border border-gray-400 rounded-[2px]"
                                          />
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      });
                    })()}
                  </div>
                )
              ) : (
                /* Study Sheet Preview */
                <div
                  className={
                    layoutMode === 'detailed_1col'
                      ? 'space-y-2.5 max-w-2xl mx-auto'
                      : 'grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-3xl mx-auto'
                  }
                >
                  {targetWords.slice(0, layoutMode === 'detailed_1col' ? 4 : 6).map(w => {
                    const entries = parseWordEntries(w);
                    const phonetic = getWordPhonetic(w);
                    const insights =
                      showMemoryTip || showGrammarNote || showDerivativesIdioms
                        ? getWordInsights(w)
                        : null;
                    const firstEx =
                      showExampleEn || showExampleJp
                        ? entries.find(e => e.exampleEn || e.exampleJp)
                        : undefined;
                    const compact = layoutMode === 'compact_2col';
                    const userNote = showPersonalNote ? userNotes[w.id] : '';

                    return (
                      <div
                        key={w.id}
                        className="border border-gray-300 rounded-xl bg-white p-3.5 text-gray-900 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 flex items-baseline gap-2 flex-wrap">
                            {showWordId && (
                              <span className="font-mono text-[11px] font-bold text-gray-500 tabular-nums">
                                No.{w.id}
                              </span>
                            )}
                            <span
                              className={`${
                                compact ? 'text-base' : 'text-lg'
                              } font-extrabold text-gray-950`}
                            >
                              {stripWordMarkup(w.word)}
                            </span>
                            {showPhonetics && phonetic && (
                              <span className="font-ipa text-[11px] text-gray-600">{phonetic}</span>
                            )}
                          </div>
                          {checkboxCount > 0 && (
                            <div className="flex items-center gap-1 shrink-0 pt-0.5">
                              {Array.from({ length: checkboxCount }).map((_, ci) => (
                                <span
                                  key={ci}
                                  className="inline-block w-3.5 h-3.5 border border-gray-400 rounded-[2px]"
                                />
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="space-y-0.5">
                          {entries.slice(0, meaningLimit).map(entry => (
                            <div key={entry.index} className="text-xs leading-relaxed flex items-start gap-1">
                              {entry.circledNum && (
                                <span
                                  className={`font-bold shrink-0 ${
                                    redSheetMode === 'all' ? 'text-[#e11d48]' : 'text-gray-700'
                                  }`}
                                >
                                  {entry.circledNum}
                                </span>
                              )}
                              <span>
                                {showPosTags && entry.posTag && (
                                  <span
                                    className={`font-mono text-[10px] font-bold mr-1 ${
                                      redSheetMode === 'all' ? 'text-[#e11d48]' : 'text-gray-600'
                                    }`}
                                  >
                                    {entry.posTag}
                                  </span>
                                )}
                                <PdfStyledText text={entry.meaningText} redMode={redSheetMode} />
                              </span>
                            </div>
                          ))}
                        </div>

                        {firstEx && ((showExampleEn && firstEx.exampleEn) || (showExampleJp && firstEx.exampleJp)) && (
                          <div className="pt-1.5 border-t border-gray-200 space-y-0.5 text-[11px] leading-relaxed">
                            {showExampleEn && firstEx.exampleEn && (
                              <div className="text-gray-800 font-medium">
                                <PdfStyledText text={firstEx.exampleEn} redMode="off" />
                              </div>
                            )}
                            {showExampleJp && firstEx.exampleJp && (
                              <div>
                                <PdfStyledText
                                  text={firstEx.exampleJp}
                                  redMode={redSheetMode}
                                  isExampleJp={true}
                                />
                              </div>
                            )}
                          </div>
                        )}

                        {showMemoryTip && insights?.memoryTip && (
                          <div
                            className={`text-[10px] pt-0.5 ${
                              redSheetMode === 'all' ? 'text-[#e11d48]' : 'text-gray-600'
                            }`}
                          >
                            覚え方: {insights.memoryTip}
                          </div>
                        )}
                        {showGrammarNote && insights?.grammarNote && (
                          <div className="text-[10px] text-gray-600">
                            語法・備考: {insights.grammarNote}
                          </div>
                        )}
                        {showDerivativesIdioms && insights && (insights.derivatives.length > 0 || insights.idioms.length > 0) && (
                          <div className="text-[10px] text-gray-700">
                            {insights.derivatives.length > 0 &&
                              `派生: ${insights.derivatives
                                .slice(0, 2)
                                .map(d => `${d.word}(${d.meaning})`)
                                .join(' / ')}`}
                          </div>
                        )}
                        {userNote && (
                          <div className="text-[10px] text-purple-700 font-medium">
                            メモ: {userNote}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {targetWords.length > (layoutMode === 'detailed_1col' ? 4 : 6) && (
                    <div
                      className={`${
                        layoutMode === 'compact_2col' ? 'sm:col-span-2' : ''
                      } text-center text-[11px] font-mono text-slate-500 py-2`}
                    >
                      ...他 {targetWords.length - (layoutMode === 'detailed_1col' ? 4 : 6)} 語（複数ページのA4 PDFにすべて収録されます）
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-t border-purple-100 dark:border-purple-900/50 bg-purple-50/50 dark:bg-[#161024] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-[11px] text-[#5D4B7A] dark:text-purple-300/80">
            {pdfProgress
              ? `PDFを作成中... (${pdfProgress.current} / ${pdfProgress.total} ページ)`
              : isTestMode
              ? '設定した形式でA4小テストPDFを高速生成します。'
              : 'ボタンを押すとA4複数ページのPDFを直接ダウンロードします。'}
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2.5 rounded-xl border border-purple-200 dark:border-purple-800 text-xs font-bold cursor-pointer"
            >
              {isGeneratingPdf ? '中止して閉じる' : 'キャンセル'}
            </button>
            <button
              type="button"
              disabled={targetWords.length === 0 || isGeneratingPdf}
              onClick={handleDownloadPdf}
              className="px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold flex items-center gap-1.5 shadow-md cursor-pointer transition"
            >
              {isGeneratingPdf ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {pdfProgress
                      ? `作成中 (${pdfProgress.current}/${pdfProgress.total})`
                      : '準備中...'}
                  </span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>
                    {isTestMode
                      ? `テストPDF出力 (${targetWords.length}問)`
                      : `PDFをダウンロード (${targetWords.length}語)`}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
