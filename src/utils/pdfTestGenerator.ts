import { jsPDF } from 'jspdf';
import { WordItem } from '../types';
import { parseWordEntries, stripWordMarkup } from './wordFormat';
import { getWordPhonetic } from './phonetics';
import { getWordInsights } from './wordInsights';

export type PrintScopeMode = 'filtered' | 'range' | 'part' | 'custom_list' | 'weak';
export type PrintStatusFilter = 'all' | 'unmemorized' | 'not_mastered' | 'mastered' | 'bookmarked';
export type PrintSortMode = 'id_asc' | 'id_desc' | 'alpha_asc' | 'miss_desc' | 'random';

export type PrintLayoutMode =
  | 'detailed_1col'
  | 'compact_2col'
  | 'mc_en_to_jp'
  | 'mc_jp_to_en'
  | 'test_en_to_jp'
  | 'test_jp_to_en'
  | 'cloze_write'
  | 'cloze_choice'
  | 'spell_hint'
  | 'mixed_comprehensive';

export type SingleTestFormat =
  | 'mc_en_to_jp'
  | 'mc_jp_to_en'
  | 'test_en_to_jp'
  | 'test_jp_to_en'
  | 'cloze_write'
  | 'cloze_choice'
  | 'spell_hint';

export type RedSheetInkMode = 'off' | 'bold_only' | 'all';
export type CheckboxCountMode = 0 | 1 | 3;
export type MeaningLimitMode = 1 | 2 | 99;
export type OutputBundleMode = 'questions_only' | 'questions_and_answers' | 'full_with_answer_sheet';

export const PDF_SANS_FONT =
  "'Plus Jakarta Sans', 'Noto Sans JP', 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
export const PDF_IPA_FONT = "'Noto Sans', 'Charis SIL', 'DejaVu Sans', sans-serif";
export const PDF_MONO_FONT = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

export const TEST_FORMAT_META: Record<
  SingleTestFormat,
  { title: string; shortLabel: string; instruction: string; isChoice: boolean; isCloze: boolean }
> = {
  mc_en_to_jp: {
    title: '4択クイズ（英 → 日）',
    shortLabel: '4択(英→日)',
    instruction: '次の英単語の意味として最も適切なものを A〜D から1つ選びなさい。',
    isChoice: true,
    isCloze: false,
  },
  mc_jp_to_en: {
    title: '4択クイズ（日 → 英）',
    shortLabel: '4択(日→英)',
    instruction: '次の日本語の意味に合う英単語を A〜D から1つ選びなさい。',
    isChoice: true,
    isCloze: false,
  },
  test_en_to_jp: {
    title: '記述テスト（英 → 日）',
    shortLabel: '記述(英→日)',
    instruction: '次の英単語の意味を日本語で書きなさい。',
    isChoice: false,
    isCloze: false,
  },
  test_jp_to_en: {
    title: '記述テスト（日 → 英）',
    shortLabel: '記述(日→英)',
    instruction: '次の日本語の意味に合う英単語を書きなさい。',
    isChoice: false,
    isCloze: false,
  },
  cloze_write: {
    title: '例文穴埋め（記述）',
    shortLabel: '例文穴埋め(記述)',
    instruction: '英文の空欄に入る最も適切な英単語（または活用形）を書きなさい。',
    isChoice: false,
    isCloze: true,
  },
  cloze_choice: {
    title: '例文穴埋め（4択）',
    shortLabel: '例文穴埋め(4択)',
    instruction: '英文の空欄に入る最も適切な英単語を A〜D から1つ選びなさい。',
    isChoice: true,
    isCloze: true,
  },
  spell_hint: {
    title: 'スペルテスト（頭文字ヒント）',
    shortLabel: 'スペルヒント',
    instruction: '日本語の意味と頭文字・文字数のヒントを手がかりに英単語を書きなさい。',
    isChoice: false,
    isCloze: false,
  },
};

export interface StyledSegment {
  text: string;
  isBold: boolean;
}

export interface StyledSpan {
  text: string;
  isBold: boolean;
  width: number;
}

export type StyledLine = StyledSpan[];

export interface PreparedMeaningBlock {
  prefix: string;
  prefixWidth: number;
  lines: StyledLine[];
}

export interface PdfTestChoiceOption {
  label: 'A' | 'B' | 'C' | 'D';
  text: string;
  isCorrect: boolean;
}

export interface GeneratedPdfQuestion {
  qIndex: number; // 1-based
  format: SingleTestFormat;
  word: WordItem;
  baseWordText: string;
  phoneticText: string;
  posTag: string | null;
  meaningPromptRaw: string; // keeps **bold**
  meaningCount: number;
  // Cloze data
  hasExample: boolean;
  clozeAnswerForm: string;
  clozeBlankedEn: string;
  clozeFullEnRaw: string;
  clozeJpRaw: string;
  clozeInitialHint: string;
  // Spell hint data
  spellHintText: string;
  // Choice data
  choices: PdfTestChoiceOption[];
  correctChoiceLabel: 'A' | 'B' | 'C' | 'D' | null;
}

export interface GeneratedTestSection {
  sectionIndex: number; // 1-based
  format: SingleTestFormat;
  title: string;
  instruction: string;
  questions: GeneratedPdfQuestion[];
  wordBank: string[];
}

export interface PdfRenderSettings {
  effectiveTitle: string;
  layoutMode: PrintLayoutMode;
  showWordId: boolean;
  showPhonetics: boolean;
  showPosTags: boolean;
  meaningLimit: MeaningLimitMode;
  showExampleEn: boolean;
  showExampleJp: boolean;
  showMemoryTip: boolean;
  showGrammarNote: boolean;
  showDerivativesIdioms: boolean;
  showPersonalNote: boolean;
  checkboxCount: CheckboxCountMode;
  redSheetMode: RedSheetInkMode;
  showScoreHeader: boolean;
  timeLimitMinutes: number;
  passingScorePercent: number;
  outputBundleMode: OutputBundleMode;
  clozeShowJp: boolean;
  clozeShowInitialHint: boolean;
  clozeShowWordBank: boolean;
  answerIncludeExamples: boolean;
  answerIncludeNotes: boolean;
  mixedFormats: SingleTestFormat[];
  seed: number;
  userNotes: Record<number, string>;
}

export function isTestLayoutMode(mode: PrintLayoutMode): boolean {
  return mode !== 'detailed_1col' && mode !== 'compact_2col';
}

export function createSeededRng(seed: number): () => number {
  let state = (seed >>> 0) || 1337;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function parseBoldSegments(rawText: string): StyledSegment[] {
  const clean = rawText.replace(/\\/g, '').trim();
  if (!clean) return [];
  const parts = clean.split(/(\*\*[^*]+\*\*)/g);
  const out: StyledSegment[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      out.push({ text: part.slice(2, -2), isBold: true });
    } else {
      out.push({ text: part, isBold: false });
    }
  }
  return out;
}

export function formatSpellHint(rawWord: string): string {
  const clean = stripWordMarkup(rawWord).trim();
  if (!clean) return '';
  const letterCount = clean.replace(/[^a-zA-Z]/g, '').length;
  const words = clean.split(/\s+/);
  const maskedWords = words.map(part => {
    const chars = Array.from(part);
    let shownFirst = false;
    return chars
      .map(ch => {
        if (!/[a-zA-Z]/.test(ch)) return ch;
        if (!shownFirst) {
          shownFirst = true;
          return ch;
        }
        return '_';
      })
      .join(' ');
  });
  return `${maskedWords.join('   ')} (${letterCount}文字)`;
}

