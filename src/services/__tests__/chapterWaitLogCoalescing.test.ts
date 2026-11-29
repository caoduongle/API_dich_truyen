import { describe, it, expect, vi, beforeEach } from 'vitest';
import { executeSingleChapterTranslation } from '../chapterTranslationService';
import * as db from '../db';
import * as directEngine from '../directTranslationEngine';

describe('Feature 175: Per-Chapter Wait-Log Coalescing & Error Category Preservation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('coalesces duplicate RPM wait logs within 3s window and preserves error category on rethrow', async () => {
    vi.spyOn(db, 'getChapterFromDB').mockResolvedValue({
      id: 'chap-coalesce',
      projectId: 'proj-1',
      title: 'Chương test',
      sourceText: '第一句。\n\n第二句。',
      rawTranslation: '',
      polishedTranslation: '',
      paragraphs: ['第一句。', '第二句。'],
      translatedLines: [],
      status: 'not_started',
      createdAt: '',
      updatedAt: '',
    });
    vi.spyOn(db, 'saveChapterToDB').mockResolvedValue(undefined);

    vi.spyOn(directEngine, 'translateRawDirect').mockImplementation(async (params) => {
      // Emit 4 duplicate wait events within the same millisecond window -> should coalesce to 1 log
      for (let attempt = 1; attempt <= 4; attempt++) {
        params.onWaitStatus?.({
          kind: 'rate_limit_cooldown',
          waitMs: 12_000,
          attempt,
          maxAttempts: 12,
          reason: '429 RPM',
          nextKeyIndex: 1,
        });
      }
      // Different key index emits separately
      params.onWaitStatus?.({
        kind: 'rate_limit_cooldown',
        waitMs: 12_000,
        attempt: 5,
        maxAttempts: 12,
        reason: '429 RPM',
        nextKeyIndex: 2,
      });
      // Silent internal stagger wait status should not emit spurious [Điều tiết RPM/TPM] log
      params.onWaitStatus?.({
        kind: 'proactive_pacing',
        waitMs: 250,
        attempt: 1,
        reason: '429 RPM',
        nextKeyIndex: 1,
        silent: true,
      });

      throw Object.assign(new Error('Toàn bộ API Key đang tạm nghỉ do chạm hạn mức 429 RPM'), {
        code: 'ALL_KEYS_EXHAUSTED',
        category: 'RATE_LIMIT_RPM',
      });
    });

    const logs: string[] = [];
    await expect(
      executeSingleChapterTranslation({
        chapterMeta: { id: 'chap-coalesce', title: 'Chương test', status: 'not_started', createdAt: '', updatedAt: '' },
        glossarySnapshot: [],
        signal: new AbortController().signal,
        logPrefix: '',
        startKeyIndex: 0,
        projState: { genre: 'Tiên Hiệp', tone: 'Trang nghiêm', description: '' },
        apiKeys: ['key-1'],
        selectedModel: 'gemini-3.5-flash-lite',
        polishCycles: 1,
        autoTranslateMode: 'from_scratch',
        additionalInstructions: '',
        isExtractionDuringTranslationEnabled: false,
        enableAiQaCritique: false,
        enableSegmentTranslation: false,
        addLog: (msg) => logs.push(msg),
      })
    ).rejects.toMatchObject({
      code: 'ALL_KEYS_EXHAUSTED',
      category: 'RATE_LIMIT_RPM',
    });

    const rpmWaitLogs = logs.filter((l) => l.includes('[Chờ hồi phục RPM GĐ1]'));
    expect(rpmWaitLogs).toHaveLength(2);
    expect(rpmWaitLogs[0]).toContain('khóa kế #2');
    expect(rpmWaitLogs[1]).toContain('khóa kế #3');
    expect(logs.some((l) => l.includes('[Điều tiết RPM/TPM'))).toBe(false);
  });
});
