/**
 * QA Critique Service (Phase 3)
 * Kiểm duyệt đối chiếu song ngữ 8 nhóm lỗi: omission, addition, repetition, terminology,
 * mistranslation, pronoun, raw_leak, other
 */

import { callGeminiDirect } from '../directGeminiClient';
import { buildQaCritiquePayload } from '../ai/prompts';
import {
  parseGeminiStructuredResponse,
  isQaCritiqueResponse,
  isQaCritiqueIssue,
  QaCritiqueResponse,
} from '../../lib/text';
import {
  DirectQaCritiqueParams,
  DirectQaCritiqueResult,
} from './types';

export async function qaCritiqueDirect(
  params: DirectQaCritiqueParams
): Promise<DirectQaCritiqueResult> {
  const {
    sourceText,
    translatedText,
    genre,
    tone,
    description,
    glossary,
    apiKeys,
    model,
    startKeyIndex = 0,
    signal,
  } = params;

  const { systemInstruction, prompt, schema } = buildQaCritiquePayload({
    sourceText,
    translatedText,
    genre,
    tone,
    description,
    glossary,
  });

  const response = await callGeminiDirect({
    apiKeys,
    model,
    prompt,
    systemInstruction,
    schema,
    temperature: 0.15,
    startKeyIndex,
    signal,
    enableProactivePacing: true,
    autoWaitForCooldown: true,
    ...(params.onWaitStatus ? { onWaitStatus: params.onWaitStatus } : {}),
    ...(params.requestBudget ? params.requestBudget.buildProviderHooks('qa') : {}),
  });

  const parsed = parseGeminiStructuredResponse<QaCritiqueResponse>(response.text, {
    validator: isQaCritiqueResponse,
    contextName: 'qaCritique',
  });
  const rawIssues = Array.isArray(parsed.issues) ? parsed.issues : [];
  const safeIssues: DirectQaCritiqueResult['issues'] = rawIssues
    .filter(isQaCritiqueIssue)
    .map((it) => ({
      type: it.type,
      severity: it.severity,
      targetText: it.targetText,
      description: (typeof it.description === 'string' && it.description.trim()
        ? it.description
        : it.message || '').trim(),
    }));

  return {
    isValid: parsed.isValid,
    issues: safeIssues,
    successKeyIndex: response.successKeyIndex,
  };
}