export function extractClozeData(word: WordItem): {
  hasExample: boolean;
  answerForm: string;
  blankedEn: string;
  fullEnRaw: string;
  jpRaw: string;
  initialHint: string;
} {
  const baseWord = stripWordMarkup(word.word).trim();
  const entries = parseWordEntries(word);
  const entryWithBoldEx = entries.find(e => e.exampleEn && e.exampleEn.includes('**'));
  const entryWithEx = entryWithBoldEx || entries.find(e => e.exampleEn);

  if (!entryWithEx?.exampleEn) {
    return {
      hasExample: false,
      answerForm: baseWord,
      blankedEn: '',
      fullEnRaw: '',
      jpRaw: '',
      initialHint: formatSpellHint(baseWord),
    };
  }

  const rawEn = entryWithEx.exampleEn.replace(/\\/g, '').trim();
  const rawJp = (entryWithEx.exampleJp || '').replace(/\\/g, '').trim();
  const boldMatch = rawEn.match(/\*\*([^*]+)\*\*/);

  let answerForm = baseWord;
  let blankedEn = '';

  if (boldMatch) {
    answerForm = boldMatch[1].trim();
    blankedEn = rawEn.replace(/\*\*[^*]+\*\*/g, '________');
  } else {
    const cleanEn = stripWordMarkup(rawEn);
    const stem = baseWord.length > 4 ? baseWord.slice(0, baseWord.length - 1) : baseWord;
    const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b(${escaped}[a-z]*)\\b`, 'i');
    const found = cleanEn.match(regex);
    if (found) {
      answerForm = found[1];
      blankedEn = cleanEn.replace(new RegExp(`\\b${escaped}[a-z]*\\b`, 'gi'), '________');
    } else {
      blankedEn = cleanEn;
    }
  }

  return {
    hasExample: true,
    answerForm,
    blankedEn,
    fullEnRaw: rawEn,
    jpRaw: rawJp,
    initialHint: formatSpellHint(answerForm),
  };
}

function getPrimaryMeaningPlain(word: WordItem, includePos: boolean): string {
  const entries = parseWordEntries(word);
  const first = entries[0];
  if (!first) return stripWordMarkup(word.meaning);
  const pos = includePos && first.posTag ? `${first.posTag} ` : '';
  return `${pos}${stripWordMarkup(first.meaningText)}`;
}

function getMeaningsRaw(word: WordItem, limit: MeaningLimitMode, includePos: boolean): {
  raw: string;
  count: number;
} {
  const entries = parseWordEntries(word).slice(0, limit);
  if (entries.length === 0) {
    return { raw: word.meaning, count: 1 };
  }
  const parts = entries.map(e => {
    const num = e.circledNum && entries.length > 1 ? `${e.circledNum}` : '';
    const pos = includePos && e.posTag ? `${e.posTag} ` : '';
    return `${num}${pos}${e.meaningText}`.trim();
  });
  return { raw: parts.join(' / '), count: entries.length };
}

export function buildPdfTestSections(
  targetWords: WordItem[],
  allWords: WordItem[],
  settings: PdfRenderSettings
): GeneratedTestSection[] {
  if (targetWords.length === 0) return [];
  const rng = createSeededRng(settings.seed * 7919 + targetWords.length * 31);
  const distractorPool = allWords.length >= 12 ? allWords : targetWords;
  const labels: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];

  const formatsToUse: SingleTestFormat[] =
    settings.layoutMode === 'mixed_comprehensive'
      ? settings.mixedFormats.length > 0
        ? settings.mixedFormats
        : ['mc_en_to_jp', 'cloze_write', 'test_jp_to_en']
      : [settings.layoutMode as SingleTestFormat];

  // Partition words cleanly into sections (one per active format)
  const buckets: Array<{ format: SingleTestFormat; words: WordItem[] }> = formatsToUse.map(f => ({
    format: f,
    words: [],
  }));

  if (buckets.length === 1) {
    buckets[0].words = [...targetWords];
  } else {
    const perBucket = Math.floor(targetWords.length / buckets.length);
    let remainder = targetWords.length % buckets.length;
    let cursor = 0;
    for (const b of buckets) {
      const take = perBucket + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder--;
      b.words = targetWords.slice(cursor, cursor + take);
      cursor += take;
    }
  }

  let globalQIndex = 1;
  const sections: GeneratedTestSection[] = [];

  for (let sIdx = 0; sIdx < buckets.length; sIdx++) {
    const bucket = buckets[sIdx];
    if (bucket.words.length === 0) continue;

    const meta = TEST_FORMAT_META[bucket.format];
    const questions: GeneratedPdfQuestion[] = [];
    const wordBankSet: string[] = [];

    for (const w of bucket.words) {
      const entries = parseWordEntries(w);
      const baseWordText = stripWordMarkup(w.word);
      const phoneticText = settings.showPhonetics ? getWordPhonetic(w) : '';
      const posTag = settings.showPosTags ? entries[0]?.posTag || null : null;
      const { raw: meaningPromptRaw, count: meaningCount } = getMeaningsRaw(
        w,
        settings.meaningLimit,
        settings.showPosTags
      );
      const cloze = extractClozeData(w);

      // If cloze format lands on a word without an example sentence, treat cleanly as meaning->word fallback
      let effectiveFormat: SingleTestFormat = bucket.format;
      if (meta.isCloze && !cloze.hasExample) {
        effectiveFormat = bucket.format === 'cloze_choice' ? 'mc_jp_to_en' : 'test_jp_to_en';
      }

      let choices: PdfTestChoiceOption[] = [];
      let correctChoiceLabel: 'A' | 'B' | 'C' | 'D' | null = null;

      if (TEST_FORMAT_META[effectiveFormat].isChoice) {
        const isEnToJp = effectiveFormat === 'mc_en_to_jp';
        const isClozeChoice = effectiveFormat === 'cloze_choice';
        const correctText = isEnToJp
          ? getPrimaryMeaningPlain(w, false)
          : isClozeChoice
          ? cloze.answerForm
          : baseWordText;

        const usedKeys = new Set<string>([correctText.toLowerCase()]);
        const distractorTexts: string[] = [];

        // Prefer distractors starting with the same letter or similar POS for realistic test quality
        const firstCh = baseWordText.charAt(0).toLowerCase();
        const candidatePool = seededShuffle(distractorPool, rng);
        const sameLetterFirst = candidatePool.filter(
          c => c.id !== w.id && stripWordMarkup(c.word).charAt(0).toLowerCase() === firstCh
        );
        const orderedCandidates = [...sameLetterFirst.slice(0, 10), ...candidatePool];

        for (const cand of orderedCandidates) {
          if (distractorTexts.length >= 3) break;
          if (cand.id === w.id) continue;
          const text = isEnToJp
            ? getPrimaryMeaningPlain(cand, false)
            : stripWordMarkup(cand.word);
          const key = text.toLowerCase();
          if (!text || usedKeys.has(key)) continue;
          usedKeys.add(key);
          distractorTexts.push(text);
        }

        while (distractorTexts.length < 3) {
          distractorTexts.push(`—`);
        }

        const rawOpts = seededShuffle(
          [
            { text: correctText, isCorrect: true },
            ...distractorTexts.map(t => ({ text: t, isCorrect: false })),
          ],
          rng
        );

        choices = rawOpts.map((opt, oi) => {
          const label = labels[oi];
          if (opt.isCorrect) correctChoiceLabel = label;
          return { label, text: opt.text, isCorrect: opt.isCorrect };
        });
      }

      if (effectiveFormat === 'cloze_write' || effectiveFormat === 'cloze_choice') {
        wordBankSet.push(cloze.answerForm);
      }

      questions.push({
        qIndex: globalQIndex++,
        format: effectiveFormat,
        word: w,
        baseWordText,
        phoneticText,
        posTag,
        meaningPromptRaw,
        meaningCount,
        hasExample: cloze.hasExample,
        clozeAnswerForm: cloze.answerForm,
        clozeBlankedEn: cloze.blankedEn,
        clozeFullEnRaw: cloze.fullEnRaw,
        clozeJpRaw: cloze.jpRaw,
        clozeInitialHint: cloze.initialHint,
        spellHintText: formatSpellHint(baseWordText),
        choices,
        correctChoiceLabel,
      });
    }

    const wordBank =
      wordBankSet.length > 0 && settings.clozeShowWordBank
        ? seededShuffle(Array.from(new Set(wordBankSet)), rng)
        : [];

    sections.push({
      sectionIndex: sIdx + 1,
      format: bucket.format,
      title: meta.title,
      instruction: meta.instruction,
      questions,
      wordBank,
    });
  }

  return sections;
}

// ============================================================================
// Canvas 2D Drawing Primitives & Layout Helpers
// ============================================================================

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapPlainText(ctx: CanvasRenderingContext2D, rawText: string, maxWidth: number): string[] {
  const text = rawText.trim();
  if (!text) return [];
  const paragraphs = text.split(/\r?\n/);
  const result: string[] = [];
  const noLineStart = /^[、。）」』】〉》〕・,.;:!?！？%％]/;

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    const tokens = trimmed.match(/[A-Za-z0-9'’_-]+|\s+|[^\sA-Za-z0-9'’_-]/g) || [trimmed];
    let current = '';

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const isSpace = /^\s+$/.test(token);
      if (isSpace && current === '') continue;

      const candidate = current + token;
      if (ctx.measureText(candidate).width <= maxWidth || current === '') {
        if (current === '' && ctx.measureText(token).width > maxWidth && token.length > 1) {
          let chunk = '';
          for (const ch of token) {
            if (chunk && ctx.measureText(chunk + ch).width > maxWidth) {
              result.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        } else {
          current = candidate;
        }
      } else {
        if (noLineStart.test(token) && ctx.measureText(current + token).width <= maxWidth + 10) {
          current += token;
          continue;
        }
        result.push(current.trimEnd());
        current = isSpace ? '' : token;
      }
    }
    if (current.trim()) {
      result.push(current.trimEnd());
    }
  }
  return result;
}

function wrapStyledSegments(
  ctx: CanvasRenderingContext2D,
  rawText: string,
  maxWidth: number,
  baseFont: string,
  boldFont: string
): StyledLine[] {
  const segments = parseBoldSegments(rawText);
  if (segments.length === 0) return [];

  interface StyledToken {
    text: string;
    isBold: boolean;
    width: number;
    isSpace: boolean;
  }

  const tokens: StyledToken[] = [];
  for (const seg of segments) {
    const pieces = seg.text.match(/[A-Za-z0-9'’_-]+|\s+|[^\sA-Za-z0-9'’_-]/g) || [seg.text];
    ctx.font = seg.isBold ? boldFont : baseFont;
    for (const piece of pieces) {
      const isSpace = /^\s+$/.test(piece);
      tokens.push({
        text: piece,
        isBold: seg.isBold,
        width: ctx.measureText(piece).width,
        isSpace,
      });
    }
  }

  const lines: StyledLine[] = [];
  let currentLine: StyledSpan[] = [];
  let currentWidth = 0;
  const noLineStart = /^[、。）」』】〉》〕・,.;:!?！？%％]/;

  const pushTokenToLine = (tok: { text: string; isBold: boolean; width: number }) => {
    const last = currentLine[currentLine.length - 1];
    if (last && last.isBold === tok.isBold) {
      last.text += tok.text;
      last.width += tok.width;
    } else {
      currentLine.push({ text: tok.text, isBold: tok.isBold, width: tok.width });
    }
    currentWidth += tok.width;
  };

  const commitLine = () => {
    while (currentLine.length > 0 && /^\s+$/.test(currentLine[currentLine.length - 1].text)) {
      currentLine.pop();
    }
    if (currentLine.length > 0) {
      lines.push(currentLine);
    }
    currentLine = [];
    currentWidth = 0;
  };

  for (const tok of tokens) {
    if (tok.isSpace && currentLine.length === 0) continue;

    if (currentWidth + tok.width <= maxWidth || currentLine.length === 0) {
      if (currentLine.length === 0 && tok.width > maxWidth && tok.text.length > 1) {
        ctx.font = tok.isBold ? boldFont : baseFont;
        for (const ch of tok.text) {
          const cw = ctx.measureText(ch).width;
          if (currentWidth > 0 && currentWidth + cw > maxWidth) {
            commitLine();
          }
          pushTokenToLine({ text: ch, isBold: tok.isBold, width: cw });
        }
      } else {
        pushTokenToLine(tok);
      }
    } else {
      if (noLineStart.test(tok.text) && currentWidth + tok.width <= maxWidth + 10) {
        pushTokenToLine(tok);
        continue;
      }
      commitLine();
      if (!tok.isSpace) {
        pushTokenToLine(tok);
      }
    }
  }

  if (currentLine.length > 0) {
    commitLine();
  }
  return lines;
}

function drawStyledLine(
  ctx: CanvasRenderingContext2D,
  line: StyledLine,
  x: number,
  y: number,
  baseFont: string,
  boldFont: string,
  baseColor: string,
  boldColor: string
) {
  let curX = x;
  for (const span of line) {
    ctx.font = span.isBold ? boldFont : baseFont;
    ctx.fillStyle = span.isBold ? boldColor : baseColor;
    ctx.fillText(span.text, curX, y);
    curX += span.width;
  }
}

// ============================================================================
// Study Sheet Card Layout & Drawing (1-col Detailed / 2-col Compact)
// ============================================================================

interface PreparedStudyCard {
  wordId: number;
  wordText: string;
  phoneticText: string;
  phoneticOnNewLine: boolean;
  wordOnNewLine: boolean;
  wordLines: string[];
  meanings: PreparedMeaningBlock[];
  exampleEnLines: StyledLine[];
  exampleJpLines: StyledLine[];
  tipLines: string[];
  grammarLines: string[];
  extraLines: string[];
  noteLines: string[];
  height: number;
}

function prepareStudyCard(
  ctx: CanvasRenderingContext2D,
  w: WordItem,
  cardWidth: number,
  compact: boolean,
  opts: PdfRenderSettings
): PreparedStudyCard {
  const padX = compact ? 12 : 14;
  const padY = compact ? 10 : 12;
  const innerW = cardWidth - padX * 2;
  const checkboxReserve = opts.checkboxCount === 3 ? 52 : opts.checkboxCount === 1 ? 20 : 0;
  const headerAvailW = innerW - checkboxReserve;

  const idLabel = opts.showWordId ? `No.${w.id}` : '';
  ctx.font = `700 11px ${PDF_MONO_FONT}`;
  const idW = idLabel ? ctx.measureText(idLabel).width : 0;

  const wordText = stripWordMarkup(w.word);
  const wordFontSize = compact ? 15 : 17;
  ctx.font = `800 ${wordFontSize}px ${PDF_SANS_FONT}`;
  const wordW = ctx.measureText(wordText).width;

  const phoneticText = opts.showPhonetics ? getWordPhonetic(w) : '';
  ctx.font = `400 11px ${PDF_IPA_FONT}`;
  const phoneticW = phoneticText ? ctx.measureText(phoneticText).width : 0;

  const idGap = idLabel ? 8 : 0;
  let wordOnNewLine = false;
  let phoneticOnNewLine = false;
  let wordLines = [wordText];

  if (idW + idGap + wordW > headerAvailW) {
    if (idLabel) wordOnNewLine = true;
    ctx.font = `800 ${wordFontSize}px ${PDF_SANS_FONT}`;
    wordLines = wrapPlainText(ctx, wordText, idLabel ? innerW : headerAvailW);
    if (phoneticText) {
      const lastWordLineW = ctx.measureText(wordLines[wordLines.length - 1] || '').width;
      const availForPhonetic = idLabel ? innerW : headerAvailW;
      phoneticOnNewLine = lastWordLineW + 8 + phoneticW > availForPhonetic;
    }
  } else if (phoneticText && idW + idGap + wordW + 8 + phoneticW > headerAvailW) {
    phoneticOnNewLine = true;
  }

  let headerH = wordOnNewLine
    ? 16 + wordLines.length * (wordFontSize + 4)
    : wordLines.length * (wordFontSize + 5);
  if (phoneticText && phoneticOnNewLine) headerH += 15;

  const entries = parseWordEntries(w);
  const meaningFontSize = compact ? 11 : 12;
  const meaningLineH = compact ? 16 : 18;
  const meaningBaseFont = `500 ${meaningFontSize}px ${PDF_SANS_FONT}`;
  const meaningBoldFont = `800 ${meaningFontSize}px ${PDF_SANS_FONT}`;
  const meanings: PreparedMeaningBlock[] = [];
  let meaningsH = 0;

  for (const entry of entries.slice(0, opts.meaningLimit)) {
    const prefixParts: string[] = [];
    if (entry.circledNum) prefixParts.push(entry.circledNum);
    if (opts.showPosTags && entry.posTag) prefixParts.push(entry.posTag);
    const prefix = prefixParts.length > 0 ? `${prefixParts.join(' ')} ` : '';

    ctx.font = `700 ${meaningFontSize}px ${PDF_SANS_FONT}`;
    const prefixW = prefix ? Math.min(ctx.measureText(prefix).width, innerW * 0.42) : 0;

    const lines = wrapStyledSegments(
      ctx,
      entry.meaningText,
      Math.max(80, innerW - prefixW),
      meaningBaseFont,
      meaningBoldFont
    );
    const safeLines: StyledLine[] =
      lines.length > 0
        ? lines
        : [[{ text: stripWordMarkup(entry.meaningText), isBold: false, width: 40 }]];
    meanings.push({ prefix, prefixWidth: prefixW, lines: safeLines });
    meaningsH += 3 + safeLines.length * meaningLineH;
  }

  const firstEx =
    opts.showExampleEn || opts.showExampleJp ? entries.find(e => e.exampleEn || e.exampleJp) : undefined;
  let exampleEnLines: StyledLine[] = [];
  let exampleJpLines: StyledLine[] = [];
  let exampleH = 0;

  if (firstEx) {
    if (opts.showExampleEn && firstEx.exampleEn) {
      exampleEnLines = wrapStyledSegments(
        ctx,
        firstEx.exampleEn,
        innerW,
        `500 11px ${PDF_SANS_FONT}`,
        `800 11px ${PDF_SANS_FONT}`
      );
    }
    if (opts.showExampleJp && firstEx.exampleJp) {
      exampleJpLines = wrapStyledSegments(
        ctx,
        firstEx.exampleJp,
        innerW,
        `400 11px ${PDF_SANS_FONT}`,
        `700 11px ${PDF_SANS_FONT}`
      );
    }
    if (exampleEnLines.length > 0 || exampleJpLines.length > 0) {
      exampleH =
        11 +
        exampleEnLines.length * 16 +
        (exampleJpLines.length > 0
          ? (exampleEnLines.length > 0 ? 2 : 0) + exampleJpLines.length * 16
          : 0);
    }
  }

  const needInsights = opts.showMemoryTip || opts.showGrammarNote || opts.showDerivativesIdioms;
  const insights = needInsights ? getWordInsights(w) : null;

  let tipLines: string[] = [];
  let tipH = 0;
  if (opts.showMemoryTip && insights?.memoryTip) {
    ctx.font = `400 10px ${PDF_SANS_FONT}`;
    tipLines = wrapPlainText(ctx, `覚え方: ${insights.memoryTip}`, innerW);
    if (tipLines.length > 0) tipH = 5 + tipLines.length * 14;
  }

  let grammarLines: string[] = [];
  let grammarH = 0;
  if (opts.showGrammarNote && insights?.grammarNote) {
    ctx.font = `400 10px ${PDF_SANS_FONT}`;
    grammarLines = wrapPlainText(ctx, `語法・備考: ${insights.grammarNote}`, innerW);
    if (grammarLines.length > 0) grammarH = 4 + grammarLines.length * 14;
  }

  let extraLines: string[] = [];
  let extraH = 0;
  if (opts.showDerivativesIdioms && insights) {
    const parts: string[] = [];
    if (insights.derivatives.length > 0) {
      parts.push(
        `派生: ${insights.derivatives
          .slice(0, 3)
          .map(d => `${d.word}(${d.meaning})`)
          .join(' / ')}`
      );
    }
    if (insights.idioms.length > 0) {
      parts.push(
        `熟語: ${insights.idioms
          .slice(0, 2)
          .map(id => `${id.phrase}「${id.meaning}」`)
          .join(' / ')}`
      );
    }
    if (parts.length > 0) {
      ctx.font = `400 10px ${PDF_SANS_FONT}`;
      extraLines = wrapPlainText(ctx, parts.join('  '), innerW);
      if (extraLines.length > 0) extraH = 4 + extraLines.length * 14;
    }
  }

  let noteLines: string[] = [];
  let noteH = 0;
  const userNote = opts.showPersonalNote ? opts.userNotes[w.id] : '';
  if (userNote) {
    ctx.font = `500 10px ${PDF_SANS_FONT}`;
    noteLines = wrapPlainText(ctx, `メモ: ${userNote}`, innerW);
    if (noteLines.length > 0) noteH = 4 + noteLines.length * 14;
  }

  const totalHeight = Math.ceil(
    padY + headerH + 3 + meaningsH + exampleH + tipH + grammarH + extraH + noteH + padY
  );
  return {
    wordId: w.id,
    wordText,
    phoneticText,
    phoneticOnNewLine,
    wordOnNewLine,
    wordLines,
    meanings,
    exampleEnLines,
    exampleJpLines,
    tipLines,
    grammarLines,
    extraLines,
    noteLines,
    height: totalHeight,
  };
}

function drawStudyCard(
  ctx: CanvasRenderingContext2D,
  card: PreparedStudyCard,
  x: number,
  y: number,
  cardWidth: number,
  cardHeight: number,
  compact: boolean,
  opts: PdfRenderSettings
) {
  const padX = compact ? 12 : 14;
  const padY = compact ? 10 : 12;
  const innerX = x + padX;
  const innerW = cardWidth - padX * 2;
  const redMode = opts.redSheetMode;

  const meaningBaseColor = redMode === 'all' ? '#e11d48' : '#111827';
  const meaningBoldColor = redMode === 'off' ? '#030712' : '#e11d48';
  const jpExBaseColor = redMode === 'all' ? '#e11d48' : '#4b5563';
  const jpExBoldColor = redMode === 'off' ? '#1f2937' : '#e11d48';

  drawRoundedRectPath(ctx, x, y, cardWidth, cardHeight, 10);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#d1d5db';
  ctx.stroke();

  if (opts.checkboxCount > 0) {
    const boxSize = 12;
    const gap = 4;
    const count = opts.checkboxCount;
    const startX = x + cardWidth - padX - (boxSize * count + gap * (count - 1));
    const boxY = y + padY + 2;
    ctx.strokeStyle = '#9ca3af';
    ctx.lineWidth = 1;
    for (let i = 0; i < count; i++) {
      const bx = startX + i * (boxSize + gap);
      drawRoundedRectPath(ctx, bx, boxY, boxSize, boxSize, 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.stroke();
    }
  }

  let curY = y + padY;
  const wordFontSize = compact ? 15 : 17;
  ctx.textBaseline = 'top';

  const idLabel = opts.showWordId ? `No.${card.wordId}` : '';
  ctx.font = `700 11px ${PDF_MONO_FONT}`;
  const idW = idLabel ? ctx.measureText(idLabel).width : 0;
  const idGap = idLabel ? 8 : 0;

  if (!card.wordOnNewLine) {
    if (idLabel) {
      ctx.fillStyle = '#6b7280';
      ctx.fillText(idLabel, innerX, curY + (compact ? 3 : 4));
    }

    const wordX = innerX + idW + idGap;
    ctx.font = `800 ${wordFontSize}px ${PDF_SANS_FONT}`;
    ctx.fillStyle = '#030712';
    for (let li = 0; li < card.wordLines.length; li++) {
      ctx.fillText(card.wordLines[li], li === 0 ? wordX : innerX, curY);
      if (li === card.wordLines.length - 1 && card.phoneticText && !card.phoneticOnNewLine) {
        const lw = ctx.measureText(card.wordLines[li]).width;
        const baseX = li === 0 ? wordX : innerX;
        ctx.font = `400 11px ${PDF_IPA_FONT}`;
        ctx.fillStyle = '#4b5563';
        ctx.fillText(card.phoneticText, baseX + lw + 8, curY + (compact ? 3 : 4));
      }
      curY += wordFontSize + 5;
    }
    if (card.phoneticText && card.phoneticOnNewLine) {
      ctx.font = `400 11px ${PDF_IPA_FONT}`;
      ctx.fillStyle = '#4b5563';
      ctx.fillText(card.phoneticText, innerX, curY, innerW);
      curY += 15;
    }
  } else {
    if (idLabel) {
      ctx.fillStyle = '#6b7280';
      ctx.fillText(idLabel, innerX, curY);
      curY += 16;
    }
    ctx.font = `800 ${wordFontSize}px ${PDF_SANS_FONT}`;
    ctx.fillStyle = '#030712';
    for (let li = 0; li < card.wordLines.length; li++) {
      ctx.fillText(card.wordLines[li], innerX, curY);
      if (li === card.wordLines.length - 1 && card.phoneticText && !card.phoneticOnNewLine) {
        const lw = ctx.measureText(card.wordLines[li]).width;
        ctx.font = `400 11px ${PDF_IPA_FONT}`;
        ctx.fillStyle = '#4b5563';
        ctx.fillText(card.phoneticText, innerX + lw + 8, curY + (compact ? 3 : 4));
      }
      curY += wordFontSize + 4;
    }
    if (card.phoneticText && card.phoneticOnNewLine) {
      ctx.font = `400 11px ${PDF_IPA_FONT}`;
      ctx.fillStyle = '#4b5563';
      ctx.fillText(card.phoneticText, innerX, curY, innerW);
      curY += 15;
    }
  }

  curY += 3;

  const meaningFontSize = compact ? 11 : 12;
  const meaningLineH = compact ? 16 : 18;
  const meaningBaseFont = `500 ${meaningFontSize}px ${PDF_SANS_FONT}`;
  const meaningBoldFont = `800 ${meaningFontSize}px ${PDF_SANS_FONT}`;

  for (const m of card.meanings) {
    curY += 3;
    if (m.prefix) {
      ctx.font = `700 ${meaningFontSize}px ${PDF_SANS_FONT}`;
      ctx.fillStyle = redMode === 'all' ? '#e11d48' : '#374151';
      ctx.fillText(m.prefix, innerX, curY);
    }
    for (const line of m.lines) {
      drawStyledLine(
        ctx,
        line,
        innerX + m.prefixWidth,
        curY,
        meaningBaseFont,
        meaningBoldFont,
        meaningBaseColor,
        meaningBoldColor
      );
      curY += meaningLineH;
    }
  }

  if (card.exampleEnLines.length > 0 || card.exampleJpLines.length > 0) {
    curY += 5;
    ctx.beginPath();
    ctx.moveTo(innerX, curY);
    ctx.lineTo(innerX + innerW, curY);
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 1;
    ctx.stroke();
    curY += 6;

    for (const line of card.exampleEnLines) {
      drawStyledLine(
        ctx,
        line,
        innerX,
        curY,
        `500 11px ${PDF_SANS_FONT}`,
        `800 11px ${PDF_SANS_FONT}`,
        '#1f2937',
        '#030712'
      );
      curY += 16;
    }
    if (card.exampleJpLines.length > 0) {
      if (card.exampleEnLines.length > 0) curY += 2;
      for (const line of card.exampleJpLines) {
        drawStyledLine(
          ctx,
          line,
          innerX,
          curY,
          `400 11px ${PDF_SANS_FONT}`,
          `700 11px ${PDF_SANS_FONT}`,
          jpExBaseColor,
          jpExBoldColor
        );
        curY += 16;
      }
    }
  }

  if (card.tipLines.length > 0) {
    curY += 5;
    ctx.font = `400 10px ${PDF_SANS_FONT}`;
    ctx.fillStyle = redMode === 'all' ? '#e11d48' : '#4b5563';
    for (const line of card.tipLines) {
      ctx.fillText(line, innerX, curY);
      curY += 14;
    }
  }

  if (card.grammarLines.length > 0) {
    curY += 4;
    ctx.font = `400 10px ${PDF_SANS_FONT}`;
    ctx.fillStyle = '#4b5563';
    for (const line of card.grammarLines) {
      ctx.fillText(line, innerX, curY);
      curY += 14;
    }
  }

  if (card.extraLines.length > 0) {
    curY += 4;
    ctx.font = `400 10px ${PDF_SANS_FONT}`;
    ctx.fillStyle = '#374151';
    for (const line of card.extraLines) {
      ctx.fillText(line, innerX, curY);
      curY += 14;
    }
  }

  if (card.noteLines.length > 0) {
    curY += 4;
    ctx.font = `500 10px ${PDF_SANS_FONT}`;
    ctx.fillStyle = '#6d28d9';
    for (const line of card.noteLines) {
      ctx.fillText(line, innerX, curY);
      curY += 14;
    }
  }
}

// ============================================================================
// Test Page Blocks (Section Header, Word Bank, All 7 Question Formats,
// Separate Answer Sheet, Red-Sheet Answer Key with Examples & Explanations)
// ============================================================================

type TestRenderBlock =
  | {
      kind: 'section_header';
      sectionIndex: number;
      title: string;
      instruction: string;
      height: number;
    }
  | {
      kind: 'word_bank';
      lines: string[][];
      height: number;
    }
  | {
      kind: 'question_written';
      q: GeneratedPdfQuestion;
      promptLines: StyledLine[];
      hintText: string;
      height: number;
    }
  | {
      kind: 'question_mc';
      q: GeneratedPdfQuestion;
      promptLines: StyledLine[];
      choiceLines: Array<{ label: 'A' | 'B' | 'C' | 'D'; lines: string[] }>;
      choiceRowsHeight: number;
      height: number;
    }
  | {
      kind: 'question_cloze';
      q: GeneratedPdfQuestion;
      enLines: string[];
      jpLines: string[];
      choiceLines: Array<{ label: 'A' | 'B' | 'C' | 'D'; lines: string[] }>;
      height: number;
    };

function prepareTestBlocks(
  ctx: CanvasRenderingContext2D,
  sections: GeneratedTestSection[],
  contentW: number,
  settings: PdfRenderSettings
): TestRenderBlock[] {
  const blocks: TestRenderBlock[] = [];
  const showSectionBanner = settings.layoutMode === 'mixed_comprehensive' || sections.length > 1;

  for (const sec of sections) {
    if (showSectionBanner) {
      blocks.push({
        kind: 'section_header',
        sectionIndex: sec.sectionIndex,
        title: `大問 ${sec.sectionIndex}：${sec.title}（${sec.questions.length}問）`,
        instruction: sec.instruction,
        height: 40,
      });
    }

    if (sec.wordBank.length > 0) {
      // Pack word bank pills cleanly across rows of max width (contentW - 24)
      ctx.font = `700 10.5px ${PDF_SANS_FONT}`;
      const maxRowW = contentW - 24;
      const rows: string[][] = [];
      let curRow: string[] = [];
      let curW = 0;

      for (const word of sec.wordBank) {
        const pillW = ctx.measureText(word).width + 16;
        if (curRow.length > 0 && curW + pillW + 6 > maxRowW) {
          rows.push(curRow);
          curRow = [word];
          curW = pillW;
        } else {
          curRow.push(word);
          curW += pillW + 6;
        }
      }
      if (curRow.length > 0) rows.push(curRow);
      const wbHeight = 26 + rows.length * 22 + 6;
      blocks.push({ kind: 'word_bank', lines: rows, height: wbHeight });
    }

    for (const q of sec.questions) {
      if (q.format === 'cloze_write' || q.format === 'cloze_choice') {
        const innerW = contentW - 20;
        const promptLeftOffset = 34;
        const enAvailW = innerW - promptLeftOffset;
        ctx.font = `500 11.5px ${PDF_SANS_FONT}`;
        const enText =
          settings.clozeShowInitialHint && q.format === 'cloze_write'
            ? q.clozeBlankedEn.replace('________', `[ ${q.clozeInitialHint} ]`)
            : q.clozeBlankedEn;
        const enLines = wrapPlainText(ctx, enText, enAvailW);

        let jpLines: string[] = [];
        if (settings.clozeShowJp && q.clozeJpRaw) {
          ctx.font = `400 10.5px ${PDF_SANS_FONT}`;
          jpLines = wrapPlainText(ctx, stripWordMarkup(q.clozeJpRaw), enAvailW);
        }

        let choiceLines: Array<{ label: 'A' | 'B' | 'C' | 'D'; lines: string[] }> = [];
        let extraH = 0;
        if (q.format === 'cloze_choice') {
          const colW = (enAvailW - 12) / 2;
          ctx.font = `600 10.5px ${PDF_SANS_FONT}`;
          choiceLines = q.choices.map(c => ({
            label: c.label,
            lines: wrapPlainText(ctx, c.text, colW - 24),
          }));
          const row1H =
            Math.max(choiceLines[0]?.lines.length || 1, choiceLines[1]?.lines.length || 1) * 15;
          const row2H =
            Math.max(choiceLines[2]?.lines.length || 1, choiceLines[3]?.lines.length || 1) * 15;
          extraH = 6 + row1H + 4 + row2H;
        } else {
          extraH = 24; // blank writing line
        }

        const height =
          10 +
          enLines.length * 16 +
          (jpLines.length > 0 ? 3 + jpLines.length * 14 : 0) +
          extraH +
          10;

        blocks.push({
          kind: 'question_cloze',
          q,
          enLines,
          jpLines,
          choiceLines,
          height,
        });
      } else if (q.format === 'mc_en_to_jp' || q.format === 'mc_jp_to_en') {
        const innerW = contentW - 20;
        const promptLeftOffset = 34;
        const promptAvailW = innerW - promptLeftOffset;
        let promptLines: StyledLine[] = [];

        if (q.format === 'mc_en_to_jp') {
          const label = q.phoneticText ? `${q.baseWordText}  ${q.phoneticText}` : q.baseWordText;
          promptLines = wrapStyledSegments(
            ctx,
            `**${q.baseWordText}**${q.phoneticText ? `  ${q.phoneticText}` : ''}`,
            promptAvailW,
            `500 12.5px ${PDF_SANS_FONT}`,
            `800 13px ${PDF_SANS_FONT}`
          );
          if (promptLines.length === 0) {
            promptLines = [[{ text: label, isBold: true, width: 120 }]];
          }
        } else {
          promptLines = wrapStyledSegments(
            ctx,
            q.meaningPromptRaw,
            promptAvailW,
            `500 11.5px ${PDF_SANS_FONT}`,
            `700 11.5px ${PDF_SANS_FONT}`
          );
        }

        const colW = (promptAvailW - 12) / 2;
        ctx.font = `500 10.5px ${PDF_SANS_FONT}`;
        const choiceLines = q.choices.map(c => ({
          label: c.label,
          lines: wrapPlainText(ctx, c.text, colW - 24),
        }));
        const row1H =
          Math.max(choiceLines[0]?.lines.length || 1, choiceLines[1]?.lines.length || 1) * 15;
        const row2H =
          Math.max(choiceLines[2]?.lines.length || 1, choiceLines[3]?.lines.length || 1) * 15;
        const choiceRowsHeight = row1H + 4 + row2H;

        const height = 10 + Math.max(1, promptLines.length) * 17 + 6 + choiceRowsHeight + 10;
        blocks.push({
          kind: 'question_mc',
          q,
          promptLines,
          choiceLines,
          choiceRowsHeight,
          height,
        });
      } else {
        // Written formats: test_en_to_jp, test_jp_to_en, spell_hint
        const promptColW = Math.floor(contentW * 0.48) - 44;
        let promptLines: StyledLine[] = [];
        let hintText = '';

        if (q.format === 'test_en_to_jp') {
          promptLines = wrapStyledSegments(
            ctx,
            `**${q.baseWordText}**`,
            promptColW,
            `500 13px ${PDF_SANS_FONT}`,
            `800 13.5px ${PDF_SANS_FONT}`
          );
          const posPart = q.posTag || '';
          const cntPart = q.meaningCount > 1 ? `(${q.meaningCount}つ)` : '';
          hintText = [posPart, cntPart, q.phoneticText].filter(Boolean).join(' ');
        } else if (q.format === 'spell_hint') {
          promptLines = wrapStyledSegments(
            ctx,
            q.meaningPromptRaw,
            promptColW,
            `500 11.5px ${PDF_SANS_FONT}`,
            `700 11.5px ${PDF_SANS_FONT}`
          );
          hintText = q.spellHintText;
        } else {
          // test_jp_to_en
          promptLines = wrapStyledSegments(
            ctx,
            q.meaningPromptRaw,
            promptColW,
            `500 11.5px ${PDF_SANS_FONT}`,
            `700 11.5px ${PDF_SANS_FONT}`
          );
          hintText = q.phoneticText;
        }

        const height = Math.max(40, 18 + Math.max(1, promptLines.length) * 16);
        blocks.push({
          kind: 'question_written',
          q,
          promptLines,
          hintText,
          height,
        });
      }
    }
  }

  return blocks;
}

function drawTestBlock(
  ctx: CanvasRenderingContext2D,
  block: TestRenderBlock,
  x: number,
  y: number,
  contentW: number,
  settings: PdfRenderSettings
) {
  ctx.textBaseline = 'top';

  if (block.kind === 'section_header') {
    drawRoundedRectPath(ctx, x, y, contentW, block.height, 8);
    ctx.fillStyle = '#f3f4f6';
    ctx.fill();
    ctx.strokeStyle = '#d1d5db';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = `800 12px ${PDF_SANS_FONT}`;
    ctx.fillStyle = '#111827';
    ctx.fillText(block.title, x + 12, y + 7, contentW - 24);

    ctx.font = `500 10px ${PDF_SANS_FONT}`;
    ctx.fillStyle = '#4b5563';
    ctx.fillText(block.instruction, x + 12, y + 23, contentW - 24);
    return;
  }

  if (block.kind === 'word_bank') {
    drawRoundedRectPath(ctx, x, y, contentW, block.height, 8);
    ctx.fillStyle = '#fafafa';
    ctx.fill();
    ctx.strokeStyle = '#9ca3af';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = `700 10px ${PDF_SANS_FONT}`;
    ctx.fillStyle = '#374151';
    ctx.fillText('【語群】空欄に入る語を以下から選びなさい（必要に応じて活用させる場合あり）', x + 12, y + 7);

    let ry = y + 24;
    ctx.font = `700 10.5px ${PDF_SANS_FONT}`;
    for (const row of block.lines) {
      let rx = x + 12;
      for (const word of row) {
        const w = ctx.measureText(word).width + 16;
        drawRoundedRectPath(ctx, rx, ry, w, 17, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#d1d5db';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = '#111827';
        ctx.fillText(word, rx + 8, ry + 3);
        rx += w + 6;
      }
      ry += 22;
    }
    return;
  }

  if (block.kind === 'question_written') {
    const { q, promptLines, hintText, height } = block;
    const splitX = x + Math.floor(contentW * 0.48);
    const rightX = splitX + 12;
    const rightEndX = x + contentW - 10;

    drawRoundedRectPath(ctx, x, y, contentW, height, 8);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#d1d5db';
    ctx.lineWidth = 1;
    ctx.stroke();

    const numLabel = settings.showWordId ? `(${q.qIndex}) No.${q.word.id}` : `(${q.qIndex})`;
    ctx.font = `700 10px ${PDF_MONO_FONT}`;
    ctx.fillStyle = '#4b5563';
    ctx.fillText(numLabel, x + 10, y + 10);
    const numW = ctx.measureText(numLabel).width;

    const promptX = x + 10 + numW + 8;
    let py = y + 9;
    const baseF =
      q.format === 'test_en_to_jp' ? `500 13px ${PDF_SANS_FONT}` : `500 11.5px ${PDF_SANS_FONT}`;
    const boldF =
      q.format === 'test_en_to_jp' ? `800 13.5px ${PDF_SANS_FONT}` : `700 11.5px ${PDF_SANS_FONT}`;

    for (const line of promptLines) {
      drawStyledLine(ctx, line, promptX, py, baseF, boldF, '#111827', '#030712');
      py += 16;
    }

    if (settings.checkboxCount > 0) {
      const boxSize = 11;
      const gap = 3;
      const count = settings.checkboxCount;
      const boxesTotalW = count * boxSize + (count - 1) * gap;
      const boxStartX = rightEndX - boxesTotalW;
      const boxY = y + Math.floor((height - boxSize) / 2);
      ctx.strokeStyle = '#9ca3af';
      ctx.lineWidth = 1;
      for (let i = 0; i < count; i++) {
        drawRoundedRectPath(ctx, boxStartX + i * (boxSize + gap), boxY, boxSize, boxSize, 2);
        ctx.stroke();
      }
    }

    const lineEndX =
      settings.checkboxCount > 0
        ? rightEndX - (settings.checkboxCount * 11 + (settings.checkboxCount - 1) * 3 + 10)
        : rightEndX;

    if (hintText) {
      ctx.font = `500 10.5px ${q.format === 'spell_hint' ? PDF_MONO_FONT : PDF_SANS_FONT}`;
      ctx.fillStyle = q.format === 'spell_hint' ? '#374151' : '#6b7280';
      ctx.fillText(hintText, rightX, y + 7, lineEndX - rightX);
    }

    const lineY = y + height - 10;
    ctx.beginPath();
    ctx.moveTo(rightX, lineY);
    ctx.lineTo(lineEndX, lineY);
    ctx.strokeStyle = '#9ca3af';
    ctx.lineWidth = 1;
    ctx.stroke();
    return;
  }

  if (block.kind === 'question_mc') {
    const { q, promptLines, choiceLines, height } = block;
    drawRoundedRectPath(ctx, x, y, contentW, height, 8);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#d1d5db';
    ctx.lineWidth = 1;
    ctx.stroke();

    const qNum = `(${q.qIndex})`;
    ctx.font = `800 11px ${PDF_MONO_FONT}`;
    ctx.fillStyle = '#374151';
    ctx.fillText(qNum, x + 10, y + 10);

    const promptX = x + 44;
    let py = y + 9;
    const baseF =
      q.format === 'mc_en_to_jp' ? `500 12.5px ${PDF_SANS_FONT}` : `500 11.5px ${PDF_SANS_FONT}`;
    const boldF =
      q.format === 'mc_en_to_jp' ? `800 13px ${PDF_SANS_FONT}` : `700 11.5px ${PDF_SANS_FONT}`;

    for (const line of promptLines) {
      drawStyledLine(ctx, line, promptX, py, baseF, boldF, '#111827', '#030712');
      py += 17;
    }

    if (settings.showWordId) {
      const idStr = `No.${q.word.id}`;
      ctx.font = `600 9.5px ${PDF_MONO_FONT}`;
      ctx.fillStyle = '#9ca3af';
      const idW = ctx.measureText(idStr).width;
      ctx.fillText(idStr, x + contentW - 10 - idW, y + 10);
    }

    py += 5;
    const colW = (contentW - 20 - 34 - 12) / 2;
    const drawChoice = (opt: { label: 'A' | 'B' | 'C' | 'D'; lines: string[] }, cx: number, cy: number) => {
      ctx.font = `800 10.5px ${PDF_MONO_FONT}`;
      ctx.fillStyle = '#111827';
      ctx.fillText(`${opt.label}.`, cx, cy);
      ctx.font = `500 10.5px ${PDF_SANS_FONT}`;
      ctx.fillStyle = '#1f2937';
      let ly = cy;
      for (const l of opt.lines) {
        ctx.fillText(l, cx + 20, ly);
        ly += 15;
      }
      return opt.lines.length * 15;
    };

    const h0 = drawChoice(choiceLines[0], promptX, py);
    const h1 = drawChoice(choiceLines[1], promptX + colW + 12, py);
    const row1H = Math.max(h0, h1) + 4;
    drawChoice(choiceLines[2], promptX, py + row1H);
    drawChoice(choiceLines[3], promptX + colW + 12, py + row1H);
    return;
  }

  if (block.kind === 'question_cloze') {
    const { q, enLines, jpLines, choiceLines, height } = block;
    drawRoundedRectPath(ctx, x, y, contentW, height, 8);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#d1d5db';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = `800 11px ${PDF_MONO_FONT}`;
    ctx.fillStyle = '#374151';
    ctx.fillText(`(${q.qIndex})`, x + 10, y + 10);

    if (settings.showWordId) {
      const idStr = `No.${q.word.id}`;
      ctx.font = `600 9.5px ${PDF_MONO_FONT}`;
      ctx.fillStyle = '#9ca3af';
      const idW = ctx.measureText(idStr).width;
      ctx.fillText(idStr, x + contentW - 10 - idW, y + 10);
    }

    const promptX = x + 44;
    let curY = y + 9;
    ctx.font = `500 11.5px ${PDF_SANS_FONT}`;
    ctx.fillStyle = '#030712';
    for (const line of enLines) {
      ctx.fillText(line, promptX, curY);
      curY += 16;
    }

    if (jpLines.length > 0) {
      curY += 3;
      ctx.font = `400 10.5px ${PDF_SANS_FONT}`;
      ctx.fillStyle = '#4b5563';
      for (const line of jpLines) {
        ctx.fillText(line, promptX, curY);
        curY += 14;
      }
    }

    if (q.format === 'cloze_choice') {
      curY += 6;
      const colW = (contentW - 20 - 34 - 12) / 2;
      const drawChoice = (opt: { label: 'A' | 'B' | 'C' | 'D'; lines: string[] }, cx: number, cy: number) => {
        ctx.font = `800 10.5px ${PDF_MONO_FONT}`;
        ctx.fillStyle = '#111827';
        ctx.fillText(`${opt.label}.`, cx, cy);
        ctx.font = `600 10.5px ${PDF_SANS_FONT}`;
        ctx.fillStyle = '#1f2937';
        let ly = cy;
        for (const l of opt.lines) {
          ctx.fillText(l, cx + 20, ly);
          ly += 15;
        }
        return opt.lines.length * 15;
      };
      const h0 = drawChoice(choiceLines[0], promptX, curY);
      const h1 = drawChoice(choiceLines[1], promptX + colW + 12, curY);
      const row1H = Math.max(h0, h1) + 4;
      drawChoice(choiceLines[2], promptX, curY + row1H);
      drawChoice(choiceLines[3], promptX + colW + 12, curY + row1H);
    } else {
      curY += 6;
      ctx.font = `600 10px ${PDF_SANS_FONT}`;
      ctx.fillStyle = '#6b7280';
      ctx.fillText('解答：', promptX, curY + 2);
      const labelW = ctx.measureText('解答：').width;
      const lineY = curY + 15;
      ctx.beginPath();
      ctx.moveTo(promptX + labelW + 4, lineY);
      ctx.lineTo(Math.min(x + contentW - 14, promptX + labelW + 210), lineY);
      ctx.strokeStyle = '#9ca3af';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
}

// ============================================================================
// Answer Key Item Layout (Red-Sheet + Examples + Explanations)
// ============================================================================

interface PreparedAnswerCard {
  qIndex: number;
  wordId: number;
  formatLabel: string;
  answerText: string;
  choiceBadge: string | null;
  meaningLines: StyledLine[];
  exampleEnLines: StyledLine[];
  exampleJpLines: StyledLine[];
  noteLines: string[];
  height: number;
}

function prepareAnswerCard(
  ctx: CanvasRenderingContext2D,
  q: GeneratedPdfQuestion,
  cardWidth: number,
  settings: PdfRenderSettings
): PreparedAnswerCard {
  const padX = 10;
  const padY = 8;
  const innerW = cardWidth - padX * 2;
  const meta = TEST_FORMAT_META[q.format];

  let answerText = q.baseWordText;
  let choiceBadge: string | null = null;

  if (q.format === 'mc_en_to_jp' || q.format === 'mc_jp_to_en' || q.format === 'cloze_choice') {
    choiceBadge = q.correctChoiceLabel;
    const chosen = q.choices.find(c => c.isCorrect);
    answerText = chosen ? chosen.text : q.baseWordText;
  } else if (q.format === 'cloze_write') {
    answerText =
      q.clozeAnswerForm.toLowerCase() !== q.baseWordText.toLowerCase()
        ? `${q.clozeAnswerForm} (原形: ${q.baseWordText})`
        : q.clozeAnswerForm;
  } else if (q.format === 'test_en_to_jp') {
    answerText = q.baseWordText;
  }

  const headerH = 18;
  const meaningLines = wrapStyledSegments(
    ctx,
    q.meaningPromptRaw,
    innerW,
    `400 10.5px ${PDF_SANS_FONT}`,
    `800 10.5px ${PDF_SANS_FONT}`
  );
  const meaningsH = meaningLines.length * 14.5;

  let exampleEnLines: StyledLine[] = [];
  let exampleJpLines: StyledLine[] = [];
  let exampleH = 0;

  if (settings.answerIncludeExamples) {
    const entries = parseWordEntries(q.word);
    const exEntry = q.hasExample
      ? { exampleEn: q.clozeFullEnRaw, exampleJp: q.clozeJpRaw }
      : entries.find(e => e.exampleEn);

    if (exEntry?.exampleEn) {
      exampleEnLines = wrapStyledSegments(
        ctx,
        exEntry.exampleEn,
        innerW,
        `500 10px ${PDF_SANS_FONT}`,
        `800 10px ${PDF_SANS_FONT}`
      );
      if (exEntry.exampleJp) {
        exampleJpLines = wrapStyledSegments(
          ctx,
          exEntry.exampleJp,
          innerW,
          `400 10px ${PDF_SANS_FONT}`,
          `700 10px ${PDF_SANS_FONT}`
        );
      }
      exampleH =
        6 +
        exampleEnLines.length * 14 +
        (exampleJpLines.length > 0 ? 1 + exampleJpLines.length * 14 : 0);
    }
  }

  let noteLines: string[] = [];
  let noteH = 0;
  if (settings.answerIncludeNotes) {
    const insights = getWordInsights(q.word);
    const userNote = settings.userNotes[q.word.id];
    const parts: string[] = [];
    if (insights.memoryTip) parts.push(`覚え方: ${insights.memoryTip}`);
    if (userNote) parts.push(`メモ: ${userNote}`);
    if (parts.length > 0) {
      ctx.font = `400 9.5px ${PDF_SANS_FONT}`;
      noteLines = wrapPlainText(ctx, parts.join(' / '), innerW);
      if (noteLines.length > 0) noteH = 4 + noteLines.length * 13;
    }
  }

  const height = Math.ceil(padY + headerH + 3 + meaningsH + exampleH + noteH + padY);
  return {
    qIndex: q.qIndex,
    wordId: q.word.id,
    formatLabel: meta.shortLabel,
    answerText,
    choiceBadge,
    meaningLines,
    exampleEnLines,
    exampleJpLines,
    noteLines,
    height,
  };
}

function drawAnswerCard(
  ctx: CanvasRenderingContext2D,
  card: PreparedAnswerCard,
  x: number,
  y: number,
  cardWidth: number,
  cardHeight: number,
  settings: PdfRenderSettings
) {
  const padX = 10;
  const padY = 8;
  const innerX = x + padX;
  const innerW = cardWidth - padX * 2;
  const redMode = settings.redSheetMode;

  const ansColor = redMode === 'off' ? '#030712' : '#e11d48';
  const meaningBaseColor = redMode === 'all' ? '#e11d48' : '#374151';
  const meaningBoldColor = redMode === 'off' ? '#111827' : '#e11d48';
  const jpBaseColor = redMode === 'all' ? '#e11d48' : '#4b5563';
  const jpBoldColor = redMode === 'off' ? '#1f2937' : '#e11d48';

  drawRoundedRectPath(ctx, x, y, cardWidth, cardHeight, 7);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#d1d5db';
  ctx.lineWidth = 1;
  ctx.stroke();

  let curY = y + padY;
  ctx.textBaseline = 'top';

  const qTag = `(${card.qIndex})`;
  ctx.font = `800 10.5px ${PDF_MONO_FONT}`;
  ctx.fillStyle = '#4b5563';
  ctx.fillText(qTag, innerX, curY + 1);
  let curX = innerX + ctx.measureText(qTag).width + 6;

  if (card.choiceBadge) {
    drawRoundedRectPath(ctx, curX, curY, 16, 15, 3);
    ctx.fillStyle = redMode === 'off' ? '#111827' : '#e11d48';
    ctx.fill();
    ctx.font = `800 10px ${PDF_MONO_FONT}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(card.choiceBadge, curX + 4.5, curY + 2);
    curX += 21;
  }

  ctx.font = `800 11.5px ${PDF_SANS_FONT}`;
  ctx.fillStyle = ansColor;
  const maxAnsW = innerW - (curX - innerX) - (settings.showWordId ? 44 : 0);
  ctx.fillText(card.answerText, curX, curY, Math.max(40, maxAnsW));

  if (settings.showWordId) {
    const idStr = `No.${card.wordId}`;
    ctx.font = `600 9.5px ${PDF_MONO_FONT}`;
    ctx.fillStyle = '#9ca3af';
    const idW = ctx.measureText(idStr).width;
    ctx.fillText(idStr, innerX + innerW - idW, curY + 2);
  }

  curY += 19;

  for (const line of card.meaningLines) {
    drawStyledLine(
      ctx,
      line,
      innerX,
      curY,
      `400 10.5px ${PDF_SANS_FONT}`,
      `800 10.5px ${PDF_SANS_FONT}`,
      meaningBaseColor,
      meaningBoldColor
    );
    curY += 14.5;
  }

  if (card.exampleEnLines.length > 0) {
    curY += 4;
    ctx.beginPath();
    ctx.moveTo(innerX, curY);
    ctx.lineTo(innerX + innerW, curY);
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 1;
    ctx.stroke();
    curY += 3;

    for (const line of card.exampleEnLines) {
      drawStyledLine(
        ctx,
        line,
        innerX,
        curY,
        `500 10px ${PDF_SANS_FONT}`,
        `800 10px ${PDF_SANS_FONT}`,
        '#1f2937',
        redMode === 'off' ? '#030712' : '#e11d48'
      );
      curY += 14;
    }
    if (card.exampleJpLines.length > 0) {
      curY += 1;
      for (const line of card.exampleJpLines) {
        drawStyledLine(
          ctx,
          line,
          innerX,
          curY,
          `400 10px ${PDF_SANS_FONT}`,
          `700 10px ${PDF_SANS_FONT}`,
          jpBaseColor,
          jpBoldColor
        );
        curY += 14;
      }
    }
  }

  if (card.noteLines.length > 0) {
    curY += 4;
    ctx.font = `400 9.5px ${PDF_SANS_FONT}`;
    ctx.fillStyle = '#4b5563';
    for (const line of card.noteLines) {
      ctx.fillText(line, innerX, curY);
      curY += 13;
    }
  }
}

