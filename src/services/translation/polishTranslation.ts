/**
 * Polish Translation Service (Phase 2)
 * Chuốt mịn văn phong, trau chuốt câu từ dựa trên ngữ cảnh bản dịch thô và nguyên tác
 */

import { callGeminiDirect } from '../directGeminiClient';
import { buildPolishTranslationPayload } from '../ai/prompts';
import {
  parseGeminiStructuredResponseWithState,
  isPolishTranslationResponse,
  PolishTranslationResponse,
  ensureChapterTitlePreserved,
  stripDuplicatedContinuityOverlap,
  validateTranslationOutput,
  validatePolishIntegrity,
  validateParagraphParity,
  countParagraphs,
  getPolishStrategyForRound,
  DiscoveredEntity,
  validateDiscoveredEntity,
} from '../../lib/text';
import { validateAndSnapBackEntities } from '../../lib/sinoNormalize';
import { ensureChapterNumberMatchesSource } from '../../lib/chapterTitle';
import {
  DirectPolishTranslationParams,
  DirectPolishTranslationResult,
  TranslationFailureCause,
} from './types';
import {
  classifyTranslationOutcome,
  createLinkedAbortScope,
  isNonSplittableInfrastructureError,
} from './translationValidation';
import { RATE_LIMIT_RECOVERY_CONFIG, REQUEST_EFFICIENCY_CONFIG } from '../../config/constants';
import {
  computePreSplitPartCount,
  isChapterBudgetExhaustedError,
} from './requestBudget';
import {
  normalizeTranslatedPunctuation,
  realignParagraphStructure,
  splitParagraphsPreservingOrder,
  validateStrictStructureParity,
} from './structureParity';
import {
  assertSourceSplitCoverage,
  detectCrossBlockDuplicationInMergedText,
  detectCrossChunkOverwrite,
} from './chunkMergeIntegrity';
import {
  encodeAnchoredParagraphs,
  parseAnchoredParagraphs,
  stripParagraphAnchors,
} from './paragraphAnchor';
import { splitBilingualAdaptively } from './bilingualSplit';
import { mapWithConcurrencyLimit } from '../../lib/concurrency';
import {
  createEmptyTelemetry,
  mergeBranchTelemetry,
  recordSplitEvent,
} from './telemetry';

function buildContinuityTail(text: string | undefined, maxChars: number): string {
  if (!text || !text.trim()) return '';
  const tail = text
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(-2)
    .join('\n\n');
  return tail.length > maxChars ? tail.slice(-maxChars) : tail;
}

