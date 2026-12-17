import React, { useState, useMemo, useRef } from 'react';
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
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { WordItem, CustomWordList, LEAP_PARTS } from '../types';
import { parseWordEntries, stripWordMarkup } from '../utils/wordFormat';
import { getWordPhonetic } from '../utils/phonetics';
import { getWordInsights, getUserWordNotes } from '../utils/wordInsights';
import {
  getWeakWords,
  getMasteredWords,
  getVagueWords,
  getWordBookmarks,
} from '../utils/wordbook';

type PrintScopeMode = 'filtered' | 'range' | 'part' | 'custom_list' | 'weak';
type PrintStatusFilter = 'all' | 'unmemorized' | 'not_mastered' | 'mastered' | 'bookmarked';
type PrintSortMode = 'id_asc' | 'id_desc' | 'alpha_asc' | 'random';
type PrintLayoutMode = 'detailed_1col' | 'compact_2col' | 'test_en_to_jp' | 'test_jp_to_en';
type RedSheetInkMode = 'off' | 'bold_only' | 'all';
type CheckboxCountMode = 0 | 1 | 3;
type MeaningLimitMode = 1 | 2 | 99;

interface WordbookPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  allWords: WordItem[];
  filteredWords: WordItem[];
  customLists: CustomWordList[];
  initialScopeLabel?: string;
}

const PDF_SANS_FONT =
  "'Plus Jakarta Sans', 'Noto Sans JP', 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
const PDF_IPA_FONT = "'Noto Sans', 'Charis SIL', 'DejaVu Sans', sans-serif";
const PDF_MONO_FONT = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

interface StyledSegment {
  text: string;
  isBold: boolean;
}

interface StyledSpan {
  text: string;
  isBold: boolean;
  width: number;
}

type StyledLine = StyledSpan[];

interface PreparedMeaningBlock {
  prefix: string;
  prefixWidth: number;
  lines: StyledLine[];
}