// ============================================================================
// Main PDF Generator Entry Point
// ============================================================================

export async function generateVocabularyPdf(params: {
  targetWords: WordItem[];
  allWords: WordItem[];
  settings: PdfRenderSettings;
  onProgress?: (current: number, total: number) => void;
  shouldCancel?: () => boolean;
}): Promise<boolean> {
  const { targetWords, allWords, settings, onProgress, shouldCancel } = params;
  if (targetWords.length === 0) return false;

  if (document.fonts && document.fonts.ready) {
    await Promise.race([
      document.fonts.ready,
      new Promise(resolve => setTimeout(resolve, 350)),
    ]);
  }

  const PAGE_W = 794;
  const PAGE_H = 1123;
  const PAD = 36;
  const CONTENT_W = PAGE_W - PAD * 2; // 722
  const scale = targetWords.length > 800 ? 1.5 : 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(PAGE_W * scale);
  canvas.height = Math.round(PAGE_H * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  const isTest = isTestLayoutMode(settings.layoutMode);
  const firstPageExtraMetaH = settings.showScoreHeader ? 26 : 0;
  const firstPageMaxBodyH = 955 - firstPageExtraMetaH;
  const nextPageMaxBodyH = 975;
  const dateLabel = new Date().toLocaleDateString('ja-JP');

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const drawPageChrome = (
    pageIdx: number,
    totalPages: number,
    opts?: { kindLabel?: string; titleOverride?: string; forceScoreHeader?: boolean }
  ) => {
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    ctx.textBaseline = 'top';

    const showFullHeader = pageIdx === 0 || Boolean(opts?.forceScoreHeader);
    let bodyStartY = PAD;

    if (showFullHeader) {
      ctx.font = `700 10px ${PDF_MONO_FONT}`;
      ctx.fillStyle = '#6b7280';
      ctx.fillText(
        opts?.kindLabel || (isTest ? 'LEAPEST VOCABULARY TEST' : 'LEAPEST VOCABULARY WORKSHEET'),
        PAD,
        PAD
      );

      ctx.font = `800 20px ${PDF_SANS_FONT}`;
      ctx.fillStyle = '#030712';
      ctx.fillText(opts?.titleOverride || settings.effectiveTitle, PAD, PAD + 14, CONTENT_W - 180);

      const passScore = Math.max(
        1,
        Math.round((targetWords.length * settings.passingScorePercent) / 100)
      );
      const timeTag =
        isTest && settings.timeLimitMinutes > 0 ? `目安 ${settings.timeLimitMinutes}分 · ` : '';
      const metaText = `${timeTag}全 ${targetWords.length} 問 / ${dateLabel}`;
      ctx.font = `400 10.5px ${PDF_MONO_FONT}`;
      ctx.fillStyle = '#4b5563';
      const metaW = ctx.measureText(metaText).width;
      ctx.fillText(metaText, PAD + CONTENT_W - metaW, PAD + 22);

      let lineY = PAD + 48;
      if (settings.showScoreHeader || opts?.forceScoreHeader) {
        ctx.font = `600 11px ${PDF_SANS_FONT}`;
        ctx.fillStyle = '#374151';
        const passNote =
          isTest && settings.passingScorePercent > 0 ? `  (合格目安: ${passScore}点)` : '';
        ctx.fillText(
          `氏名: ＿＿＿＿＿＿＿＿＿＿   日付: ＿＿/＿＿   得点: ＿＿＿ / ${targetWords.length}${passNote}`,
          PAD,
          PAD + 48,
          CONTENT_W
        );
        lineY = PAD + 72;
      }

      ctx.beginPath();
      ctx.moveTo(PAD, lineY);
      ctx.lineTo(PAD + CONTENT_W, lineY);
      ctx.strokeStyle = '#1f2937';
      ctx.lineWidth = 2;
      ctx.stroke();

      bodyStartY = lineY + 14;
    } else {
      ctx.font = `700 11px ${PDF_SANS_FONT}`;
      ctx.fillStyle = '#111827';
      ctx.fillText(
        opts?.titleOverride || `LEAPEST · ${settings.effectiveTitle}`,
        PAD,
        PAD,
        CONTENT_W - 120
      );

      ctx.font = `400 10.5px ${PDF_MONO_FONT}`;
      ctx.fillStyle = '#4b5563';
      const dateW = ctx.measureText(dateLabel).width;
      ctx.fillText(dateLabel, PAD + CONTENT_W - dateW, PAD);

      const lineY = PAD + 21;
      ctx.beginPath();
      ctx.moveTo(PAD, lineY);
      ctx.lineTo(PAD + CONTENT_W, lineY);
      ctx.strokeStyle = '#d1d5db';
      ctx.lineWidth = 1;
      ctx.stroke();

      bodyStartY = lineY + 12;
    }

    const footerLineY = PAGE_H - PAD - 20;
    ctx.beginPath();
    ctx.moveTo(PAD, footerLineY);
    ctx.lineTo(PAD + CONTENT_W, footerLineY);
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = `400 10px ${PDF_MONO_FONT}`;
    ctx.fillStyle = '#6b7280';
    ctx.fillText('Leapest Vocabulary Sheet', PAD, footerLineY + 8);
    const pageLabel = `Page ${pageIdx + 1} / ${totalPages}`;
    const pageLabelW = ctx.measureText(pageLabel).width;
    ctx.fillText(pageLabel, PAD + CONTENT_W - pageLabelW, footerLineY + 8);

    return bodyStartY;
  };

  if (!isTest) {
    const isCompact = settings.layoutMode === 'compact_2col';
    const colGap = 10;
    const cardWidth = isCompact ? (CONTENT_W - colGap) / 2 : CONTENT_W;
    const rowGap = isCompact ? 8 : 10;

    interface RowItem {
      left: PreparedStudyCard;
      right?: PreparedStudyCard;
      height: number;
    }
    const rows: RowItem[] = [];
    if (!isCompact) {
      for (const w of targetWords) {
        const card = prepareStudyCard(ctx, w, cardWidth, false, settings);
        rows.push({ left: card, height: card.height });
      }
    } else {
      for (let i = 0; i < targetWords.length; i += 2) {
        const left = prepareStudyCard(ctx, targetWords[i], cardWidth, true, settings);
        const right = targetWords[i + 1]
          ? prepareStudyCard(ctx, targetWords[i + 1], cardWidth, true, settings)
          : undefined;
        rows.push({
          left,
          right,
          height: Math.max(left.height, right ? right.height : 0),
        });
      }
    }

    const pages: RowItem[][] = [];
    let curPage: RowItem[] = [];
    let curH = 0;
    for (const row of rows) {
      const limit = pages.length === 0 ? firstPageMaxBodyH : nextPageMaxBodyH;
      const addH = curPage.length === 0 ? row.height : row.height + rowGap;
      if (curPage.length > 0 && curH + addH > limit) {
        pages.push(curPage);
        curPage = [row];
        curH = row.height;
      } else {
        curPage.push(row);
        curH += addH;
      }
    }
    if (curPage.length > 0) pages.push(curPage);

    const totalPages = pages.length;
    onProgress?.(1, totalPages);

    for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
      if (shouldCancel?.()) return false;
      let curY = drawPageChrome(pageIdx, totalPages);
      for (const row of pages[pageIdx]) {
        drawStudyCard(ctx, row.left, PAD, curY, cardWidth, row.height, isCompact, settings);
        if (row.right) {
          drawStudyCard(
            ctx,
            row.right,
            PAD + cardWidth + colGap,
            curY,
            cardWidth,
            row.height,
            isCompact,
            settings
          );
        }
        curY += row.height + rowGap;
      }
      const imgData = canvas.toDataURL('image/jpeg', 0.88);
      if (pageIdx > 0) pdf.addPage();
      pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');

      if (pageIdx % 6 === 5 || pageIdx === totalPages - 1) {
        onProgress?.(pageIdx + 1, totalPages);
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }

    const stamp = new Date().toISOString().slice(0, 10);
    pdf.save(`leapest_wordbook_${stamp}.pdf`);
    return true;
  }

  // ========================================================================
  // Test Paper + Optional Separate Answer Sheet + Optional Answer Key Pages
  // ========================================================================

  const sections = buildPdfTestSections(targetWords, allWords, settings);
  const testBlocks = prepareTestBlocks(ctx, sections, CONTENT_W, settings);
  const blockGap = 7;

  const questionPages: TestRenderBlock[][] = [];
  let curQPage: TestRenderBlock[] = [];
  let curQH = 0;

  for (const blk of testBlocks) {
    const limit = questionPages.length === 0 ? firstPageMaxBodyH : nextPageMaxBodyH;
    const addH = curQPage.length === 0 ? blk.height : blk.height + blockGap;
    if (curQPage.length > 0 && curQH + addH > limit) {
      questionPages.push(curQPage);
      curQPage = [blk];
      curQH = blk.height;
    } else {
      curQPage.push(blk);
      curQH += addH;
    }
  }
  if (curQPage.length > 0) questionPages.push(curQPage);

  // Separate Answer Sheet pages
  const allQuestions = sections.flatMap(s => s.questions);
  const answerSheetPages: Array<{ left: GeneratedPdfQuestion; right?: GeneratedPdfQuestion }[]> = [];
  if (settings.outputBundleMode === 'full_with_answer_sheet') {
    const sheetRows: Array<{ left: GeneratedPdfQuestion; right?: GeneratedPdfQuestion }> = [];
    for (let i = 0; i < allQuestions.length; i += 2) {
      sheetRows.push({ left: allQuestions[i], right: allQuestions[i + 1] });
    }
    const sheetRowH = 38;
    const sheetGap = 6;
    let curSPage: Array<{ left: GeneratedPdfQuestion; right?: GeneratedPdfQuestion }> = [];
    let curSH = 0;
    for (const sr of sheetRows) {
      const limit = answerSheetPages.length === 0 ? 925 : nextPageMaxBodyH;
      const addH = curSPage.length === 0 ? sheetRowH : sheetRowH + sheetGap;
      if (curSPage.length > 0 && curSH + addH > limit) {
        answerSheetPages.push(curSPage);
        curSPage = [sr];
        curSH = sheetRowH;
      } else {
        curSPage.push(sr);
        curSH += addH;
      }
    }
    if (curSPage.length > 0) answerSheetPages.push(curSPage);
  }

  // Answer Key pages
  const useTwoColAnswers = !settings.answerIncludeExamples && !settings.answerIncludeNotes;
  const ansColW = useTwoColAnswers ? (CONTENT_W - 10) / 2 : CONTENT_W;
  const answerKeyPages: Array<{ left: PreparedAnswerCard; right?: PreparedAnswerCard; height: number }[]> = [];

  if (
    settings.outputBundleMode === 'questions_and_answers' ||
    settings.outputBundleMode === 'full_with_answer_sheet'
  ) {
    const cards = allQuestions.map(q => prepareAnswerCard(ctx, q, ansColW, settings));
    const ansRows: Array<{ left: PreparedAnswerCard; right?: PreparedAnswerCard; height: number }> = [];
    if (useTwoColAnswers) {
      for (let i = 0; i < cards.length; i += 2) {
        const l = cards[i];
        const r = cards[i + 1];
        ansRows.push({ left: l, right: r, height: Math.max(l.height, r ? r.height : 0) });
      }
    } else {
      for (const c of cards) {
        ansRows.push({ left: c, height: c.height });
      }
    }

    const ansGap = 6;
    let curAPage: typeof ansRows = [];
    let curAH = 0;
    for (const ar of ansRows) {
      const limit = answerKeyPages.length === 0 ? 950 : nextPageMaxBodyH;
      const addH = curAPage.length === 0 ? ar.height : ar.height + ansGap;
      if (curAPage.length > 0 && curAH + addH > limit) {
        answerKeyPages.push(curAPage);
        curAPage = [ar];
        curAH = ar.height;
      } else {
        curAPage.push(ar);
        curAH += addH;
      }
    }
    if (curAPage.length > 0) answerKeyPages.push(curAPage);
  }

  const totalPages = questionPages.length + answerSheetPages.length + answerKeyPages.length;
  let globalPageIdx = 0;
  onProgress?.(1, totalPages);

  // 1. Render Question Pages
  for (let p = 0; p < questionPages.length; p++) {
    if (shouldCancel?.()) return false;
    let curY = drawPageChrome(globalPageIdx, totalPages);
    for (const blk of questionPages[p]) {
      drawTestBlock(ctx, blk, PAD, curY, CONTENT_W, settings);
      curY += blk.height + blockGap;
    }
    const imgData = canvas.toDataURL('image/jpeg', 0.88);
    if (globalPageIdx > 0) pdf.addPage();
    pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
    globalPageIdx++;
    if (globalPageIdx % 6 === 0 || globalPageIdx === totalPages) {
      onProgress?.(globalPageIdx, totalPages);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  // 2. Render Separate Answer Sheet Pages
  const sheetColW = (CONTENT_W - 10) / 2;
  for (let sp = 0; sp < answerSheetPages.length; sp++) {
    if (shouldCancel?.()) return false;
    let curY = drawPageChrome(globalPageIdx, totalPages, {
      kindLabel: 'LEAPEST ANSWER SHEET (解答用紙)',
      titleOverride: `解答用紙 · ${settings.effectiveTitle}`,
      forceScoreHeader: sp === 0,
    });

    const drawSheetCell = (q: GeneratedPdfQuestion, cx: number, cy: number) => {
      drawRoundedRectPath(ctx, cx, cy, sheetColW, 38, 6);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#d1d5db';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.textBaseline = 'top';
      ctx.font = `800 10.5px ${PDF_MONO_FONT}`;
      ctx.fillStyle = '#374151';
      ctx.fillText(`(${q.qIndex})`, cx + 10, cy + 12);

      const isChoice = TEST_FORMAT_META[q.format].isChoice;
      if (isChoice) {
        const bubbleLetters: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];
        let bx = cx + 48;
        for (const letter of bubbleLetters) {
          drawRoundedRectPath(ctx, bx, cy + 8, 28, 22, 11);
          ctx.strokeStyle = '#9ca3af';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.font = `700 10.5px ${PDF_MONO_FONT}`;
          ctx.fillStyle = '#374151';
          ctx.fillText(letter, bx + 10.5, cy + 13);
          bx += 36;
        }
      } else {
        ctx.font = `500 9px ${PDF_SANS_FONT}`;
        ctx.fillStyle = '#9ca3af';
        ctx.fillText(TEST_FORMAT_META[q.format].shortLabel, cx + 46, cy + 5);
        ctx.beginPath();
        ctx.moveTo(cx + 46, cy + 28);
        ctx.lineTo(cx + sheetColW - 12, cy + 28);
        ctx.strokeStyle = '#9ca3af';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    };

    for (const row of answerSheetPages[sp]) {
      drawSheetCell(row.left, PAD, curY);
      if (row.right) drawSheetCell(row.right, PAD + sheetColW + 10, curY);
      curY += 38 + 6;
    }

    const imgData = canvas.toDataURL('image/jpeg', 0.88);
    pdf.addPage();
    pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
    globalPageIdx++;
    onProgress?.(globalPageIdx, totalPages);
    await new Promise(resolve => setTimeout(resolve, 0));
  }

  // 3. Render Answer Key Pages
  for (let ap = 0; ap < answerKeyPages.length; ap++) {
    if (shouldCancel?.()) return false;
    let curY = drawPageChrome(globalPageIdx, totalPages, {
      kindLabel: 'LEAPEST ANSWER KEY (解答・解説)',
      titleOverride: `解答・解説 · ${settings.effectiveTitle}`,
      forceScoreHeader: false,
    });

    if (ap === 0) {
      // Subtle top ribbon text when first answer page
      ctx.font = `600 10px ${PDF_SANS_FONT}`;
      ctx.fillStyle = settings.redSheetMode === 'off' ? '#4b5563' : '#e11d48';
      ctx.fillText(
        settings.redSheetMode === 'off'
          ? '※ すべての解答と意味を確認できます。'
          : '※ 赤シート対応カラーで解答を印字しています（赤シートで隠して復習できます）。',
        PAD,
        curY
      );
      curY += 16;
    }

    for (const row of answerKeyPages[ap]) {
      drawAnswerCard(ctx, row.left, PAD, curY, ansColW, row.height, settings);
      if (row.right) {
        drawAnswerCard(ctx, row.right, PAD + ansColW + 10, curY, ansColW, row.height, settings);
      }
      curY += row.height + 6;
    }

    const imgData = canvas.toDataURL('image/jpeg', 0.88);
    pdf.addPage();
    pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
    globalPageIdx++;
    if (globalPageIdx % 6 === 0 || globalPageIdx === totalPages) {
      onProgress?.(globalPageIdx, totalPages);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  const stamp = new Date().toISOString().slice(0, 10);
  pdf.save(`leapest_test_${stamp}.pdf`);
  return true;
}