async function reconcileAndVerifyMergedPolishChunks(options: {
  chunks: Array<{ sourceText: string; rawText: string }>;
  polishedChunks: string[];
  params: DirectPolishTranslationParams;
  lastSuccessKey: number;
  anyPartial: boolean;
  getRemainingDeadlineMs: () => number | undefined;
}): Promise<{
  resolvedChunks: string[];
  lastSuccessKey: number;
  isPartial: boolean;
  discoveredEntities: DiscoveredEntity[];
}> {
  const { chunks, params, getRemainingDeadlineMs } = options;
  const resolvedChunks = [...options.polishedChunks];
  const sourceChunks = chunks.map((c) => c.sourceText);
  let keyIdx = options.lastSuccessKey;
  let partialFlag = options.anyPartial;
  const extraEntities: DiscoveredEntity[] = [];

  let check = detectCrossChunkOverwrite({
    sourceChunks,
    outputChunks: resolvedChunks,
    glossary: params.glossary,
  });

  if (check.hasOverwrite && !params.signal?.aborted) {
    const candidates = check.anomalies[0].suspectIndices;
    let callsUsed = 0;
    let recovered = false;

    for (const slotIdx of candidates) {
      if (callsUsed >= 2 || params.signal?.aborted) break;
      if (params.requestBudget && !params.requestBudget.canSpend(1)) {
        partialFlag = true;
        break;
      }
      const remMs = getRemainingDeadlineMs();
      if (typeof remMs === 'number' && remMs <= 150) break;

      callsUsed++;
      try {
        const retryRes = await callPolishDirectCore(
          {
            ...params,
            sourceText: chunks[slotIdx].sourceText,
            rawTranslation: chunks[slotIdx].rawText,
            glossary: [...(params.glossary || [])],
            startKeyIndex: keyIdx,
            isRetry: true,
            continuity: undefined,
            cumulativeTimeoutMs: remMs,
          },
          'chunk_overwrite'
        );
        const candidateChunks = [...resolvedChunks];
        candidateChunks[slotIdx] = retryRes.polishedTranslation;
        const nextCheck = detectCrossChunkOverwrite({
          sourceChunks,
          outputChunks: candidateChunks,
          glossary: params.glossary,
        });
        if (nextCheck.anomalies.length < check.anomalies.length) {
          resolvedChunks[slotIdx] = retryRes.polishedTranslation;
          keyIdx = retryRes.successKeyIndex ?? keyIdx;
          if (retryRes.discoveredEntities?.length) {
            extraEntities.push(...retryRes.discoveredEntities);
          }
          check = nextCheck;
        }
      } catch (retryErr: unknown) {
        if (isChapterBudgetExhaustedError(retryErr)) {
          partialFlag = true;
          break;
        }
        if (isNonSplittableInfrastructureError(retryErr)) {
          throw retryErr;
        }
      }

      if (!check.hasOverwrite) {
        recovered = true;
        break;
      }
    }

    if (!recovered && check.hasOverwrite) {
      // Hoàn tác an toàn từng nhánh bị ghi đè về rawText sạch; bảo toàn nguyên vẹn các nhánh anh em
      for (let guard = 0; guard < chunks.length && check.hasOverwrite; guard++) {
        const revertIdx = check.anomalies[0].suspectIndices.find(
          (idx) => resolvedChunks[idx] !== chunks[idx].rawText
        );
        if (revertIdx === undefined) {
          break;
        }
        resolvedChunks[revertIdx] = chunks[revertIdx].rawText;
        partialFlag = true;
        check = detectCrossChunkOverwrite({
          sourceChunks,
          outputChunks: resolvedChunks,
          glossary: params.glossary,
        });
      }
    }
  }

  return {
    resolvedChunks,
    lastSuccessKey: keyIdx,
    isPartial: partialFlag,
    discoveredEntities: extraEntities,
  };
}

/**
 * Gọi Gemini API đơn lẻ cho 1 khối văn bản chuốt văn
 */