interface PreparedCard {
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

interface PreparedTestRow {
  wordId: number;
  wordText: string;
  phoneticText: string;
  promptMeanings: PreparedMeaningBlock[];
  hintLabel: string;
  height: number;
}

interface PreparedAnswerItem {
  wordId: number;
  wordText: string;
  meaningLines: StyledLine[];
  height: number;
}

function parseBoldSegments(rawText: string): StyledSegment[] {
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

interface CardRenderOptions {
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
  userNotes: Record<number, string>;
}

function prepareWordCard(
  ctx: CanvasRenderingContext2D,
  w: WordItem,
  cardWidth: number,
  compact: boolean,
  opts: CardRenderOptions
): PreparedCard {
  const padX = compact ? 12 : 14;
  const padY = compact ? 10 : 12;
  const innerW = cardWidth - padX * 2;
  const checkboxReserve =
    opts.checkboxCount === 3 ? 52 : opts.checkboxCount === 1 ? 20 : 0;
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
    if (idLabel) {
      wordOnNewLine = true;
    }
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
  if (phoneticText && phoneticOnNewLine) {
    headerH += 15;
  }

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

  const firstEx = opts.showExampleEn || opts.showExampleJp ? entries.find(e => e.exampleEn || e.exampleJp) : undefined;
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

  const needInsights =
    opts.showMemoryTip || opts.showGrammarNote || opts.showDerivativesIdioms;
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

function drawPreparedCard(
  ctx: CanvasRenderingContext2D,
  card: PreparedCard,
  x: number,
  y: number,
  cardWidth: number,
  cardHeight: number,
  compact: boolean,
  opts: CardRenderOptions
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

  // Card container
  drawRoundedRectPath(ctx, x, y, cardWidth, cardHeight, 10);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#d1d5db';
  ctx.stroke();

  // Checkboxes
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

  // Meanings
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

  // Example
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

  // Tip
  if (card.tipLines.length > 0) {
    curY += 5;
    ctx.font = `400 10px ${PDF_SANS_FONT}`;
    ctx.fillStyle = redMode === 'all' ? '#e11d48' : '#4b5563';
    for (const line of card.tipLines) {
      ctx.fillText(line, innerX, curY);
      curY += 14;
    }
  }

  // Grammar Note
  if (card.grammarLines.length > 0) {
    curY += 4;
    ctx.font = `400 10px ${PDF_SANS_FONT}`;
    ctx.fillStyle = '#4b5563';
    for (const line of card.grammarLines) {
      ctx.fillText(line, innerX, curY);
      curY += 14;
    }
  }

  // Derivatives & Idioms
  if (card.extraLines.length > 0) {
    curY += 4;
    ctx.font = `400 10px ${PDF_SANS_FONT}`;
    ctx.fillStyle = '#374151';
    for (const line of card.extraLines) {
      ctx.fillText(line, innerX, curY);
      curY += 14;
    }
  }

  // Personal Note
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

function prepareTestRow(
  ctx: CanvasRenderingContext2D,
  w: WordItem,
  rowWidth: number,
  mode: 'test_en_to_jp' | 'test_jp_to_en',
  opts: CardRenderOptions
): PreparedTestRow {
  const padY = 10;
  const promptW = Math.floor(rowWidth * 0.48) - 18;
  const entries = parseWordEntries(w);
  const wordText = stripWordMarkup(w.word);
  const phoneticText = opts.showPhonetics ? getWordPhonetic(w) : '';

  if (mode === 'test_en_to_jp') {
    const posHint =
      opts.showPosTags && entries[0]?.posTag ? `${entries[0].posTag}` : '';
    const countHint =
      opts.meaningLimit > 1 && entries.length > 1
        ? `(${Math.min(entries.length, opts.meaningLimit)}つ)`
        : '';
    const hintLabel = [posHint, countHint].filter(Boolean).join(' ');
    const h = phoneticText ? 46 : 36;
    return {
      wordId: w.id,
      wordText,
      phoneticText,
      promptMeanings: [],
      hintLabel,
      height: h,
    };
  }

  // test_jp_to_en
  const meaningBaseFont = `500 11.5px ${PDF_SANS_FONT}`;
  const meaningBoldFont = `800 11.5px ${PDF_SANS_FONT}`;
  const promptMeanings: PreparedMeaningBlock[] = [];
  let meaningsH = 0;

  for (const entry of entries.slice(0, opts.meaningLimit)) {
    const prefixParts: string[] = [];
    if (entry.circledNum) prefixParts.push(entry.circledNum);
    if (opts.showPosTags && entry.posTag) prefixParts.push(entry.posTag);
    const prefix = prefixParts.length > 0 ? `${prefixParts.join(' ')} ` : '';
    ctx.font = `700 11.5px ${PDF_SANS_FONT}`;
    const prefixW = prefix ? Math.min(ctx.measureText(prefix).width, promptW * 0.38) : 0;

    const lines = wrapStyledSegments(
      ctx,
      entry.meaningText,
      Math.max(70, promptW - prefixW - 44),
      meaningBaseFont,
      meaningBoldFont
    );
    const safeLines: StyledLine[] =
      lines.length > 0
        ? lines
        : [[{ text: stripWordMarkup(entry.meaningText), isBold: false, width: 40 }]];
    promptMeanings.push({ prefix, prefixWidth: prefixW, lines: safeLines });
    meaningsH += safeLines.length * 16 + 2;
  }

  const hintLabel = phoneticText || '';
  const height = Math.max(40, padY * 2 + meaningsH);
  return {
    wordId: w.id,
    wordText,
    phoneticText,
    promptMeanings,
    hintLabel,
    height,
  };
}

function drawTestRow(
  ctx: CanvasRenderingContext2D,
  row: PreparedTestRow,
  indexInList: number,
  x: number,
  y: number,
  rowWidth: number,
  mode: 'test_en_to_jp' | 'test_jp_to_en',
  opts: CardRenderOptions
) {
  const splitX = x + Math.floor(rowWidth * 0.48);
  const rightX = splitX + 12;
  const rightEndX = x + rowWidth - 10;

  drawRoundedRectPath(ctx, x, y, rowWidth, row.height, 8);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#d1d5db';
  ctx.stroke();

  ctx.textBaseline = 'top';
  const qNum = opts.showWordId ? `No.${row.wordId}` : `(${indexInList + 1})`;
  ctx.font = `700 10.5px ${PDF_MONO_FONT}`;
  ctx.fillStyle = '#6b7280';
  ctx.fillText(qNum, x + 10, y + 11);
  const qNumW = ctx.measureText(qNum).width;

  const promptX = x + 10 + qNumW + 8;

  if (mode === 'test_en_to_jp') {
    ctx.font = `800 14.5px ${PDF_SANS_FONT}`;
    ctx.fillStyle = '#030712';
    ctx.fillText(row.wordText, promptX, y + 8, splitX - promptX - 8);
    if (row.phoneticText) {
      ctx.font = `400 10.5px ${PDF_IPA_FONT}`;
      ctx.fillStyle = '#4b5563';
      ctx.fillText(row.phoneticText, promptX, y + 27, splitX - promptX - 8);
    }
  } else {
    let curY = y + 9;
    const baseFont = `500 11.5px ${PDF_SANS_FONT}`;
    const boldFont = `800 11.5px ${PDF_SANS_FONT}`;
    for (const m of row.promptMeanings) {
      if (m.prefix) {
        ctx.font = `700 11.5px ${PDF_SANS_FONT}`;
        ctx.fillStyle = '#374151';
        ctx.fillText(m.prefix, promptX, curY);
      }
      for (const line of m.lines) {
        drawStyledLine(ctx, line, promptX + m.prefixWidth, curY, baseFont, boldFont, '#111827', '#030712');
        curY += 16;
      }
      curY += 2;
    }
  }

  // Answer writing area on the right
  if (opts.checkboxCount > 0) {
    const boxSize = 11;
    const gap = 3;
    const count = opts.checkboxCount;
    const boxesTotalW = count * boxSize + (count - 1) * gap;
    const boxStartX = rightEndX - boxesTotalW;
    const boxY = y + Math.floor((row.height - boxSize) / 2);
    ctx.strokeStyle = '#9ca3af';
    ctx.lineWidth = 1;
    for (let i = 0; i < count; i++) {
      drawRoundedRectPath(ctx, boxStartX + i * (boxSize + gap), boxY, boxSize, boxSize, 2);
      ctx.stroke();
    }
  }

  const lineEndX =
    opts.checkboxCount > 0
      ? rightEndX - (opts.checkboxCount * 11 + (opts.checkboxCount - 1) * 3 + 10)
      : rightEndX;
  const lineY = y + row.height - 11;

  if (row.hintLabel) {
    ctx.font = `400 10px ${PDF_SANS_FONT}`;
    ctx.fillStyle = '#6b7280';
    ctx.fillText(row.hintLabel, rightX, y + 7, lineEndX - rightX);
  }

  ctx.beginPath();
  ctx.moveTo(rightX, lineY);
  ctx.lineTo(lineEndX, lineY);
  ctx.strokeStyle = '#9ca3af';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function prepareAnswerItem(
  ctx: CanvasRenderingContext2D,
  w: WordItem,
  colWidth: number,
  opts: CardRenderOptions
): PreparedAnswerItem {
  const entries = parseWordEntries(w);
  const wordText = stripWordMarkup(w.word);
  const rawMeaning = entries
    .slice(0, opts.meaningLimit)
    .map(e => `${e.circledNum ? `${e.circledNum}` : ''}${e.meaningText}`)
    .join(' / ');

  const lines = wrapStyledSegments(
    ctx,
    rawMeaning,
    colWidth - 16,
    `500 10.5px ${PDF_SANS_FONT}`,
    `800 10.5px ${PDF_SANS_FONT}`
  );
  const height = 24 + Math.max(1, lines.length) * 14;
  return { wordId: w.id, wordText, meaningLines: lines, height };
}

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
  const [scopeMode, setScopeMode] = useState<PrintScopeMode>('filtered');
  const [selectedPartId, setSelectedPartId] = useState<string>('part1');
  const [selectedListId, setSelectedListId] = useState<string>(customLists[0]?.id || '');
  const [rangeStartInput, setRangeStartInput] = useState<string>('1');
  const [rangeEndInput, setRangeEndInput] = useState<string>('100');

  const [statusFilter, setStatusFilter] = useState<PrintStatusFilter>('all');
  const [sortMode, setSortMode] = useState<PrintSortMode>('id_asc');
  const [shuffleSeed, setShuffleSeed] = useState<number>(1);
  const [wordLimit, setWordLimit] = useState<number>(0); // 0 = all
  const [customTitle, setCustomTitle] = useState<string>('');

  const [layoutMode, setLayoutMode] = useState<PrintLayoutMode>('detailed_1col');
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
  const [includeAnswerKey, setIncludeAnswerKey] = useState<boolean>(true);

  const [isGeneratingPdf, setIsGeneratingPdf] = useState<boolean>(false);
  const [pdfProgress, setPdfProgress] = useState<{ current: number; total: number } | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const cancelRequestedRef = useRef<boolean>(false);

  const userNotes = useMemo(() => (isOpen ? getUserWordNotes() : {}), [isOpen]);

  const parsedRange = useMemo(() => {
    const maxId = Math.max(allWords.length, 1);
    const s = Math.max(1, Math.min(Number(rangeStartInput) || 1, maxId));
    const e = Math.max(s, Math.min(Number(rangeEndInput) || maxId, maxId));
    return { start: s, end: e };
  }, [rangeStartInput, rangeEndInput, allWords.length]);

  const targetWords = useMemo(() => {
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

    if (wordLimit > 0 && base.length > wordLimit) {
      return base.slice(0, wordLimit);
    }
    return base;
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
    shuffleSeed,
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
      setShowExampleEn(false);
      setShowExampleJp(false);
      setShowMemoryTip(false);
      setShowGrammarNote(false);
      setShowDerivativesIdioms(false);
      setShowPersonalNote(false);
      setShowScoreHeader(true);
      setIncludeAnswerKey(true);
      setMeaningLimit(2);
    }
  };

  if (!isOpen) return null;

  const isTestMode = layoutMode === 'test_en_to_jp' || layoutMode === 'test_jp_to_en';
  const estimatedPages = (() => {
    if (targetWords.length === 0) return 0;
    if (layoutMode === 'detailed_1col') return Math.max(1, Math.ceil(targetWords.length / 6));
    if (layoutMode === 'compact_2col') return Math.max(1, Math.ceil(targetWords.length / 14));
    const testPages = Math.max(1, Math.ceil(targetWords.length / 18));
    const ansPages = includeAnswerKey ? Math.max(1, Math.ceil(targetWords.length / 40)) : 0;
    return testPages + ansPages;
  })();

  const renderOptions: CardRenderOptions = {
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
    userNotes,
  };

  const handleDownloadPdf = async () => {
    if (targetWords.length === 0 || isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    setPdfError(null);
    setPdfProgress(null);
    cancelRequestedRef.current = false;

    try {
      if (document.fonts && document.fonts.ready) {
        await Promise.race([
          document.fonts.ready,
          new Promise(resolve => setTimeout(resolve, 350)),
        ]);
      }

      const PAGE_W = 794;
      const PAGE_H = 1123;
      const PAD = 36;
      const CONTENT_W = PAGE_W - PAD * 2;
      const scale = targetWords.length > 800 ? 1.5 : 2;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(PAGE_W * scale);
      canvas.height = Math.round(PAGE_H * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable');
      ctx.setTransform(scale, 0, 0, scale, 0, 0);

      const firstPageExtraMetaH = showScoreHeader ? 26 : 0;
      const firstPageMaxBodyH = 955 - firstPageExtraMetaH;
      const nextPageMaxBodyH = 975;

      const dateLabel = new Date().toLocaleDateString('ja-JP');
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
        compress: true,
      });

      const drawPageChrome = (pageIdx: number, totalPages: number, subtitleOverride?: string) => {
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, PAGE_W, PAGE_H);
        ctx.textBaseline = 'top';

        let bodyStartY = PAD;
        if (pageIdx === 0) {
          ctx.font = `700 10px ${PDF_MONO_FONT}`;
          ctx.fillStyle = '#6b7280';
          ctx.fillText(
            isTestMode ? 'LEAPEST VOCABULARY TEST SHEET' : 'LEAPEST VOCABULARY WORKSHEET',
            PAD,
            PAD
          );

          ctx.font = `800 20px ${PDF_SANS_FONT}`;
          ctx.fillStyle = '#030712';
          ctx.fillText(effectiveTitle, PAD, PAD + 14, CONTENT_W - 150);

          const metaText = `全 ${targetWords.length} 語 / ${dateLabel}`;
          ctx.font = `400 11px ${PDF_MONO_FONT}`;
          ctx.fillStyle = '#4b5563';
          const metaW = ctx.measureText(metaText).width;
          ctx.fillText(metaText, PAD + CONTENT_W - metaW, PAD + 22);

          let lineY = PAD + 48;
          if (showScoreHeader) {
            ctx.font = `600 11px ${PDF_SANS_FONT}`;
            ctx.fillStyle = '#374151';
            ctx.fillText(
              `氏名: ＿＿＿＿＿＿＿＿＿＿    日付: ＿＿ / ＿＿    得点: ＿＿＿ / ${targetWords.length}`,
              PAD,
              PAD + 48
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
            subtitleOverride ? subtitleOverride : `LEAPEST · ${effectiveTitle}`,
            PAD,
            PAD,
            CONTENT_W - 110
          );

          ctx.font = `400 11px ${PDF_MONO_FONT}`;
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

      if (!isTestMode) {
        const isCompact = layoutMode === 'compact_2col';
        const colGap = 10;
        const cardWidth = isCompact ? (CONTENT_W - colGap) / 2 : CONTENT_W;
        const rowGap = isCompact ? 8 : 10;

        interface RowItem {
          left: PreparedCard;
          right?: PreparedCard;
          height: number;
        }
        const rows: RowItem[] = [];
        if (!isCompact) {
          for (const w of targetWords) {
            const card = prepareWordCard(ctx, w, cardWidth, false, renderOptions);
            rows.push({ left: card, height: card.height });
          }
        } else {
          for (let i = 0; i < targetWords.length; i += 2) {
            const left = prepareWordCard(ctx, targetWords[i], cardWidth, true, renderOptions);
            const right = targetWords[i + 1]
              ? prepareWordCard(ctx, targetWords[i + 1], cardWidth, true, renderOptions)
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
        setPdfProgress({ current: 1, total: totalPages });

        for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
          if (cancelRequestedRef.current) break;
          let curY = drawPageChrome(pageIdx, totalPages);
          for (const row of pages[pageIdx]) {
            drawPreparedCard(ctx, row.left, PAD, curY, cardWidth, row.height, isCompact, renderOptions);
            if (row.right) {
              drawPreparedCard(
                ctx,
                row.right,
                PAD + cardWidth + colGap,
                curY,
                cardWidth,
                row.height,
                isCompact,
                renderOptions
              );
            }
            curY += row.height + rowGap;
          }
          const imgData = canvas.toDataURL('image/jpeg', 0.88);
          if (pageIdx > 0) pdf.addPage();
          pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');

          if (pageIdx % 6 === 5 || pageIdx === totalPages - 1) {
            setPdfProgress({ current: pageIdx + 1, total: totalPages });
            await new Promise(resolve => setTimeout(resolve, 0));
          }
        }
      } else {
        // Test Sheet Mode + optional Answer Key pages
        const testMode = layoutMode as 'test_en_to_jp' | 'test_jp_to_en';
        const rowGap = 6;
        const preparedRows = targetWords.map(w =>
          prepareTestRow(ctx, w, CONTENT_W, testMode, renderOptions)
        );

        const testPages: Array<{ row: PreparedTestRow; idx: number }[]> = [];
        let curTestPage: Array<{ row: PreparedTestRow; idx: number }> = [];
        let curH = 0;

        for (let idx = 0; idx < preparedRows.length; idx++) {
          const r = preparedRows[idx];
          const limit = testPages.length === 0 ? firstPageMaxBodyH : nextPageMaxBodyH;
          const addH = curTestPage.length === 0 ? r.height : r.height + rowGap;
          if (curTestPage.length > 0 && curH + addH > limit) {
            testPages.push(curTestPage);
            curTestPage = [{ row: r, idx }];
            curH = r.height;
          } else {
            curTestPage.push({ row: r, idx });
            curH += addH;
          }
        }
        if (curTestPage.length > 0) testPages.push(curTestPage);

        // Optional Answer Key pages (2-column compact)
        interface AnswerPair {
          left: PreparedAnswerItem;
          right?: PreparedAnswerItem;
          height: number;
        }
        const answerPages: AnswerPair[][] = [];
        if (includeAnswerKey) {
          const ansColW = (CONTENT_W - 10) / 2;
          const ansItems = targetWords.map(w =>
            prepareAnswerItem(ctx, w, ansColW, renderOptions)
          );
          const ansRows: AnswerPair[] = [];
          for (let i = 0; i < ansItems.length; i += 2) {
            const l = ansItems[i];
            const r = ansItems[i + 1];
            ansRows.push({ left: l, right: r, height: Math.max(l.height, r ? r.height : 0) });
          }
          let curAnsPage: AnswerPair[] = [];
          let curAnsH = 0;
          for (const pair of ansRows) {
            const addH = curAnsPage.length === 0 ? pair.height : pair.height + 6;
            if (curAnsPage.length > 0 && curAnsH + addH > nextPageMaxBodyH) {
              answerPages.push(curAnsPage);
              curAnsPage = [pair];
              curAnsH = pair.height;
            } else {
              curAnsPage.push(pair);
              curAnsH += addH;
            }
          }
          if (curAnsPage.length > 0) answerPages.push(curAnsPage);
        }

        const totalPages = testPages.length + answerPages.length;
        setPdfProgress({ current: 1, total: totalPages });

        for (let p = 0; p < testPages.length; p++) {
          if (cancelRequestedRef.current) break;
          let curY = drawPageChrome(p, totalPages);
          for (const item of testPages[p]) {
            drawTestRow(ctx, item.row, item.idx, PAD, curY, CONTENT_W, testMode, renderOptions);
            curY += item.row.height + rowGap;
          }
          const imgData = canvas.toDataURL('image/jpeg', 0.88);
          if (p > 0) pdf.addPage();
          pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');

          if (p % 6 === 5 || p === testPages.length - 1) {
            setPdfProgress({ current: p + 1, total: totalPages });
            await new Promise(resolve => setTimeout(resolve, 0));
          }
        }

        const ansColW = (CONTENT_W - 10) / 2;
        const ansBaseFont = `500 10.5px ${PDF_SANS_FONT}`;
        const ansBoldFont = `800 10.5px ${PDF_SANS_FONT}`;
        const ansBaseColor = redSheetMode === 'all' ? '#e11d48' : '#111827';
        const ansBoldColor = redSheetMode === 'off' ? '#030712' : '#e11d48';

        for (let ap = 0; ap < answerPages.length; ap++) {
          if (cancelRequestedRef.current) break;
          const globalPageIdx = testPages.length + ap;
          let curY = drawPageChrome(globalPageIdx, totalPages, `解答一覧 · ${effectiveTitle}`);

          for (const pair of answerPages[ap]) {
            const drawAnsBox = (item: PreparedAnswerItem, bx: number) => {
              drawRoundedRectPath(ctx, bx, curY, ansColW, pair.height, 6);
              ctx.fillStyle = '#ffffff';
              ctx.fill();
              ctx.strokeStyle = '#e5e7eb';
              ctx.lineWidth = 1;
              ctx.stroke();

              ctx.font = `700 10px ${PDF_MONO_FONT}`;
              ctx.fillStyle = '#6b7280';
              const idStr = `No.${item.wordId}`;
              ctx.fillText(idStr, bx + 8, curY + 7);
              const idW = ctx.measureText(idStr).width;

              ctx.font = `800 11.5px ${PDF_SANS_FONT}`;
              ctx.fillStyle = '#030712';
              ctx.fillText(item.wordText, bx + 8 + idW + 6, curY + 5, ansColW - idW - 22);

              let ly = curY + 21;
              for (const line of item.meaningLines) {
                drawStyledLine(
                  ctx,
                  line,
                  bx + 8,
                  ly,
                  ansBaseFont,
                  ansBoldFont,
                  ansBaseColor,
                  ansBoldColor
                );
                ly += 14;
              }
            };

            drawAnsBox(pair.left, PAD);
            if (pair.right) {
              drawAnsBox(pair.right, PAD + ansColW + 10);
            }
            curY += pair.height + 6;
          }

          const imgData = canvas.toDataURL('image/jpeg', 0.88);
          pdf.addPage();
          pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
          setPdfProgress({ current: globalPageIdx + 1, total: totalPages });
          await new Promise(resolve => setTimeout(resolve, 0));
        }
      }

      if (!cancelRequestedRef.current) {
        const stamp = new Date().toISOString().slice(0, 10);
        pdf.save(`leapest_wordbook_${stamp}.pdf`);
      }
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

  const contentToggles: Array<{
    label: string;
    checked: boolean;
    toggle: () => void;
    testHidden?: boolean;
  }> = [
    { label: '単語番号 (No.)', checked: showWordId, toggle: () => setShowWordId(v => !v) },
    { label: '発音記号 (IPA)', checked: showPhonetics, toggle: () => setShowPhonetics(v => !v) },
    { label: '品詞タグ', checked: showPosTags, toggle: () => setShowPosTags(v => !v) },
    {
      label: '例文（英語）',
      checked: showExampleEn,
      toggle: () => setShowExampleEn(v => !v),
      testHidden: isTestMode,
    },
    {
      label: '例文（和訳）',
      checked: showExampleJp,
      toggle: () => setShowExampleJp(v => !v),
      testHidden: isTestMode,
    },
    {
      label: '覚え方ポイント',
      checked: showMemoryTip,
      toggle: () => setShowMemoryTip(v => !v),
      testHidden: isTestMode,
    },
    {
      label: '語法・備考',
      checked: showGrammarNote,
      toggle: () => setShowGrammarNote(v => !v),
      testHidden: isTestMode,
    },
    {
      label: '派生語・頻出熟語',
      checked: showDerivativesIdioms,
      toggle: () => setShowDerivativesIdioms(v => !v),
      testHidden: isTestMode,
    },
    {
      label: '自分用マイメモ',
      checked: showPersonalNote,
      toggle: () => setShowPersonalNote(v => !v),
      testHidden: isTestMode,
    },
    {
      label: '氏名・得点欄ヘッダー',
      checked: showScoreHeader,
      toggle: () => setShowScoreHeader(v => !v),
    },
    ...(isTestMode
      ? [
          {
            label: '末尾に解答一覧ページ',
            checked: includeAnswerKey,
            toggle: () => setIncludeAnswerKey(v => !v),
          },
        ]
      : []),
  ];

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-2.5 sm:p-4 bg-black/55 backdrop-blur-sm animate-backdrop-fade"
      onClick={handleClose}
    >
      <div
        className="relative w-full max-w-5xl max-h-[93vh] bg-white dark:bg-[#1B142B] border border-purple-200 dark:border-purple-800 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-[#241738] dark:text-white animate-modal-enter"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-purple-100 dark:border-purple-900/50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300">
              <Download className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold truncate">
                PDF カスタマイズ出力
              </h2>
              <p className="text-[11px] text-[#5D4B7A] dark:text-purple-300/75 truncate">
                学習シート・小テスト・赤シート(太字対応)・収録項目を自由に選択して高速出力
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
                  className={`px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer disabled:opacity-40 ${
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
                    <option value="random">ランダム (シャッフル)</option>
                  </select>
                  {sortMode === 'random' && (
                    <button
                      type="button"
                      disabled={isGeneratingPdf}
                      onClick={() => setShuffleSeed(s => s + 1)}
                      className="p-2 rounded-xl border border-purple-300 dark:border-purple-700 bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-200 cursor-pointer"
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

          {/* 2. Layout Mode (Study Sheets vs Test Sheets) */}
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300 flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5" />
              <span>2. 紙面タイプ・機能を選択</span>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
              {(
                [
                  {
                    id: 'detailed_1col',
                    title: '1列・詳細学習',
                    desc: '例文・覚え方・メモも収録',
                    Icon: FileText,
                  },
                  {
                    id: 'compact_2col',
                    title: '2列・コンパクト',
                    desc: '省スペースで大量周回',
                    Icon: Columns2,
                  },
                  {
                    id: 'test_en_to_jp',
                    title: '小テスト (英 → 日)',
                    desc: '英単語から和訳を筆記',
                    Icon: ClipboardCheck,
                  },
                  {
                    id: 'test_jp_to_en',
                    title: '小テスト (日 → 英)',
                    desc: '意味から英単語を筆記',
                    Icon: ClipboardCheck,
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
          </div>

          {/* 3. Red Sheet & Content Customization */}
          <div className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>3. 赤シート・収録内容を自由にカスタマイズ</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Red Sheet Ink Mode */}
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

              {/* Checkboxes count */}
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
                  周回記録や小テストの採点チェック用ボックスを配置します。
                </p>
              </div>

              {/* Meaning Count */}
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

            {/* Individual Content Toggles */}
            <div className="flex flex-wrap gap-1.5">
              {contentToggles
                .filter(t => !t.testHidden)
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
            </div>
          </div>

          {/* 4. Paper Preview */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
              <span className="font-bold text-[#241738] dark:text-white">
                PDFプレビュー（先頭サンプル · 「{effectiveTitle}」）
              </span>
              <span className="font-mono text-[#5D4B7A] dark:text-purple-300 tabular-nums">
                対象 {targetWords.length}語 · A4 約{estimatedPages}ページ
              </span>
            </div>

            <div className="rounded-2xl border border-purple-200 dark:border-purple-800/60 bg-slate-100 dark:bg-[#120D1D] p-3 sm:p-5 max-h-[260px] overflow-y-auto">
              {targetWords.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  選択された範囲・フィルタに出力できる単語がありません。
                </div>
              ) : isTestMode ? (
                <div className="space-y-2 max-w-2xl mx-auto">
                  {showScoreHeader && (
                    <div className="text-[11px] font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg px-3 py-1.5">
                      氏名: ＿＿＿＿＿＿　日付: ＿＿/＿＿　得点: ＿＿＿ / {targetWords.length}
                    </div>
                  )}
                  {targetWords.slice(0, 5).map((w, idx) => {
                    const entries = parseWordEntries(w);
                    const phonetic = getWordPhonetic(w);
                    return (
                      <div
                        key={w.id}
                        className="border border-gray-300 rounded-lg bg-white px-3 py-2 text-gray-900 flex items-center justify-between gap-3"
                      >
                        <div className="w-[48%] min-w-0">
                          <div className="flex items-baseline gap-2 flex-wrap">
                            <span className="font-mono text-[10px] font-bold text-gray-500">
                              {showWordId ? `No.${w.id}` : `(${idx + 1})`}
                            </span>
                            {layoutMode === 'test_en_to_jp' ? (
                              <>
                                <span className="text-sm font-extrabold text-gray-950">
                                  {stripWordMarkup(w.word)}
                                </span>
                                {showPhonetics && phonetic && (
                                  <span className="font-ipa text-[10px] text-gray-600">
                                    {phonetic}
                                  </span>
                                )}
                              </>
                            ) : (
                              <div className="text-[11px] space-y-0.5">
                                {entries.slice(0, meaningLimit).map(entry => (
                                  <div key={entry.index}>
                                    {entry.circledNum && (
                                      <span className="font-bold mr-1">{entry.circledNum}</span>
                                    )}
                                    {showPosTags && entry.posTag && (
                                      <span className="font-mono text-[10px] font-bold mr-1">
                                        {entry.posTag}
                                      </span>
                                    )}
                                    <span>{stripWordMarkup(entry.meaningText)}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="flex-1 flex items-end gap-2">
                          <div className="flex-1 border-b border-gray-400 pb-1 text-[10px] text-gray-500">
                            {layoutMode === 'test_en_to_jp' && showPosTags && entries[0]?.posTag
                              ? entries[0].posTag
                              : layoutMode === 'test_jp_to_en' && showPhonetics && phonetic
                              ? phonetic
                              : '\u00A0'}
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
                  {includeAnswerKey && (
                    <div className="text-center text-[11px] font-semibold text-purple-700 pt-1">
                      ＋ 末尾に解答一覧ページが追加されます（赤シート設定対応）
                    </div>
                  )}
                </div>
              ) : (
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
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-t border-purple-100 dark:border-purple-900/50 bg-purple-50/50 dark:bg-[#161024] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-[11px] text-[#5D4B7A] dark:text-purple-300/80">
            {pdfProgress
              ? `PDFを作成中... (${pdfProgress.current} / ${pdfProgress.total} ページ)`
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
                  <span>PDFをダウンロード ({targetWords.length}語)</span>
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
