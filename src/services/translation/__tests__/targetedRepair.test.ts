import { describe, it, expect, vi, beforeEach } from 'vitest';
import { repairChapterCriticalIssuesDirect } from '../targetedRepair';
import { getGenreStyleGuide, getToneStyleGuide } from '../../../config/translationStyles';
import { executeSingleChapterTranslation } from '../../chapterTranslationService';
import { mapQaIssueToUnified, calculateAuditScore } from '../../auditBridgeService';
import * as directGeminiClient from '../../directGeminiClient';
import * as db from '../../db';
import * as directEngine from '../../directTranslationEngine';
import * as aiProviderStorage from '../../../utils/aiProviderStorage';

describe('Targeted Paragraph Repair Service (US4 / FR-016 - FR-025)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('surgically splices only the targeted critical paragraph and preserves unrelated paragraphs byte-for-byte', async () => {
    const sourceText = [
      '第一章 启程',
      '萧炎站在山门前。',
      '他拿出了玄重尺，神色凝重。',
      '众人纷纷退避三舍。',
    ].join('\n\n');

    const p0 = 'Chương 1: Khởi hành';
    const p1 = 'Tiêu Viêm đứng trước sơn môn.';
    const p2Broken = 'Hắn lấy ra cây thước nặng bình thường, thần sắc bình thản.';
    const p3 = 'Mọi người đồng loạt lùi lại ba bước.';
    // Mixed CRLF and LF spacing to verify exact slice preservation around paragraph 2
    const translatedText = `${p0}\r\n\r\n${p1}\n\n${p2Broken}\r\n\r\n${p3}`;

    const spy = vi.spyOn(directGeminiClient, 'callGeminiDirect').mockResolvedValue({
      text: JSON.stringify({
        repairedParagraph: 'Hắn rút ra Huyền Trọng Xích, thần sắc ngưng trọng.',
      }),
      successKeyIndex: 1,
    });

    const result = await repairChapterCriticalIssuesDirect({
      sourceText,
      translatedText,
      issues: [
        {
          type: 'terminology',
          severity: 'critical',
          targetText: p2Broken,
          description: 'Sai thuật ngữ Huyền Trọng Xích',
          paragraphIndex: 2,
          source: 'deterministic',
          expectedTerm: { chinese: '玄重尺', vietnamese: 'Huyền Trọng Xích' },
        },
        {
          type: 'other',
          severity: 'info',
          targetText: p1,
          description: 'Góp ý nhẹ không cần sửa tự động',
          paragraphIndex: 1,
        },
      ],
      glossary: [
        {
          id: 'g1',
          chinese: '玄重尺',
          pinyin: 'Huyền Trọng Xích',
          vietnamese: 'Huyền Trọng Xích',
          type: 'term',
          note: '',
          origin: 'manual',
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      apiKeys: ['TEST_KEY_1', 'TEST_KEY_2'],
      model: 'gemini-2.5-flash',
      startKeyIndex: 0,
    });

    // Called once for paragraph 2 only (skipped info issue on paragraph 1)
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result.repairedParagraphIndices).toEqual([2]);
    expect(result.rejectedParagraphIndices).toEqual([]);
    expect(result.successKeyIndex).toBe(1);

    // Character-for-character preservation of surrounding paragraphs and separators
    expect(result.repairedTranslatedText).toBe(
      `${p0}\r\n\r\n${p1}\n\nHắn rút ra Huyền Trọng Xích, thần sắc ngưng trọng.\r\n\r\n${p3}`
    );
    expect(result.updatedIssues[0].repaired).toBe(true);
    expect(result.updatedIssues[1].repaired).toBeUndefined();
  });

  it('rolls back replacement and rejects paragraph when repaired output introduces a new glossary or Han leftover violation', async () => {
    const sourceText = '第一章 启程\n\n萧炎手持玄重尺。\n\n夜风微凉。';
    const translatedText = 'Chương 1: Khởi hành\n\nTiêu Viêm tay cầm Huyền Trọng Xích.\n\nGió đêm se lạnh.';

    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockResolvedValue({
      text: JSON.stringify({
        // Violates both Han leftover & missing glossary term compared to baseline
        repairedParagraph: 'Tiêu Viêm tay cầm 萧炎 và làm mất bảo vật.',
      }),
      successKeyIndex: 0,
    });

    const result = await repairChapterCriticalIssuesDirect({
      sourceText,
      translatedText,
      issues: [
        {
          type: 'mistranslation',
          severity: 'critical',
          targetText: 'Tiêu Viêm tay cầm Huyền Trọng Xích.',
          description: 'Lỗi ngữ nghĩa kiểm tra thử rollback',
          paragraphIndex: 1,
        },
      ],
      glossary: [
        {
          id: 'g1',
          chinese: '玄重尺',
          pinyin: 'Huyền Trọng Xích',
          vietnamese: 'Huyền Trọng Xích',
          type: 'term',
          note: '',
          origin: 'manual',
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      apiKeys: ['TEST_KEY'],
      model: 'gemini-2.5-flash',
    });

    expect(result.repairedParagraphIndices).toEqual([]);
    expect(result.rejectedParagraphIndices).toEqual([1]);
    expect(result.repairedTranslatedText).toBe(translatedText);
    expect(result.updatedIssues[0].repaired).toBeUndefined();
  });

  it('groups multiple critical issues on the same paragraph into one repair call and honors AbortSignal', async () => {
    const sourceText = '萧炎道。\n\n云韵点头。';
    const translatedText = 'Tiêu Viêm nói.\n\nVân Vận gật đầu.';

    const spy = vi.spyOn(directGeminiClient, 'callGeminiDirect').mockResolvedValue({
      text: JSON.stringify({ repairedParagraph: 'Tiêu Viêm trầm giọng nói.' }),
      successKeyIndex: 0,
    });

    const groupedResult = await repairChapterCriticalIssuesDirect({
      sourceText,
      translatedText,
      issues: [
        { type: 'pronoun', severity: 'critical', targetText: 'Tiêu Viêm nói.', description: 'Sai xưng hô', paragraphIndex: 0 },
        { type: 'omission', severity: 'critical', targetText: 'Tiêu Viêm nói.', description: 'Thiếu sắc thái', paragraphIndex: 0 },
      ],
      glossary: [],
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      apiKeys: ['TEST_KEY'],
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(groupedResult.repairedParagraphIndices).toEqual([0]);

    const abortController = new AbortController();
    abortController.abort();
    const abortedResult = await repairChapterCriticalIssuesDirect({
      sourceText,
      translatedText,
      issues: [
        { type: 'pronoun', severity: 'critical', targetText: 'Vân Vận gật đầu.', description: 'Sai xưng hô', paragraphIndex: 1 },
      ],
      glossary: [],
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      apiKeys: ['TEST_KEY'],
      signal: abortController.signal,
    });
    expect(abortedResult.repairedTranslatedText).toBe(translatedText);
    expect(abortedResult.rejectedParagraphIndices).toEqual([1]);
  });

  it('auto targeted repair in executeSingleChapterTranslation is opt-in (off by default) and capped at 1 pass when enabled', async () => {
    vi.spyOn(db, 'getChapterFromDB').mockResolvedValue({
      id: 'chap_repair',
      title: 'Chương 1',
      sourceText: '第一章 启程\n\n萧炎手持玄重尺。',
      rawTranslation: '',
      polishedTranslation: '',
      paragraphs: [],
      translatedLines: [],
      status: 'pending',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    } as any);
    vi.spyOn(db, 'saveChapterToDB').mockResolvedValue(undefined as any);

    vi.spyOn(directEngine, 'translateRawDirect').mockResolvedValue({
      rawTranslation: 'Chương 1: Khởi hành\n\nTiêu Viêm tay cầm thanh thước đen.',
      discoveredEntities: [],
      successKeyIndex: 0,
    });
    vi.spyOn(directEngine, 'polishTranslationDirect').mockResolvedValue({
      polishedTranslation: 'Chương 1: Khởi hành\n\nTiêu Viêm tay cầm thanh thước đen.',
      discoveredEntities: [],
      successKeyIndex: 0,
    });
    vi.spyOn(directEngine, 'qaCritiqueDirect').mockResolvedValue({
      isValid: false,
      issues: [],
      successKeyIndex: 0,
    });
    const repairSpy = vi.spyOn(directEngine, 'repairChapterCriticalIssuesDirect').mockResolvedValue({
      repairedTranslatedText: 'Chương 1: Khởi hành\n\nTiêu Viêm tay cầm Huyền Trọng Xích.',
      updatedIssues: [
        {
          type: 'terminology',
          severity: 'critical',
          targetText: 'Tiêu Viêm tay cầm thanh thước đen.',
          description: 'Thiếu thuật ngữ Huyền Trọng Xích',
          paragraphIndex: 1,
          source: 'deterministic',
          repaired: true,
        },
      ],
      repairedParagraphIndices: [1],
      rejectedParagraphIndices: [],
      successKeyIndex: 0,
    });

    const glossary = [
      {
        id: 'g1',
        chinese: '玄重尺',
        pinyin: 'Huyền Trọng Xích',
        vietnamese: 'Huyền Trọng Xích',
        type: 'term' as const,
        note: '',
        origin: 'manual' as const,
        createdAt: '2026-01-01T00:00:00Z',
      },
    ];
    const chapterMeta = {
      id: 'chap_repair',
      title: 'Chương 1',
      status: 'not_started' as const,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };

    // 1. Default (opt-out): does NOT trigger targeted repair
    await executeSingleChapterTranslation({
      chapterMeta,
      glossarySnapshot: glossary,
      signal: new AbortController().signal,
      logPrefix: '[Test-Off]',
      startKeyIndex: 0,
      projState: { genre: 'Tiên Hiệp', tone: 'Trang nghiêm', description: '' },
      apiKeys: ['AQ_USER_KEY_123'],
      selectedModel: 'gemini-2.5-flash',
      polishCycles: 1,
      autoTranslateMode: 'from_scratch',
      additionalInstructions: '',
      isExtractionDuringTranslationEnabled: false,
      enableAiQaCritique: true,
      enableSegmentTranslation: false,
      addLog: () => {},
    });
    expect(repairSpy).not.toHaveBeenCalled();

    const logs: string[] = [];
    // 2. Opt-in enabled: triggers at most 1 repair pass and persists repaired output
    const resEnabled = await executeSingleChapterTranslation({
      chapterMeta,
      glossarySnapshot: [
        ...glossary,
        {
          id: 'g_conflict',
          chinese: '玄重尺',
          pinyin: 'Thước Đen',
          vietnamese: 'Thước Đen',
          type: 'term' as const,
          note: '',
          origin: 'scanned' as const,
          createdAt: '2025-01-01T00:00:00Z',
        },
      ],
      signal: new AbortController().signal,
      logPrefix: '[Test-On]',
      startKeyIndex: 0,
      projState: { genre: 'Tiên Hiệp', tone: 'Trang nghiêm', description: '' },
      apiKeys: ['AQ_USER_KEY_123'],
      selectedModel: 'gemini-2.5-flash',
      polishCycles: 1,
      autoTranslateMode: 'from_scratch',
      additionalInstructions: '',
      isExtractionDuringTranslationEnabled: false,
      enableAiQaCritique: true,
      enableSegmentTranslation: false,
      enableAutoTargetedRepair: true,
      addLog: (msg) => logs.push(msg),
    });
    expect(repairSpy).toHaveBeenCalledTimes(1);
    expect(resEnabled.updatedChapter?.polishedTranslation).toContain('Huyền Trọng Xích');
    expect(resEnabled.updatedChapter?.qaIssues?.[0]?.repaired).toBe(true);
    expect(logs.some((msg) => msg.includes('[Cảnh báo Từ điển]'))).toBe(true);
    expect(logs.some((msg) => msg.includes('[Kiểm tra tuân thủ GĐ1]'))).toBe(true);
    expect(logs.some((msg) => msg.includes('[Kiểm tra tuân thủ GĐ2]'))).toBe(true);
  });

  it('maps repaired QA issues to resolved status in UnifiedAuditPanel and restores audit score', () => {
    const pendingIssue = mapQaIssueToUnified({
      type: 'terminology',
      severity: 'critical',
      targetText: 'thanh thước đen',
      description: 'Thiếu thuật ngữ Huyền Trọng Xích',
      paragraphIndex: 1,
      source: 'deterministic',
    });
    const resolvedIssue = mapQaIssueToUnified({
      type: 'terminology',
      severity: 'critical',
      targetText: 'thanh thước đen',
      description: 'Thiếu thuật ngữ Huyền Trọng Xích',
      paragraphIndex: 1,
      source: 'deterministic',
      repaired: true,
    });

    expect(pendingIssue.status).toBe('pending');
    expect(resolvedIssue.status).toBe('resolved');
    expect(calculateAuditScore([pendingIssue])).toBe(92);
    expect(calculateAuditScore([resolvedIssue])).toBe(100);
  });

  it('injects genre style guide, tone style guide, and priority hierarchy into targeted repair instructions', async () => {
    let capturedSystem = '';
    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async (args) => {
      capturedSystem = args.systemInstruction || '';
      return {
        text: JSON.stringify({
          repairedParagraph: 'Bản cung nói lời giữ lời.',
        }),
        successKeyIndex: 0,
      };
    });

    const genre = 'Cung Đấu / Gia Đấu';
    const tone = 'Sắc sảo cung đấu';

    await repairChapterCriticalIssuesDirect({
      sourceText: '本宫一言既出。',
      translatedText: 'Tôi nói lời giữ lời.',
      issues: [
        {
          type: 'pronoun',
          severity: 'critical',
          targetText: 'Tôi nói lời giữ lời.',
          description: 'Sai xưng hô hoàng hậu',
          paragraphIndex: 0,
          source: 'ai_critique',
        },
      ],
      glossary: [],
      genre,
      tone,
      description: 'Hoàng hậu luôn tự xưng Bản cung.',
      apiKeys: ['TEST_KEY'],
    });

    expect(capturedSystem).toContain(getGenreStyleGuide(genre));
    expect(capturedSystem).toContain(getToneStyleGuide(tone));
    expect(capturedSystem).toContain('Hoàng hậu luôn tự xưng Bản cung.');
    expect(capturedSystem).toContain('Quy tắc dịch riêng của dự án > Quy chuẩn Tông giọng biên tập > Chỉ dẫn Thể loại chính');
  });

  it('retries once with explicit constraint feedback for transient quote loss, logs rejectionReasons, and recovers omitted paragraph', async () => {
    const sourceText = [
      '第一章 深夜',
      '千江月推门走了进来。',
      '“你们到底在找什么？”钱仓一问道。',
      '众人沉默不语。',
    ].join('\n\n');

    // Bản dịch ban đầu: thiếu mất đoạn 3 (lời thoại Tiền Thương Nhất)
    const translatedMissing = [
      'Chương 1: Đêm Khuya',
      'Thiên Giang Nguyệt đẩy cửa bước vào.',
      'Mọi người đều im lặng không nói.',
    ].join('\n\n');

    let quoteRetryCalls = 0;
    const spyQuote = vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async (args) => {
      quoteRetryCalls++;
      if (quoteRetryCalls === 1) {
        return {
          text: JSON.stringify({
            repairedParagraph: 'Các ngươi rốt cuộc đang tìm gì vậy? Tiền Thương Nhất hỏi.', // quên ngoặc thoại lần 1
          }),
          successKeyIndex: 0,
        };
      }
      expect(args.prompt).toContain('PHẢN HỒI SỬA LẠI BẮT BUỘC');
      return {
        text: JSON.stringify({
          repairedParagraph: '"Các ngươi rốt cuộc đang tìm gì vậy?" Tiền Thương Nhất hỏi.',
        }),
        successKeyIndex: 0,
      };
    });

    const quoteRes = await repairChapterCriticalIssuesDirect({
      sourceText: '“你们到底在找什么？”钱仓一问道。',
      translatedText: 'Các ngươi rốt cuộc đang tìm gì? Tiền Thương Nhất hỏi.',
      issues: [
        {
          type: 'other',
          severity: 'critical',
          targetText: 'Các ngươi rốt cuộc đang tìm gì? Tiền Thương Nhất hỏi.',
          description: '[Cấu trúc 1-1] Đoạn 1 làm mất dấu ngoặc lời thoại trực tiếp.',
          paragraphIndex: 0,
        },
      ],
      glossary: [],
      genre: 'Kinh Dị',
      tone: 'U ám',
      apiKeys: ['KEY_1'],
    });
    expect(spyQuote).toHaveBeenCalledTimes(2);
    expect(quoteRes.repairedParagraphIndices).toEqual([0]);
    expect(quoteRes.repairedTranslatedText).toContain('"Các ngươi rốt cuộc đang tìm gì vậy?"');

    // Kiểm tra rejectionReasons chi tiết khi cả 2 lần sửa vẫn vi phạm
    vi.restoreAllMocks();
    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockResolvedValue({
      text: JSON.stringify({ repairedParagraph: 'Vẫn quên ngoặc thoại.' }),
      successKeyIndex: 0,
    });
    const rejectRes = await repairChapterCriticalIssuesDirect({
      sourceText: '“你们到底在找什么？”钱仓一问道。',
      translatedText: 'Các ngươi đang tìm gì.',
      issues: [
        {
          type: 'other',
          severity: 'critical',
          targetText: 'Các ngươi đang tìm gì.',
          description: 'Mất ngoặc thoại',
          paragraphIndex: 0,
        },
      ],
      glossary: [],
      genre: 'Kinh Dị',
      tone: 'U ám',
      apiKeys: ['KEY_1'],
    });
    expect(rejectRes.rejectedParagraphIndices).toEqual([0]);
    expect(rejectRes.rejectionReasons?.[0]).toContain('ngoặc lời thoại');

    // Kiểm tra pha 2 phục hồi đoạn văn gốc bị bỏ sót
    vi.restoreAllMocks();
    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockResolvedValue({
      text: JSON.stringify({
        repairedParagraph: '"Các ngươi rốt cuộc đang tìm gì?" Tiền Thương Nhất hỏi.',
      }),
      successKeyIndex: 0,
    });
    const omissionRes = await repairChapterCriticalIssuesDirect({
      sourceText,
      translatedText: translatedMissing,
      issues: [
        {
          type: 'omission',
          severity: 'critical',
          targetText: '',
          description: `Bản dịch bị bỏ sót hoàn toàn đoạn văn gốc tiếng Trung: '“你们到底在找什么？”钱仓一问道。' ngay sau đoạn 'Thiên Giang Nguyệt đẩy cửa bước vào.'`,
          source: 'ai_critique',
        },
        {
          type: 'omission',
          severity: 'critical',
          targetText: translatedMissing.split('\n\n')[1],
          description: '[Cấu trúc 1-1] Số đoạn/dòng thân bài bị lệch so với bản gốc (2 đoạn so với 3 đoạn gốc).',
          source: 'deterministic',
        },
      ],
      glossary: [],
      genre: 'Kinh Dị',
      tone: 'U ám',
      apiKeys: ['KEY_1'],
    });
    expect(omissionRes.recoveredOmissionCount).toBe(1);
    expect(omissionRes.updatedIssues[0].repaired).toBe(true);
    expect(omissionRes.updatedIssues[1].repaired).toBe(true);
    expect(omissionRes.repairedTranslatedText.split('\n\n')).toEqual([
      'Chương 1: Đêm Khuya',
      'Thiên Giang Nguyệt đẩy cửa bước vào.',
      '"Các ngươi rốt cuộc đang tìm gì?" Tiền Thương Nhất hỏi.',
      'Mọi người đều im lặng không nói.',
    ]);
  });

  it('Feature 178 (US2 / SC-002 / SC-005): repairs 1 alignment omission + 1 Han leak on a 20-paragraph chapter with <= 2 API calls while preserving 18 clean paragraphs byte-for-byte', async () => {
    const sourceParas = [
      '第二章 试炼',
      ...Array.from({ length: 19 }, (_, idx) =>
        idx === 4
          ? '“这里究竟发生了什么？”林动低声问道！'
          : `第${idx + 1}段讲述林动在山谷中谨慎前行的过程。`
      ),
    ];
    const cleanTargetParas = [
      'Chương 2: Thí Luyện',
      ...Array.from({ length: 19 }, (_, idx) => {
        if (idx === 4) return ''; // omitted!
        if (idx === 11) return 'Đoạn thứ 12 kể về Lâm Động cẩn thận tiến bước 汉字 trong sơn cốc.';
        return `Đoạn thứ ${idx + 1} kể về Lâm Động cẩn thận tiến bước trong sơn cốc.`;
      }),
    ].filter(Boolean);

    const sourceText = sourceParas.join('\n\n');
    const translatedText = cleanTargetParas.join('\n\n');

    const callSpy = vi
      .spyOn(directGeminiClient, 'callGeminiDirect')
      .mockImplementation(async ({ prompt }) => {
        if (prompt.includes('这里究竟发生了什么')) {
          return {
            text: JSON.stringify({
              repairedParagraph: '"Rốt cuộc nơi này đã xảy ra chuyện gì?" Lâm Động khẽ hỏi!',
            }),
            successKeyIndex: 0,
          };
        }
        return {
          text: JSON.stringify({
            repairedParagraph: 'Đoạn thứ 12 kể về Lâm Động cẩn thận tiến bước trong sơn cốc.',
          }),
          successKeyIndex: 0,
        };
      });

    const result = await repairChapterCriticalIssuesDirect({
      sourceText,
      translatedText,
      issues: [
        {
          type: 'raw_leak',
          severity: 'critical',
          targetText: 'Đoạn thứ 12 kể về Lâm Động cẩn thận tiến bước 汉字 trong sơn cốc.',
          description: 'Đoạn 12 còn sót chữ Hán ("汉字").',
          paragraphIndex: 11,
          source: 'deterministic',
        },
        {
          type: 'omission',
          severity: 'critical',
          targetText: '',
          description: '[Cấu trúc 1-1] Số đoạn/dòng thân bài bị lệch so với bản gốc (18 đoạn so với 19 đoạn gốc).',
          source: 'deterministic',
        },
      ],
      glossary: [],
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      apiKeys: ['KEY_1'],
    });

    // SC-002: <= 2 API calls for 2 local defects in a 20-paragraph chapter
    expect(callSpy.mock.calls.length).toBeLessThanOrEqual(2);
    expect(result.recoveredOmissionCount).toBe(1);
    expect(result.repairedParagraphIndices).toEqual([11]);
    expect(result.updatedIssues.every((iss) => iss.repaired === true)).toBe(true);

    const finalParas = result.repairedTranslatedText.split('\n\n');
    expect(finalParas).toHaveLength(20);
    // SC-005: every previously clean paragraph stays byte-for-byte identical
    expect(finalParas[0]).toBe('Chương 2: Thí Luyện');
    for (let i = 1; i < 5; i++) {
      expect(finalParas[i]).toBe(cleanTargetParas[i]);
    }
    expect(finalParas[5]).toBe('"Rốt cuộc nơi này đã xảy ra chuyện gì?" Lâm Động khẽ hỏi!');
    for (let i = 6; i < 20; i++) {
      if (i === 12) continue;
      expect(finalParas[i]).toBe(cleanTargetParas[i - 1]);
    }
  });

  it('Feature 178 (US2): safely removes adjacent duplicate paragraph when addition parity issue is present', async () => {
    const sourceText = ['第一章', '萧炎进入大厅。', '众人抬头望去。'].join('\n\n');
    const translatedText = [
      'Chương 1',
      'Tiêu Viêm bước vào đại sảnh.',
      'Tiêu Viêm bước vào đại sảnh.',
      'Mọi người ngẩng đầu nhìn lên.',
    ].join('\n\n');

    vi.spyOn(aiProviderStorage, 'hasActiveAICredentials').mockReturnValue(true);

    const result = await repairChapterCriticalIssuesDirect({
      sourceText,
      translatedText,
      issues: [
        {
          type: 'addition',
          severity: 'critical',
          targetText: 'Tiêu Viêm bước vào đại sảnh.',
          description: '[Cấu trúc 1-1] Số đoạn/dòng thân bài bị lệch so với bản gốc (3 đoạn so với 2 đoạn gốc).',
          source: 'deterministic',
        },
      ],
      glossary: [],
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      apiKeys: ['KEY_1'],
    });

    expect(result.removedAdditionCount).toBe(1);
    expect(result.repairedTranslatedText.split('\n\n')).toEqual([
      'Chương 1',
      'Tiêu Viêm bước vào đại sảnh.',
      'Mọi người ngẩng đầu nhìn lên.',
    ]);
    expect(result.updatedIssues[0].repaired).toBe(true);
  });

  it('Feature 178 review regression: never rewrites or deletes clean paragraph 1 when deterministic [Cấu trúc 1-1] issue carries paragraphIndex: 1, and rethrows ALL_KEYS_EXHAUSTED', async () => {
    vi.spyOn(aiProviderStorage, 'hasActiveAICredentials').mockReturnValue(true);

    // Case A: deterministic [Cấu trúc 1-1] omission with paragraphIndex: 1
    const srcOmit = ['第一章', '第一段，他走进山谷。', '“快看！”第二段喊道！', '第三段。'].join('\n\n');
    const tgtOmit = ['Chương 1', 'Đoạn một giữ nguyên, hắn bước vào sơn cốc.', 'Đoạn ba giữ nguyên.'].join('\n\n');
    const omitSpy = vi.spyOn(directGeminiClient, 'callGeminiDirect').mockResolvedValue({
      text: JSON.stringify({ repairedParagraph: '"Mau nhìn!" Đoạn hai vừa khôi phục hét lên!' }),
      successKeyIndex: 0,
    });

    const omitRes = await repairChapterCriticalIssuesDirect({
      sourceText: srcOmit,
      translatedText: tgtOmit,
      issues: [
        {
          type: 'omission',
          severity: 'critical',
          targetText: 'Đoạn một giữ nguyên, hắn bước vào sơn cốc.',
          description: '[Cấu trúc 1-1] Số đoạn/dòng thân bài bị lệch so với bản gốc (2 đoạn so với 3 đoạn gốc).',
          paragraphIndex: 1,
          source: 'deterministic',
        },
      ],
      glossary: [],
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      apiKeys: ['KEY_1'],
    });

    expect(omitRes.repairedParagraphIndices).toEqual([]);
    expect(omitRes.recoveredOmissionCount).toBe(1);
    const omitParas = omitRes.repairedTranslatedText.split('\n\n');
    expect(omitParas[1]).toBe('Đoạn một giữ nguyên, hắn bước vào sơn cốc.');
    expect(omitParas[2]).toBe('"Mau nhìn!" Đoạn hai vừa khôi phục hét lên!');
    expect(omitParas).toHaveLength(4);
    expect(omitSpy).toHaveBeenCalledTimes(1);

    // Case B: deterministic [Cấu trúc 1-1] addition with paragraphIndex: 1 + duplicate at end
    vi.restoreAllMocks();
    vi.spyOn(aiProviderStorage, 'hasActiveAICredentials').mockReturnValue(true);
    const srcAdd = ['第一章', '第一段。', '第二段。'].join('\n\n');
    const tgtAdd = [
      'Chương 1',
      'Đoạn một giữ nguyên.',
      'Đoạn hai.',
      'Đoạn hai.',
    ].join('\n\n');
    const addSpy = vi.spyOn(directGeminiClient, 'callGeminiDirect');

    const addRes = await repairChapterCriticalIssuesDirect({
      sourceText: srcAdd,
      translatedText: tgtAdd,
      issues: [
        {
          type: 'addition',
          severity: 'critical',
          targetText: 'Đoạn một giữ nguyên.',
          description: '[Cấu trúc 1-1] Số đoạn/dòng thân bài bị lệch so với bản gốc (3 đoạn so với 2 đoạn gốc).',
          paragraphIndex: 1,
          source: 'deterministic',
        },
      ],
      glossary: [],
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      apiKeys: ['KEY_1'],
    });

    expect(addSpy).not.toHaveBeenCalled();
    expect(addRes.removedAdditionCount).toBe(1);
    expect(addRes.repairedTranslatedText.split('\n\n')).toEqual([
      'Chương 1',
      'Đoạn một giữ nguyên.',
      'Đoạn hai.',
    ]);

    // Case C: ALL_KEYS_EXHAUSTED must propagate instead of being swallowed
    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockRejectedValue(
      Object.assign(new Error('Toàn bộ API Key đã hết hạn mức'), { code: 'ALL_KEYS_EXHAUSTED' })
    );
    await expect(
      repairChapterCriticalIssuesDirect({
        sourceText: srcOmit,
        translatedText: tgtOmit,
        issues: [
          {
            type: 'omission',
            severity: 'critical',
            targetText: 'Đoạn một giữ nguyên.',
            description: '[Cấu trúc 1-1] Số đoạn/dòng thân bài bị lệch so với bản gốc (2 đoạn so với 3 đoạn gốc).',
            paragraphIndex: 1,
            source: 'deterministic',
          },
        ],
        glossary: [],
        genre: 'Tiên Hiệp',
        tone: 'Trang nghiêm',
        apiKeys: ['KEY_1'],
      })
    ).rejects.toThrow('hết hạn mức');
  });

  it('Feature 179 (US3): repairs ONLY missing or Han-leaking chapter title while keeping 100% body untouched (including offline deterministic and combined body+title repair)', async () => {
    // 1. Offline deterministic repair (0 AI calls when chapterTitle metadata is already clean Vietnamese)
    vi.restoreAllMocks();
    vi.spyOn(aiProviderStorage, 'hasActiveAICredentials').mockReturnValue(false);
    const body1 = 'Cơn gió đêm thổi qua hành lang.';
    const body2 = 'Hắn khẽ đẩy cửa gỗ bước vào.';
    const noAiSpy = vi.spyOn(directGeminiClient, 'callGeminiDirect');

    const offlineTitleRes = await repairChapterCriticalIssuesDirect({
      sourceText: `${'夜风吹过长廊。'}\n\n${'他轻推木门走了进去。'}`,
      translatedText: `${body1}\n\n${body2}`,
      issues: [
        {
          type: 'omission',
          severity: 'critical',
          targetText: body1,
          description: '[Tiêu đề chương] Thiếu tiêu đề chương tiếng Việt ở đầu bản dịch.',
          paragraphIndex: 0,
          source: 'deterministic',
        },
      ],
      glossary: [],
      genre: 'Huyền Huyễn',
      tone: 'Chuẩn',
      apiKeys: [],
      chapterTitle: 'Chương 2: Tội và Phạt',
    });

    expect(noAiSpy).not.toHaveBeenCalled();
    expect(offlineTitleRes.repairedTitleCount).toBe(1);
    expect(offlineTitleRes.repairedTranslatedText).toBe(`Chương 2: Tội và Phạt\n\n${body1}\n\n${body2}`);
    expect(offlineTitleRes.updatedIssues[0].repaired).toBe(true);

    // 2. Online AI title translation + simultaneous body paragraph repair (verifies no span offset shift!)
    vi.spyOn(aiProviderStorage, 'hasActiveAICredentials').mockReturnValue(true);
    const aiSpy = vi
      .spyOn(directGeminiClient, 'callGeminiDirect')
      .mockResolvedValueOnce({
        text: JSON.stringify({ repairedParagraph: 'Hắn khẽ đẩy cửa gỗ bước vào.' }),
        successKeyIndex: 0,
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({ repairedTitle: 'Chương 2: Tội và Phạt' }),
        successKeyIndex: 0,
      });

    const combinedRes = await repairChapterCriticalIssuesDirect({
      sourceText: ['夜风吹过长廊。', '他轻推木门走了进去。'].join('\n\n'),
      translatedText: [body1, 'Hắn khẽ đẩy 门 bước vào.'].join('\n\n'),
      issues: [
        {
          type: 'omission',
          severity: 'critical',
          targetText: body1,
          description: '[Tiêu đề chương] Thiếu tiêu đề chương tiếng Việt ở đầu bản dịch.',
          paragraphIndex: 0,
          source: 'deterministic',
        },
        {
          type: 'raw_leak',
          severity: 'critical',
          targetText: 'Hắn khẽ đẩy 门 bước vào.',
          description: 'Đoạn 2 còn sót chữ Hán ("门").',
          paragraphIndex: 1,
          source: 'deterministic',
        },
      ],
      glossary: [],
      genre: 'Huyền Huyễn',
      tone: 'Chuẩn',
      apiKeys: ['KEY_1'],
      chapterTitle: '第二章 罪与罚',
    });

    expect(aiSpy).toHaveBeenCalledTimes(2);
    expect(combinedRes.repairedParagraphIndices).toEqual([1]);
    expect(combinedRes.repairedTitleCount).toBe(1);
    expect(combinedRes.repairedTranslatedText.split('\n\n')).toEqual([
      'Chương 2: Tội và Phạt',
      body1,
      'Hắn khẽ đẩy cửa gỗ bước vào.',
    ]);
    expect(combinedRes.updatedIssues.every((iss) => iss.repaired === true)).toBe(true);

    // 3. ALL_KEYS_EXHAUSTED propagates from AI title repair
    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockRejectedValue(
      Object.assign(new Error('Toàn bộ API Key đã hết hạn mức'), { code: 'ALL_KEYS_EXHAUSTED' })
    );
    await expect(
      repairChapterCriticalIssuesDirect({
        sourceText: '第二章 罪与罚\n\n夜风吹过长廊。',
        translatedText: `Chương 2: 罪与罚\n\n${body1}`,
        issues: [],
        glossary: [],
        genre: 'Huyền Huyễn',
        tone: 'Chuẩn',
        apiKeys: ['KEY_1'],
        chapterTitle: '第二章 罪与罚',
      })
    ).rejects.toThrow('hết hạn mức');

    // 4. Bare metadata chapterTitle ("Chương 2") must NOT short-circuit away the Chinese subtitle when AI key is available
    vi.restoreAllMocks();
    vi.spyOn(aiProviderStorage, 'hasActiveAICredentials').mockReturnValue(true);
    const bareMetaSpy = vi.spyOn(directGeminiClient, 'callGeminiDirect').mockResolvedValue({
      text: JSON.stringify({ repairedTitle: 'Chương 2: Tội và Phạt' }),
      successKeyIndex: 0,
    });
    const bareMetaRes = await repairChapterCriticalIssuesDirect({
      sourceText: '第二章 罪与罚\n\n夜风吹过长廊。',
      translatedText: body1,
      issues: [],
      glossary: [],
      genre: 'Huyền Huyễn',
      tone: 'Chuẩn',
      apiKeys: ['KEY_1'],
      chapterTitle: 'Chương 2',
    });
    expect(bareMetaSpy).toHaveBeenCalledTimes(1);
    expect(bareMetaRes.repairedTitleCount).toBe(1);
    expect(bareMetaRes.repairedTranslatedText).toBe(`Chương 2: Tội và Phạt\n\n${body1}`);

    // 5. Han-leaking line-0 title is repaired via AI even when sourceText and chapterTitle omit the heading
    const line0OnlySpy = vi.spyOn(directGeminiClient, 'callGeminiDirect').mockResolvedValue({
      text: JSON.stringify({ repairedTitle: 'Chương 2: Tội và Phạt' }),
      successKeyIndex: 0,
    });
    const line0OnlyRes = await repairChapterCriticalIssuesDirect({
      sourceText: '夜风吹过长廊。',
      translatedText: `Chương 2: 罪与罚\n\n${body1}`,
      issues: [],
      glossary: [],
      genre: 'Huyền Huyễn',
      tone: 'Chuẩn',
      apiKeys: ['KEY_1'],
      chapterTitle: '',
    });
    expect(line0OnlySpy).toHaveBeenCalledTimes(2);
    expect(line0OnlyRes.repairedTitleCount).toBe(1);
    expect(line0OnlyRes.repairedTranslatedText).toBe(`Chương 2: Tội và Phạt\n\n${body1}`);
  });

  it('Feature 182: repairs mismatched chapter number in-place with 0 API calls and no duplicate heading', async () => {
    const spy = vi.spyOn(directGeminiClient, 'callGeminiDirect');
    const body = 'Gió đêm lướt qua hành lang dài tĩnh lặng.';
    const res = await repairChapterCriticalIssuesDirect({
      sourceText: '第二十七章 暗夜\n\n夜风吹过长廊。',
      translatedText: `Chương mười bảy: Đêm tối\n\n${body}`,
      issues: [
        {
          type: 'mistranslation',
          severity: 'critical',
          targetText: 'Chương mười bảy: Đêm tối',
          description: '[Tiêu đề chương] Số chương trong bản dịch (17) không khớp nguyên tác (27).',
          paragraphIndex: 0,
          source: 'deterministic',
        },
      ],
      glossary: [
        { id: 'g17', chinese: '十七', pinyin: 'Mười bảy', vietnamese: 'Mười bảy', type: 'character', note: '' },
      ],
      genre: 'Linh Dị',
      tone: 'U ám',
      apiKeys: [],
      chapterTitle: '第二十七章 暗夜',
    });

    expect(spy).not.toHaveBeenCalled();
    expect(res.repairedTitleCount).toBe(1);
    expect(res.repairedTranslatedText).toBe(`Chương 27: Đêm tối\n\n${body}`);
    expect(res.updatedIssues[0].repaired).toBe(true);
  });

  it('Feature 182: reconciles corrupted clean Vietnamese metadata chapterTitle against sourceText when repairing a missing title offline', async () => {
    const spy = vi.spyOn(directGeminiClient, 'callGeminiDirect');
    const body = 'Gió đêm lướt qua hành lang dài tĩnh lặng.';
    const res = await repairChapterCriticalIssuesDirect({
      sourceText: '第二十七章 暗夜\n\n夜风吹过长廊。',
      translatedText: body,
      issues: [
        {
          type: 'omission',
          severity: 'critical',
          targetText: body,
          description: '[Tiêu đề chương] Thiếu tiêu đề chương tiếng Việt ở đầu bản dịch.',
          paragraphIndex: 0,
          source: 'deterministic',
        },
      ],
      glossary: [],
      genre: 'Linh Dị',
      tone: 'U ám',
      apiKeys: [],
      chapterTitle: 'Chương mười bảy: Đêm tối',
    });

    expect(spy).not.toHaveBeenCalled();
    expect(res.repairedTitleCount).toBe(1);
    expect(res.repairedTranslatedText).toBe(`Chương 27: Đêm tối\n\n${body}`);
    expect(res.updatedIssues[0].repaired).toBe(true);
  });
});