export async function callPolishDirectCore(
  params: DirectPolishTranslationParams,
  callerRecoveryCause?: TranslationFailureCause
): Promise<DirectPolishTranslationResult> {
  const {
    sourceText,
    rawTranslation,
    genre,
    tone,
    glossary,
    additionalInstructions,
    apiKeys,
    model,
    startKeyIndex = 0,
    description,
    isExtractionEnabled = true,
    signal,
    roundIndex = 1,
    totalRounds = 1,
    temperature,
  } = params;

  if (!rawTranslation || !rawTranslation.trim()) {
    throw new Error('Bản dịch thô không được để trống khi chuốt văn phong.');
  }

  const effectiveTemperature = typeof temperature === 'number'
    ? temperature
    : (params.roundIndex !== undefined
        ? getPolishStrategyForRound(roundIndex, totalRounds).temperature
        : 0.3);

  const rawAnchorEncoding = encodeAnchoredParagraphs(rawTranslation);
  const shouldUseAnchors = params.useParagraphAnchors !== false && rawAnchorEncoding.expectedCount >= 2;

  const { systemInstruction, prompt, schema } = buildPolishTranslationPayload({
    sourceText,
    rawTranslation,
    genre,
    tone,
    glossary,
    description,
    additionalInstructions,
    isExtractionEnabled,
    roundIndex,
    totalRounds,
    useParagraphAnchors: shouldUseAnchors,
    complianceIssuesToFix: params.complianceIssuesToFix,
    ...(params.continuity ? { continuity: params.continuity } : {}),
  });

  const response = await callGeminiDirect({
    apiKeys,
    model,
    prompt,
    systemInstruction,
    schema,
    temperature: effectiveTemperature,
    startKeyIndex,
    signal,
    enableProactivePacing: true,
    autoWaitForCooldown: true,
    ...(params.onWaitStatus ? { onWaitStatus: params.onWaitStatus } : {}),
    ...(params.requestBudget
      ? params.requestBudget.buildProviderHooks('polish', callerRecoveryCause)
      : {}),
  });

  const parseResult = parseGeminiStructuredResponseWithState<PolishTranslationResponse>(response.text, {
    validator: isPolishTranslationResponse,
    contextName: 'polishTranslation',
  });

  if (parseResult.state === 'SCHEMA_INVALID') {
    throw new Error('Dữ liệu JSON từ AI trong ngữ cảnh [polishTranslation] không thỏa mãn cấu trúc yêu cầu.');
  }

  let finalPolishedTranslation = '';
  let discoveredEntitiesRaw: unknown[] = [];

  if (parseResult.state === 'VALID' && parseResult.data) {
    const parsed = parseResult.data;
    finalPolishedTranslation = parsed.polishedTranslation || '';

    if (!finalPolishedTranslation || finalPolishedTranslation.trim() === '') {
      const altKey = parsed.translation || parsed.text || parsed.vietnamese || parsed.output || parsed.polished_translation;
      if (altKey && altKey.trim() !== '') {
        finalPolishedTranslation = altKey;
      }
    }

    if (isExtractionEnabled && Array.isArray(parsed.discoveredEntities)) {
      discoveredEntitiesRaw = parsed.discoveredEntities;
    }
  } else if (parseResult.state === 'PARSE_FAILED') {
    const trimmedText = (response.text || '').trim();
    if (
      trimmedText.length > 30 &&
      !trimmedText.startsWith('{') &&
      !trimmedText.startsWith('[') &&
      !trimmedText.includes('"polishedTranslation"') &&
      !trimmedText.includes('"translation"')
    ) {
      finalPolishedTranslation = response.text;
    } else {
      throw new Error('Không thể phân tích dữ liệu JSON trả về từ AI trong ngữ cảnh [polishTranslation].');
    }
  }

  // Giải mã & gỡ sạch thẻ neo <<Pk>> trước khi kiểm tra tiêu đề và cấu trúc 1-1
  const parsedPolishAnchor = parseAnchoredParagraphs(finalPolishedTranslation, rawAnchorEncoding.expectedCount);
  if (parsedPolishAnchor.usedAnchors) {
    const maxPolishSnapBack = Math.min(12, Math.max(3, Math.floor(rawAnchorEncoding.expectedCount * 0.12)));
    if (parsedPolishAnchor.missingIndices.length === 0 && parsedPolishAnchor.paragraphs.length > 0) {
      finalPolishedTranslation = parsedPolishAnchor.paragraphs.join('\n\n');
    } else if (
      parsedPolishAnchor.missingIndices.length >= 1 &&
      parsedPolishAnchor.missingIndices.length <= maxPolishSnapBack &&
      rawAnchorEncoding.expectedCount > 0 &&
      parsedPolishAnchor.missingIndices.length / rawAnchorEncoding.expectedCount <= 0.25
    ) {
      // Bù tất định tối đa 1-3 đoạn bị AI quên thẻ neo bằng chính đoạn lượt trước để giữ cấu trúc 1-1 (0 API call)
      finalPolishedTranslation = rawAnchorEncoding.sourceParagraphs
        .map((prevPara, idx) => parsedPolishAnchor.paragraphsByIndex[idx] || prevPara)
        .join('\n\n');
    } else {
      finalPolishedTranslation = stripParagraphAnchors(finalPolishedTranslation);
    }
  } else {
    finalPolishedTranslation = stripParagraphAnchors(finalPolishedTranslation);
  }

  finalPolishedTranslation = stripDuplicatedContinuityOverlap(
    finalPolishedTranslation,
    params.continuity?.previousTranslationTail
  );
  finalPolishedTranslation = ensureChapterTitlePreserved(rawTranslation, finalPolishedTranslation);
  finalPolishedTranslation = ensureChapterNumberMatchesSource(
    sourceText || rawTranslation,
    finalPolishedTranslation
  );
  finalPolishedTranslation = normalizeTranslatedPunctuation(finalPolishedTranslation);
  const alignRef =
    countParagraphs(sourceText) === countParagraphs(rawTranslation)
      ? (sourceText || rawTranslation)
      : rawTranslation;
  finalPolishedTranslation = realignParagraphStructure(alignRef, finalPolishedTranslation);
  validateTranslationOutput(finalPolishedTranslation);
  const rawCountForIntegrity = countParagraphs(rawTranslation);
  const polishedCountForIntegrity = countParagraphs(finalPolishedTranslation);
  const contextualMinRatio =
    rawCountForIntegrity >= 3 && rawCountForIntegrity === polishedCountForIntegrity
      ? 0.72
      : 0.80;
  validatePolishIntegrity(rawTranslation, finalPolishedTranslation, 300, contextualMinRatio);
  validateParagraphParity(sourceText, finalPolishedTranslation);
  if (!params.isRetry) {
    validateStrictStructureParity(sourceText, finalPolishedTranslation, {
      referenceRawText: rawTranslation,
    });
  }

  // Phát hiện lặp nguyên khối bất thường ngay cả ở nhánh đệ quy (isRetry: true) (Feature 184)
  const dupAnomalies = detectCrossBlockDuplicationInMergedText(
    sourceText || rawTranslation,
    finalPolishedTranslation,
    glossary
  );
  if (dupAnomalies.length > 0) {
    const rawDupPairs = new Set(
      detectCrossBlockDuplicationInMergedText(
        sourceText || rawTranslation,
        rawTranslation,
        glossary
      ).map((a) => `${a.firstParagraphIndex}:${a.secondParagraphIndex}`)
    );
    const newDupAnomalies = dupAnomalies.filter(
      (a) => !rawDupPairs.has(`${a.firstParagraphIndex}:${a.secondParagraphIndex}`)
    );

    if (newDupAnomalies.length > 0) {
      const polishedParas = splitParagraphsPreservingOrder(finalPolishedTranslation);
      const canAttemptSnapBack =
        polishedParas.length === rawAnchorEncoding.expectedCount &&
        rawAnchorEncoding.sourceParagraphs.length === polishedParas.length;

      if (canAttemptSnapBack) {
        const snappedParas = [...polishedParas];
        let replacedAny = false;
        for (const anomaly of newDupAnomalies) {
          const suspectIdx = anomaly.primarySuspectParagraphIndex;
          const rawCandidate = rawAnchorEncoding.sourceParagraphs[suspectIdx];
          if (rawCandidate && rawCandidate.trim().length > 0 && rawCandidate !== snappedParas[suspectIdx]) {
            snappedParas[suspectIdx] = rawCandidate;
            replacedAny = true;
          }
        }
        if (replacedAny) {
          const snappedText = snappedParas.join('\n\n');
          const remainingDups = detectCrossBlockDuplicationInMergedText(
            sourceText || rawTranslation,
            snappedText,
            glossary
          ).filter((a) => !rawDupPairs.has(`${a.firstParagraphIndex}:${a.secondParagraphIndex}`));
          if (remainingDups.length === 0) {
            finalPolishedTranslation = snappedText;
          } else {
            throw new Error(
              `CHUNK_OVERWRITE_DETECTED: Phát hiện ${remainingDups.length} cặp đoạn bị lặp nguyên khối bất thường trong bản chuốt văn.`
            );
          }
        } else {
          throw new Error(
            `CHUNK_OVERWRITE_DETECTED: Phát hiện ${newDupAnomalies.length} cặp đoạn bị lặp nguyên khối bất thường trong bản chuốt văn.`
          );
        }
      } else {
        throw new Error(
          `CHUNK_OVERWRITE_DETECTED: Phát hiện ${newDupAnomalies.length} cặp đoạn bị lặp nguyên khối bất thường trong bản chuốt văn.`
        );
      }
    }
  }

  const discoveredEntities = isExtractionEnabled && Array.isArray(discoveredEntitiesRaw)
    ? validateAndSnapBackEntities(discoveredEntitiesRaw, sourceText)
        .map((ent) => validateDiscoveredEntity(ent))
        .filter((ent): ent is DiscoveredEntity => ent !== null)
    : [];

  return {
    polishedTranslation: stripParagraphAnchors(finalPolishedTranslation),
    discoveredEntities,
    successKeyIndex: response.successKeyIndex,
    isPartial: false,
    telemetry: createEmptyTelemetry(),
  };
}

