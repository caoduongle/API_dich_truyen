import { describe, it, expect, vi, beforeEach } from 'vitest';
import { patchLeftoverGlossaryTerms } from '../../../lib/glossaryMatch';
import * as directGeminiClient from '../../directGeminiClient';
import { translateRawDirect } from '../rawTranslation';
import { GlossaryItem } from '../../../types';

describe('Feature 185 (US3): zero-request glossary Han patch & batched multi-depth surgical recovery', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  const glossary: GlossaryItem[] = [
    {
      id: 'g1',
      chinese: '林渊',
      pinyin: 'Lâm Uyên',
      vietnamese: 'Lâm Uyên',
      type: 'character',
      note: '',
    },
    {
      id: 'g2',
      chinese: '山',
      pinyin: 'Sơn',
      vietnamese: 'Sơn',
      type: 'term',
      note: '',
    },
    {
      id: 'g3',
      chinese: '青云宗',
      pinyin: 'Thanh Vân Tông',
      vietnamese: 'Thanh Vân Tông',
      type: 'location',
      note: '',
    },
  ];

  it('patches whole-span leftover glossary Han runs at 0 requests without corrupting multi-char clauses', () => {
    const input = 'Hôm nay 林渊 đã rời khỏi 青云宗.\n\nNhưng 林渊在山谷之中缓缓睁开双眼 vẫn chưa dịch.';
    const res = patchLeftoverGlossaryTerms(input, glossary);

    expect(res.patchedCount).toBe(2);
    expect(res.patchedText).toContain('Hôm nay Lâm Uyên đã rời khỏi Thanh Vân Tông.');
    // Multi-char untranslated clause MUST remain completely intact (no mixed "Lâm Uyên在Sơn谷...")
    expect(res.patchedText).toContain('林渊在山谷之中缓缓睁开双眼');
    expect(res.patchedText).not.toContain('Lâm Uyên在');
  });

  it('patches glossary-only leftover Han inside translateRawDirect with 0 extra API requests', async () => {
    const sourceParas = Array.from({ length: 6 }, (_, i) => `第${i + 1}段林渊站在青云宗山门前。`);
    let calls = 0;

    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async () => {
      calls++;
      const translated = sourceParas
        .map((_, i) =>
          i === 2
            ? `<<P${i + 1}>> Đoạn ${i + 1}: 林渊 nhìn về phía 青云宗.`
            : `<<P${i + 1}>> Đoạn ${i + 1}: Lâm Uyên đứng trước cổng Thanh Vân Tông.`
        )
        .join('\n\n');
      return {
        text: JSON.stringify({ rawTranslation: translated, discoveredEntities: [] }),
        successKeyIndex: 0,
      };
    });

    const res = await translateRawDirect({
      text: sourceParas.join('\n\n'),
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      glossary,
      apiKeys: ['k1'],
    });

    expect(calls).toBe(1);
    expect(res.isPartial).toBe(false);
    expect(res.rawTranslation).toContain('Đoạn 3: Lâm Uyên nhìn về phía Thanh Vân Tông.');
  });

  it('batches 2 defective leftover-Han paragraphs into ONE anchored request while keeping clean paragraphs intact', async () => {
    const sourceParas = [
      '第一段讲述清晨的薄雾笼罩着山谷，微风吹动古树。',
      '第二段描写林渊缓缓拔出长剑，目光平静而坚定。',
      '第三段叙述远方的钟声悠扬响起，回荡在山脉之间。',
      '第四段刻画弟子们整齐列队，静候掌门宣布规矩。',
      '第五段讲述天色渐暗，篝火在广场中央缓缓燃起。',
      '第六段描写夜风掠过屋檐，众人心头各怀思绪。',
    ];
    const cleanVi = [
      'Đoạn 1 kể về màn sương sớm bao phủ thung lũng, gió nhẹ lay động cổ thụ.',
      'Đoạn 2 miêu tả Lâm Uyên chậm rãi rút trường kiếm, ánh mắt bình tĩnh mà kiên định.',
      'Đoạn 3 thuật lại tiếng chuông xa ngân vang vọng khắp dãy núi.',
      'Đoạn 4 khắc họa đám đệ tử xếp hàng chỉnh tề, lặng chờ chưởng môn tuyên bố quy củ.',
      'Đoạn 5 kể về sắc trời dần tối, đống lửa trại bùng lên giữa quảng trường.',
      'Đoạn 6 miêu tả gió đêm lướt qua mái hiên, mọi người đều mang tâm sự riêng.',
    ];

    let callNum = 0;
    const prompts: string[] = [];
    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async (opts) => {
      callNum++;
      prompts.push(opts.prompt);
      if (callNum === 1) {
        const draft = cleanVi
          .map((vi, idx) =>
            idx === 1 || idx === 4
              ? `<<P${idx + 1}>> ${sourceParas[idx]}`
              : `<<P${idx + 1}>> ${vi}`
          )
          .join('\n\n');
        return {
          text: JSON.stringify({ rawTranslation: draft, discoveredEntities: [] }),
          successKeyIndex: 0,
        };
      }
      // Batched call MUST contain both defective paragraphs in 1 request
      return {
        text: JSON.stringify({
          rawTranslation: `<<P1>> ${cleanVi[1]}\n\n<<P2>> ${cleanVi[4]}`,
          discoveredEntities: [],
        }),
        successKeyIndex: 0,
      };
    });

    const res = await translateRawDirect({
      text: sourceParas.join('\n\n'),
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      glossary: [],
      apiKeys: ['k1'],
    });

    expect(callNum).toBe(2);
    expect(prompts[1]).toContain('<<P1>>');
    expect(prompts[1]).toContain('<<P2>>');
    expect(res.isPartial).toBe(false);
    expect(res.rawTranslation).toBe(cleanVi.join('\n\n'));
  });

  it('batches 2 leftover-Han paragraphs inside a deeper rescue-split chunk (retryDepth === 1)', async () => {
    const leftParas = [
      '第一段讲述清晨的薄雾笼罩着山谷，微风吹动古树。',
      '第二段描写林渊缓缓拔出长剑，目光平静而坚定。',
      '第三段叙述远方的钟声悠扬响起，回荡山脉之间。',
      '第四段刻画弟子整齐列队，静候掌门来宣布规矩。',
      '第五段讲述天色渐暗，篝火在广场中央缓缓燃起。',
      '第六段描写夜风掠过屋檐，众人心头各怀着思绪。',
    ];
    const leftClean = [
      'Đoạn 1 kể về màn sương sớm bao phủ thung lũng, gió nhẹ lay động cổ thụ.',
      'Đoạn 2 miêu tả Lâm Uyên chậm rãi rút trường kiếm, ánh mắt bình tĩnh mà kiên định.',
      'Đoạn 3 thuật lại tiếng chuông xa ngân vang vọng khắp dãy núi.',
      'Đoạn 4 khắc họa đám đệ tử xếp hàng chỉnh tề, lặng chờ chưởng môn tuyên bố quy củ.',
      'Đoạn 5 kể về sắc trời dần tối, đống lửa trại bùng lên giữa quảng trường.',
      'Đoạn 6 miêu tả gió đêm lướt qua mái hiên, mọi người đều mang tâm sự riêng.',
    ];
    const rightParas = [
      '右一段讲述众人踏入古城遗址，探寻着古老秘密。',
      '右二段讲述众人穿过幽深石廊，发现着神秘刻文。',
      '右三段讲述众人停在古老祭坛，仔细地观察四周。',
      '右四段讲述众人点燃火把照明，警惕着暗处动静。',
      '右五段讲述众人打开沉重石门，迎面而来的寒风。',
      '右六段讲述众人彼此交换眼神，决定着继续前行。',
    ];
    const rightClean = Array.from(
      { length: 6 },
      (_, i) => `Bên phải đoạn ${i + 1} kể về mọi người khám phá di tích cổ thành tìm bí mật xưa.`
    );

    let leftAttempt = 0;
    const surgicalPrompts: string[] = [];
    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async (opts) => {
      const p = opts.prompt;
      const hasLeft1 = p.includes('第一段讲述清晨的薄雾');
      const hasLeft2 = p.includes('第二段描写林渊缓缓拔出');
      const hasLeft5 = p.includes('第五段讲述天色渐暗');
      const hasRight1 = p.includes('右一段讲述众人踏入');

      if (hasLeft1 && hasRight1) {
        throw new Error('OUTPUT_TRUNCATED: Chạm giới hạn MAX_TOKENS.');
      }
      if (hasLeft1 && !hasRight1) {
        leftAttempt++;
        if (leftAttempt === 1) {
          const draft = leftClean
            .map((vi, idx) =>
              idx === 1 || idx === 4
                ? `<<P${idx + 1}>> ${leftParas[idx]}`
                : `<<P${idx + 1}>> ${vi}`
            )
            .join('\n\n');
          return { text: JSON.stringify({ rawTranslation: draft, discoveredEntities: [] }), successKeyIndex: 0 };
        }
        throw new Error(`Unexpected repeat left chunk call #${leftAttempt}`);
      }
      if (hasRight1 && !hasLeft1) {
        return {
          text: JSON.stringify({
            rawTranslation: rightClean.map((vi, i) => `<<P${i + 1}>> ${vi}`).join('\n\n'),
            discoveredEntities: [],
          }),
          successKeyIndex: 0,
        };
      }
      // Batched surgical call from retryDepth === 1 (contains only paragraphs 2 & 5)
      if (!hasLeft1 && hasLeft2 && hasLeft5) {
        surgicalPrompts.push(p);
        return {
          text: JSON.stringify({
            rawTranslation: `<<P1>> ${leftClean[1]}\n\n<<P2>> ${leftClean[4]}`,
            discoveredEntities: [],
          }),
          successKeyIndex: 0,
        };
      }
      throw new Error(`Unexpected prompt: ${p.slice(0, 120)}`);
    });

    const res = await translateRawDirect({
      text: [...leftParas, ...rightParas].join('\n\n'),
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      glossary: [],
      apiKeys: ['k1'],
    });

    expect(surgicalPrompts).toHaveLength(1);
    expect(surgicalPrompts[0]).toContain('<<P1>>');
    expect(surgicalPrompts[0]).toContain('<<P2>>');
    expect(res.isPartial).toBe(false);
    expect(res.rawTranslation).toBe([...leftClean, ...rightClean].join('\n\n'));
  });
});
