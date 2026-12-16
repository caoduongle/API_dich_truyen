import { describe, it, expect } from 'vitest';
import {
  detectSafeAdditionsToRemove,
  detectSplitParagraphPairs,
  locateMissingSourceParagraphs,
} from '../paragraphAlignment';

describe('paragraphAlignment (Feature 178 / US2)', () => {
  it('locates missing source paragraph position accurately using structural & glossary cues', () => {
    const sourceBody = [
      '萧炎站在城门前。',
      '“你是何人？”守卫厉声喝道！',
      '他拿出了玄重尺。',
      '众人纷纷退避。',
    ];
    const targetBody = [
      'Tiêu Viêm đứng trước cổng thành.',
      // Missing dialogue paragraph 1 ("你是何人？")
      'Hắn lấy ra Huyền Trọng Xích.',
      'Mọi người đồng loạt lùi lại.',
    ];

    const missing = locateMissingSourceParagraphs(sourceBody, targetBody);
    expect(missing).toHaveLength(1);
    expect(missing[0].sourceBodyIndex).toBe(1);
    expect(missing[0].insertAfterTargetBodyIndex).toBe(0);
  });

  it('detects split-paragraph pairs to merge instead of deleting them', () => {
    const sourceBody = [
      '萧炎看着面前的巨大石碑，心中震动不已，缓缓伸出手触摸上面的古老符文。',
      '突然一道光芒闪过。',
    ];
    const targetBody = [
      'Tiêu Viêm nhìn tấm bia đá khổng lồ trước mặt, trong lòng chấn động không thôi,',
      'chậm rãi đưa tay chạm lên những phù văn cổ xưa trên đó.',
      'Đột nhiên một tia sáng lóe qua.',
    ];

    const merges = detectSplitParagraphPairs(sourceBody, targetBody);
    expect(merges).toHaveLength(1);
    expect(merges[0].firstTargetBodyIndex).toBe(0);
    expect(merges[0].secondTargetBodyIndex).toBe(1);

    // Must NOT mark split halves for deletion
    const removals = detectSafeAdditionsToRemove({ sourceBody, targetBody });
    expect(removals).toEqual([]);
  });

  it('removes only strictly verified duplicates or AI meta noise and rejects ambiguous extras', () => {
    const sourceBody = ['第一段。', '第二段。'];
    const targetWithDup = ['Đoạn thứ nhất.', 'Đoạn thứ hai.', 'Đoạn thứ hai.'];
    const dupRemovals = detectSafeAdditionsToRemove({
      sourceBody,
      targetBody: targetWithDup,
    });
    expect(dupRemovals).toEqual([{ targetBodyIndex: 2, reason: 'adjacent_duplicate' }]);

    const targetWithMeta = [
      'Dưới đây là bản dịch hoàn chỉnh chương truyện:',
      'Đoạn thứ nhất.',
      'Đoạn thứ hai.',
    ];
    const metaRemovals = detectSafeAdditionsToRemove({
      sourceBody,
      targetBody: targetWithMeta,
    });
    expect(metaRemovals).toEqual([{ targetBodyIndex: 0, reason: 'ai_meta_noise' }]);

    const targetAmbiguous = [
      'Đoạn thứ nhất.',
      'Một câu trần thuật khác biệt hoàn toàn không trùng lặp.',
      'Đoạn thứ hai.',
    ];
    const ambiguousRemovals = detectSafeAdditionsToRemove({
      sourceBody,
      targetBody: targetAmbiguous,
    });
    expect(ambiguousRemovals).toEqual([]);
  });
});
