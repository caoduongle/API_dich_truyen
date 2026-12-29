import { describe, it, expect } from 'vitest';
import {
  assertSourceSplitCoverage,
  calculateChineseBigramSimilarity,
  detectCrossChunkOverwrite,
  detectCrossBlockDuplicationInMergedText,
} from '../chunkMergeIntegrity';

describe('Feature 184: chunkMergeIntegrity (pure deterministic checks)', () => {
  const srcA = '第一段描写北风呼啸着穿过古老的石桥，林渊握紧长剑站在桥头沉思良久，远方传来低沉的战鼓声。';
  const srcB = '第二段讲述城门缓缓开启，无数穿着银甲的守卫列队走出，广场上的人们屏住呼吸静静注视着这一切。';
  const srcC = '第三段刻画夜幕降临后的幽暗密林，篝火微弱地跳动着，苏璃低声提醒众人小心潜伏在树影中的妖兽。';

  const outA =
    'Đoạn thứ nhất miêu tả gió bắc gào thét thổi qua cây cầu đá cổ kính, Lâm Uyên siết chặt trường kiếm đứng trầm ngâm hồi lâu nơi đầu cầu.';
  const outB =
    'Đoạn thứ hai kể về cánh cổng thành chậm rãi mở rộng, vô số thị vệ khoác giáp bạc xếp hàng bước ra khiến đám đông nín thở dõi theo.';
  const outC =
    'Đoạn thứ ba khắc họa khu rừng rậm u ám khi màn đêm buông xuống, đống lửa trại leo lét chập chờn còn Tô Ly khẽ nhắc mọi người đề phòng yêu thú.';

  describe('assertSourceSplitCoverage', () => {
    it('passes when chunks partition original text cleanly with zero drops or empty parts', () => {
      const full = [srcA, srcB, srcC].join('\n\n');
      expect(() => assertSourceSplitCoverage(full, [srcA, srcB, srcC], 'test-ok')).not.toThrow();
    });

    it('throws CHUNK_SPLIT_COVERAGE_ERROR when a chunk is dropped, duplicated, or empty', () => {
      const full = [srcA, srcB, srcC].join('\n\n');
      expect(() => assertSourceSplitCoverage(full, [srcA, srcC], 'test-drop')).toThrow(
        'CHUNK_SPLIT_COVERAGE_ERROR'
      );
      expect(() => assertSourceSplitCoverage(full, [srcC, srcB, srcC], 'test-dup')).toThrow(
        'CHUNK_SPLIT_COVERAGE_ERROR'
      );
      expect(() => assertSourceSplitCoverage(full, [srcA, '   ', srcC], 'test-empty')).toThrow(
        'CHUNK_SPLIT_COVERAGE_ERROR'
      );
    });
  });

  describe('calculateChineseBigramSimilarity', () => {
    it('distinguishes identical/near-identical Chinese blocks from distinct paragraphs', () => {
      expect(calculateChineseBigramSimilarity(srcA, srcA)).toBe(1);
      expect(calculateChineseBigramSimilarity(srcA, srcC)).toBeLessThan(0.55);
      expect(
        calculateChineseBigramSimilarity(
          '第三段刻画夜幕降临后的幽暗密林，篝火微弱地跳动着，苏璃低声提醒众人小心妖兽。',
          srcC
        )
      ).toBeGreaterThan(0.75);
    });
  });

  describe('detectCrossChunkOverwrite', () => {
    it('returns clean when A, B, C match their distinct sources', () => {
      const res = detectCrossChunkOverwrite({
        sourceChunks: [srcA, srcB, srcC],
        outputChunks: [outA, outB, outC],
      });
      expect(res.hasOverwrite).toBe(false);
      expect(res.anomalies).toEqual([]);
      expect(res.suspectChunkIndices).toEqual([]);
    });

    it('detects whole-chunk C, B, C overwrite and identifies slot 0 using glossary/alignment tie-breaking', () => {
      const glossary = [
        {
          id: 'g_ly',
          chinese: '林渊',
          pinyin: 'Lâm Uyên',
          vietnamese: 'Lâm Uyên',
          type: 'character' as const,
          note: '',
        },
        {
          id: 'g_sl',
          chinese: '苏璃',
          pinyin: 'Tô Ly',
          vietnamese: 'Tô Ly',
          type: 'character' as const,
          note: '',
        },
      ];

      const res = detectCrossChunkOverwrite({
        sourceChunks: [srcA, srcB, srcC],
        outputChunks: [outC, outB, outC],
        glossary,
      });

      expect(res.hasOverwrite).toBe(true);
      expect(res.anomalies).toHaveLength(1);
      expect(res.anomalies[0].scope).toBe('whole_chunk');
      expect(res.anomalies[0].firstChunkIndex).toBe(0);
      expect(res.anomalies[0].secondChunkIndex).toBe(2);
      expect(res.anomalies[0].primarySuspectIndex).toBe(0);
      expect(res.anomalies[0].suspectIndices).toEqual([0, 2]);
      expect(res.suspectChunkIndices).toEqual([0]);
    });

    it('detects cross-subtree paragraph-block overwrite in asymmetric binary split [[C, B], C]', () => {
      const leftSource = `${srcA}\n\n${srcB}`;
      const leftCorrupted = `${outC}\n\n${outB}`;
      const glossary = [
        {
          id: 'g_ly',
          chinese: '林渊',
          pinyin: 'Lâm Uyên',
          vietnamese: 'Lâm Uyên',
          type: 'character' as const,
          note: '',
        },
        {
          id: 'g_sl',
          chinese: '苏璃',
          pinyin: 'Tô Ly',
          vietnamese: 'Tô Ly',
          type: 'character' as const,
          note: '',
        },
      ];

      const res = detectCrossChunkOverwrite({
        sourceChunks: [leftSource, srcC],
        outputChunks: [leftCorrupted, outC],
        glossary,
      });

      expect(res.hasOverwrite).toBe(true);
      expect(res.anomalies[0].scope).toBe('paragraph_block');
      expect(res.anomalies[0].primarySuspectIndex).toBe(0);
    });

    it('avoids false positives on repeated short dialogue or legitimately repeated Chinese source refrains', () => {
      const shortDialogue = detectCrossChunkOverwrite({
        sourceChunks: ['“走吧。”', '“我们走吧。”'],
        outputChunks: ['"Đi thôi."', '"Đi thôi."'],
      });
      expect(shortDialogue.hasOverwrite).toBe(false);

      const repeatedRefrain = detectCrossChunkOverwrite({
        sourceChunks: [srcC, srcB, srcC],
        outputChunks: [outC, outB, outC],
      });
      expect(repeatedRefrain.hasOverwrite).toBe(false);
    });

    it('avoids false positives on parallel numbered variants and short Chinese template sources (< 12 chars)', () => {
      const numberedVariants = detectCrossChunkOverwrite({
        sourceChunks: [srcA, srcB, srcC],
        outputChunks: [
          'Đoạn dịch thô tiếng Việt sạch chữ Hán phần 1.',
          outB,
          'Đoạn dịch thô tiếng Việt sạch chữ Hán phần 3.',
        ],
      });
      expect(numberedVariants.hasOverwrite).toBe(false);

      const shortTemplateSources = detectCrossChunkOverwrite({
        sourceChunks: ['第一段原文。', '第二段原文。', '第三段原文。'],
        outputChunks: [outC, outC, outC],
      });
      expect(shortTemplateSources.hasOverwrite).toBe(false);

      const mergedShortTemplates = detectCrossBlockDuplicationInMergedText(
        '第一段原文。\n\n第二段原文。\n\n第三段原文。',
        [outC, outC, outC].join('\n\n')
      );
      expect(mergedShortTemplates).toEqual([]);
    });
  });

  describe('detectCrossBlockDuplicationInMergedText', () => {
    it('detects <<P1>> C, <<P2>> B, <<P3>> C in flat merged output and picks paragraph 0 as primary suspect', () => {
      const glossary = [
        {
          id: 'g_ly',
          chinese: '林渊',
          pinyin: 'Lâm Uyên',
          vietnamese: 'Lâm Uyên',
          type: 'character' as const,
          note: '',
        },
        {
          id: 'g_sl',
          chinese: '苏璃',
          pinyin: 'Tô Ly',
          vietnamese: 'Tô Ly',
          type: 'character' as const,
          note: '',
        },
      ];

      const anomalies = detectCrossBlockDuplicationInMergedText(
        [srcA, srcB, srcC].join('\n\n'),
        [outC, outB, outC].join('\n\n'),
        glossary
      );

      expect(anomalies).toHaveLength(1);
      expect(anomalies[0].firstParagraphIndex).toBe(0);
      expect(anomalies[0].secondParagraphIndex).toBe(2);
      expect(anomalies[0].primarySuspectParagraphIndex).toBe(0);
    });
  });
});