/**
 * Chuốt văn phong phân đoạn thích ứng đệ quy (Divide & Conquer) khi gặp phản hồi rỗng, bộ lọc an toàn, cắt cụt hoặc lệch cấu trúc
 */
export async function polishWithContentSplitDirect(
  params: DirectPolishTranslationParams,
  depth = 0,
  isPreSplit = false,
  recoveryCause?: TranslationFailureCause
): Promise<DirectPolishTranslationResult> {
  const { sourceText, rawTranslation, apiKeys, startKeyIndex = 0 } = params;

  if (params.signal?.aborted) {
    const abortErr = new Error('Quá trình chuốt văn đã bị hủy bởi người dùng.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  const callStartTime = Date.now();
  let accumulatedWaitMs = 0;
  const wrappedOnWaitStatus: DirectPolishTranslationParams['onWaitStatus'] = (info) => {
    if (typeof info.waitMs === 'number' && info.waitMs > 0) {
      accumulatedWaitMs += info.waitMs;
    }
    params.onWaitStatus?.(info);
  };
  const paramsWithWaitTracking: DirectPolishTranslationParams = {
    ...params,
    onWaitStatus: wrappedOnWaitStatus,
  };
  const getActiveElapsedMs = () => Math.max(0, Date.now() - callStartTime - accumulatedWaitMs);

  // Tiền phân đoạn (Pre-split) theo cả ngưỡng token lẫn mật độ số đoạn (Feature 185 & 187)
  const polishSplitPlan =
    depth === 0 && !isPreSplit
      ? computePreSplitPartCount({
          sourceText,
          rawText: rawTranslation,
          model: params.model,
          stage: 'polish',
          maxBudgetAllowed: params.requestBudget
            ? params.requestBudget.getSnapshot().remainingRequests
            : undefined,
        })
      : { parts: 1, drivenByParagraphs: false };
  if (depth === 0 && !isPreSplit && polishSplitPlan.parts > 1) {
    const bilingualChunks = splitBilingualAdaptively(sourceText, rawTranslation, polishSplitPlan.parts);

    if (bilingualChunks.length > 1) {
      assertSourceSplitCoverage(
        sourceText,
        bilingualChunks.map((c) => c.sourceText),
        'polish-pre-split-source'
      );
      assertSourceSplitCoverage(
        rawTranslation,
        bilingualChunks.map((c) => c.rawText),
        'polish-pre-split-raw'
      );
      const polishedChunks: string[] = [];
      let currentKeyIdx = startKeyIndex;
      const discoveredEntitiesAll: DiscoveredEntity[] = [];
      let anyPartial = false;
      let preSplitTelemetry = createEmptyTelemetry();

      for (let i = 0; i < bilingualChunks.length; i++) {
        if (params.signal?.aborted) {
          const abortErr = new Error('Quá trình chuốt văn đã bị hủy bởi người dùng.');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        const chunk = bilingualChunks[i];
        const staggeredKey = Array.isArray(apiKeys) && apiKeys.length > 0
          ? (currentKeyIdx + i) % apiKeys.length
          : currentKeyIdx;

        const chunkContinuity =
          i > 0
            ? {
                previousSourceTail: buildContinuityTail(bilingualChunks[i - 1].sourceText, 350),
                previousTranslationTail: buildContinuityTail(polishedChunks[polishedChunks.length - 1], 500),
                sourceKind: 'previous-chunk' as const,
              }
            : params.continuity;

        const res = await polishWithContentSplitDirect(
          {
            ...paramsWithWaitTracking,
            glossary: [...(paramsWithWaitTracking.glossary || [])],
            concurrencyLimit: RATE_LIMIT_RECOVERY_CONFIG.DEFAULT_RESCUE_SPLIT_CONCURRENCY,
            sourceText: chunk.sourceText,
            rawTranslation: chunk.rawText,
            startKeyIndex: staggeredKey,
            ...(chunkContinuity ? { continuity: chunkContinuity } : { continuity: undefined }),
          },
          0,
          true
        );

        polishedChunks.push(res.polishedTranslation);
        currentKeyIdx = res.successKeyIndex ?? staggeredKey;
        if (res.isPartial) anyPartial = true;
        if (Array.isArray(res.discoveredEntities)) {
          discoveredEntitiesAll.push(...res.discoveredEntities);
        }
        preSplitTelemetry = mergeBranchTelemetry(preSplitTelemetry, res.telemetry);
      }

      const reconciled = await reconcileAndVerifyMergedPolishChunks({
        chunks: bilingualChunks,
        polishedChunks,
        params: paramsWithWaitTracking,
        lastSuccessKey: currentKeyIdx,
        anyPartial,
        getRemainingDeadlineMs: () =>
          typeof params.cumulativeTimeoutMs === 'number'
            ? Math.max(0, params.cumulativeTimeoutMs - getActiveElapsedMs())
            : undefined,
      });

      const combined = reconciled.resolvedChunks.map((c) => c.trim()).filter(Boolean).join('\n\n').trim();
      const formatted = ensureChapterNumberMatchesSource(
        sourceText || rawTranslation,
        ensureChapterTitlePreserved(rawTranslation, combined)
      );
      preSplitTelemetry.executionDurationMs = Date.now() - callStartTime;

      const anyBudgetExhausted =
        Boolean(params.requestBudget?.isExhausted()) ||
        polishedChunks.length < bilingualChunks.length;
      return {
        polishedTranslation: stripParagraphAnchors(formatted),
        discoveredEntities: [...discoveredEntitiesAll, ...reconciled.discoveredEntities],
        successKeyIndex: reconciled.lastSuccessKey,
        isPartial: reconciled.isPartial,
        ...(anyBudgetExhausted ? { budgetExhausted: true } : {}),
        telemetry: preSplitTelemetry,
      };
    }
  }

  // Feature 185: Chặn gửi lại nội dung bị chặn hoặc khi cạn ngân sách request
  if (
    params.requestBudget?.hasRejectedContent(sourceText || rawTranslation) ||
    (params.requestBudget && !params.requestBudget.canSpend(1))
  ) {
    const isBudgetOut = Boolean(params.requestBudget?.isExhausted());
    return {
      polishedTranslation: ensureChapterNumberMatchesSource(
        sourceText || rawTranslation,
        rawTranslation
      ),
      discoveredEntities: [],
      successKeyIndex: startKeyIndex,
      isPartial: true,
      ...(isBudgetOut ? { budgetExhausted: true } : {}),
      telemetry: recordSplitEvent(createEmptyTelemetry(), {
        isFallback: true,
        failedKey: isBudgetOut ? `polish-budget-${depth}` : `polish-rejected-dup-${depth}`,
      }),
    };
  }

  try {
    const coreResult = await callPolishDirectCore(paramsWithWaitTracking, recoveryCause);
    return {
      ...coreResult,
      isPartial: false,
      telemetry: {
        ...createEmptyTelemetry(),
        executionDurationMs: Date.now() - callStartTime,
      },
    };
  } catch (error: any) {
    if (isChapterBudgetExhaustedError(error)) {
      return {
        polishedTranslation: ensureChapterNumberMatchesSource(
          sourceText || rawTranslation,
          rawTranslation
        ),
        discoveredEntities: [],
        successKeyIndex: startKeyIndex,
        isPartial: true,
        budgetExhausted: true,
        telemetry: recordSplitEvent(createEmptyTelemetry(), {
          isFallback: true,
          failedKey: `polish-budget-caught-${depth}`,
        }),
      };
    }

    const outcome = classifyTranslationOutcome(error);
    if (outcome.isContentBlocked) {
      params.requestBudget?.markContentRejected(sourceText || rawTranslation);
    }
    if (
      outcome.reason === 'RECITATION_BLOCKED' ||
      (outcome.isContentBlocked &&
        depth >= REQUEST_EFFICIENCY_CONFIG.CONTENT_BLOCKED_MAX_SPLIT_DEPTH) ||
      (params.requestBudget && !params.requestBudget.canSpend(1))
    ) {
      const isBudgetOut = Boolean(params.requestBudget?.isExhausted());
      return {
        polishedTranslation: ensureChapterNumberMatchesSource(
          sourceText || rawTranslation,
          rawTranslation
        ),
        discoveredEntities: [],
        successKeyIndex: startKeyIndex,
        isPartial: true,
        ...(isBudgetOut ? { budgetExhausted: true } : {}),
        telemetry: recordSplitEvent(createEmptyTelemetry(), {
          isFallback: true,
          failedKey: `polish-capped-${depth}`,
        }),
      };
    }
    if (!outcome.canSplitRetry || params.signal?.aborted || isNonSplittableInfrastructureError(error)) {
      throw error;
    }

    const effectiveMaxDepth = Math.min(4, Math.max(1, params.maxDepth ?? 3));

    if (depth >= effectiveMaxDepth) {
      const terminalTelemetry = recordSplitEvent(createEmptyTelemetry(), {
        isFallback: true,
        failedKey: `polish-terminal-${depth}`,
      });
      terminalTelemetry.executionDurationMs = Date.now() - callStartTime;

      return {
        polishedTranslation: ensureChapterNumberMatchesSource(
          sourceText || rawTranslation,
          rawTranslation
        ),
        discoveredEntities: [],
        successKeyIndex: startKeyIndex,
        isPartial: true,
        telemetry: terminalTelemetry,
      };
    }

    const partsCount = 2;
    const chunks = splitBilingualAdaptively(sourceText, rawTranslation, partsCount);
    assertSourceSplitCoverage(
      sourceText,
      chunks.map((c) => c.sourceText),
      'polish-rescue-split-source'
    );
    assertSourceSplitCoverage(
      rawTranslation,
      chunks.map((c) => c.rawText),
      'polish-rescue-split-raw'
    );

    if (chunks.length <= 1) {
      const fallbackTel = recordSplitEvent(createEmptyTelemetry(), {
        isFallback: true,
        failedKey: `polish-nosplit-${depth}`,
      });
      fallbackTel.executionDurationMs = Date.now() - callStartTime;

      return {
        polishedTranslation: ensureChapterNumberMatchesSource(
          sourceText || rawTranslation,
          rawTranslation
        ),
        discoveredEntities: [],
        successKeyIndex: startKeyIndex,
        isPartial: true,
        telemetry: fallbackTel,
      };
    }

    params.onSplitRetry?.({
      stage: 'polish',
      depth,
      partsCount: chunks.length,
      reason: outcome.isContentBlocked ? 'CONTENT_BLOCKED' : (error?.message || 'POLISH_TRUNCATION_DETECTED'),
      tier: 'split',
    });

    const splitScope = createLinkedAbortScope(params.signal);
    const splitConcurrency =
      depth === 0
        ? (params.concurrencyLimit ?? RATE_LIMIT_RECOVERY_CONFIG.DEFAULT_RESCUE_SPLIT_CONCURRENCY)
        : RATE_LIMIT_RECOVERY_CONFIG.DEFAULT_RESCUE_SPLIT_CONCURRENCY;
    let firstFatalError: unknown = null;

    let results: DirectPolishTranslationResult[];
    try {
      results = await mapWithConcurrencyLimit(
        chunks,
        splitConcurrency,
        async (chunk, index) => {
          if (splitScope.signal.aborted) {
            const abortErr = new Error('Quá trình chuốt văn đã bị hủy bởi người dùng.');
            abortErr.name = 'AbortError';
            throw abortErr;
          }

          const elapsed = getActiveElapsedMs();
          const remainingDeadlineMs = typeof params.cumulativeTimeoutMs === 'number'
            ? Math.max(0, params.cumulativeTimeoutMs - elapsed)
            : undefined;

          const staggeredKeyIndex = outcome.isContentBlocked
            ? startKeyIndex
            : (Array.isArray(apiKeys) && apiKeys.length > 0
                ? (startKeyIndex + index) % apiKeys.length
                : startKeyIndex);

          if (typeof remainingDeadlineMs === 'number' && remainingDeadlineMs <= 100) {
            const timeoutTel = recordSplitEvent(createEmptyTelemetry(), {
              isFallback: true,
              failedKey: `polish-timeout-${depth}`,
            });
            timeoutTel.executionDurationMs = Date.now() - callStartTime;
            return {
              polishedTranslation: chunk.rawText,
              discoveredEntities: [],
              successKeyIndex: staggeredKeyIndex,
              isPartial: true,
              telemetry: timeoutTel,
            };
          }

          try {
            return await polishWithContentSplitDirect(
              {
                ...paramsWithWaitTracking,
                signal: splitScope.signal,
                glossary: [...(paramsWithWaitTracking.glossary || [])],
                concurrencyLimit: RATE_LIMIT_RECOVERY_CONFIG.DEFAULT_RESCUE_SPLIT_CONCURRENCY,
                sourceText: chunk.sourceText,
                rawTranslation: chunk.rawText,
                startKeyIndex: staggeredKeyIndex,
                isRetry: true,
                cumulativeTimeoutMs: remainingDeadlineMs,
                // Không truyền ngữ cảnh nhánh trước khi chia nhỏ phục hồi lỗi để cô lập nhánh sạch
                continuity: undefined,
              },
              depth + 1,
              true,
              outcome.failureCause
            );
          } catch (partErr: any) {
            if (isChapterBudgetExhaustedError(partErr)) {
              return {
                polishedTranslation: chunk.rawText,
                discoveredEntities: [],
                successKeyIndex: staggeredKeyIndex,
                isPartial: true,
                budgetExhausted: true,
                telemetry: recordSplitEvent(createEmptyTelemetry(), {
                  isFallback: true,
                  failedKey: `polish-chunk-budget-${depth}`,
                }),
              };
            }
            if (splitScope.signal.aborted || isNonSplittableInfrastructureError(partErr)) {
              if (!firstFatalError && (partErr as { name?: string })?.name !== 'AbortError') {
                firstFatalError = partErr;
              }
              splitScope.abort(partErr);
              throw partErr;
            }
            const partOutcome = classifyTranslationOutcome(partErr);
            if (partOutcome.canSplitRetry || partOutcome.isContentBlocked) {
              const errFallbackTel = recordSplitEvent(createEmptyTelemetry(), {
                isFallback: true,
                failedKey: `polish-chunk-err-${depth}`,
              });
              errFallbackTel.executionDurationMs = Date.now() - callStartTime;
              return {
                polishedTranslation: chunk.rawText,
                discoveredEntities: [],
                successKeyIndex: staggeredKeyIndex,
                isPartial: true,
                telemetry: errFallbackTel,
              };
            }
            throw partErr;
          }
        }
      );
    } catch (splitErr) {
      throw firstFatalError ?? splitErr;
    } finally {
      splitScope.dispose();
    }

    const hasPartial = results.some((r) => r.isPartial);
    const hasBudgetExhausted =
      results.some((r) => r.budgetExhausted) || Boolean(params.requestBudget?.isExhausted());
    const polishedChunks = results.map((r) => r.polishedTranslation);
    const combinedEntities = results.flatMap((r) => r.discoveredEntities || []);
    const lastSuccessKey = results.findLast((r) => !r.isPartial)?.successKeyIndex ?? results[results.length - 1].successKeyIndex;

    const reconciled = await reconcileAndVerifyMergedPolishChunks({
      chunks,
      polishedChunks,
      params: paramsWithWaitTracking,
      lastSuccessKey,
      anyPartial: hasPartial,
      getRemainingDeadlineMs: () =>
        typeof params.cumulativeTimeoutMs === 'number'
          ? Math.max(0, params.cumulativeTimeoutMs - getActiveElapsedMs())
          : undefined,
    });

    const combinedPolished = reconciled.resolvedChunks.map((c) => c.trim()).filter(Boolean).join('\n\n').trim();
    const formattedPolished = ensureChapterNumberMatchesSource(
      sourceText || rawTranslation,
      ensureChapterTitlePreserved(rawTranslation, combinedPolished)
    );

    let accumulatedTelemetry = createEmptyTelemetry();
    accumulatedTelemetry = recordSplitEvent(accumulatedTelemetry, {
      failedKey: `polish-depth-${depth}`,
    });
    for (const res of results) {
      accumulatedTelemetry = mergeBranchTelemetry(accumulatedTelemetry, res.telemetry);
    }
    accumulatedTelemetry.executionDurationMs = Date.now() - callStartTime;

    return {
      polishedTranslation: stripParagraphAnchors(formattedPolished),
      discoveredEntities: [...combinedEntities, ...reconciled.discoveredEntities],
      successKeyIndex: reconciled.lastSuccessKey,
      isPartial: reconciled.isPartial,
      ...(hasBudgetExhausted ? { budgetExhausted: true } : {}),
      telemetry: accumulatedTelemetry,
    };
  }
}

/**
 * Thực thi chuốt văn phong Giai đoạn 2 trực tiếp từ trình duyệt
 */
export async function polishTranslationDirect(
  params: DirectPolishTranslationParams
): Promise<DirectPolishTranslationResult> {
  return polishWithContentSplitDirect(params, 0);
}
