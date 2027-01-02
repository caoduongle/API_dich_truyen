/**
 * Gemini Request Builder
 * Chuẩn hóa tên model, tạo endpoint URL và cấu trúc payload JSON theo quy cách Gemini API
 */

import { AVAILABLE_MODELS, DEFAULT_MODEL_ID } from '../../config/models';
import { REQUEST_EFFICIENCY_CONFIG } from '../../config/constants';
import {
  DirectGeminiRequestOptions,
  GeminiSafetySetting,
  HarmCategory,
  HarmBlockThreshold,
} from './types';

/**
 * Cấu hình an toàn tối đa cho tiểu thuyết mạng:
 * Hạ mức kiểm duyệt xuống thấp nhất để tránh chặn nhầm văn cảnh kiếm hiệp/huyền huyễn.
 */
export function getPermissiveSafetySettings(): GeminiSafetySetting[] {
  return [
    {
      category: HarmCategory.HARM_CATEGORY_HARASSMENT,
      threshold: HarmBlockThreshold.BLOCK_NONE,
    },
    {
      category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
      threshold: HarmBlockThreshold.BLOCK_NONE,
    },
    {
      category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
      threshold: HarmBlockThreshold.BLOCK_NONE,
    },
    {
      category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
      threshold: HarmBlockThreshold.BLOCK_NONE,
    },
  ];
}

export function normalizeModelName(model?: string): string {
  let modelName = (model || DEFAULT_MODEL_ID).trim();
  if (modelName.startsWith('models/')) {
    modelName = modelName.replace(/^models\//, '');
  }
  return modelName;
}

export function buildEndpointUrl(model: string): string {
  const normalized = normalizeModelName(model);
  return `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(normalized)}:generateContent`;
}

export function resolveMaxOutputTokens(model?: string, override?: number): number {
  if (typeof override === 'number' && Number.isFinite(override) && override > 0) {
    return Math.floor(override);
  }
  const normalized = normalizeModelName(model);
  const modelDef = AVAILABLE_MODELS.find((m) => m.id === normalized);
  if (
    modelDef?.outputTokenLimit &&
    modelDef.outputTokenLimit > 0 &&
    modelDef.outputTokenLimit < REQUEST_EFFICIENCY_CONFIG.DEFAULT_MAX_OUTPUT_TOKENS
  ) {
    return modelDef.outputTokenLimit;
  }
  if (modelDef?.capabilities?.thinking === true) {
    return REQUEST_EFFICIENCY_CONFIG.THINKING_MODEL_MAX_OUTPUT_TOKENS;
  }
  // Cấp giới hạn đầu ra rộng hơn cho model Gemini 2.5+ / 3.x+ chưa đăng ký trong AVAILABLE_MODELS
  // (tránh cắt cụt JSON sớm trên model thế hệ mới như gemini-3.5-flash-lite).
  if (!modelDef && /^gemini-(?:2\.5|[3-9](?:\.\d+)?)-/i.test(normalized)) {
    return REQUEST_EFFICIENCY_CONFIG.THINKING_MODEL_MAX_OUTPUT_TOKENS;
  }
  return REQUEST_EFFICIENCY_CONFIG.DEFAULT_MAX_OUTPUT_TOKENS;
}

export function buildPayload(options: DirectGeminiRequestOptions & { schema?: Record<string, any> }): Record<string, any> {
  const payload: Record<string, any> = {
    contents: [
      {
        role: 'user',
        parts: [{ text: options.prompt }],
      },
    ],
    generationConfig: {
      temperature: typeof options.temperature === 'number' ? options.temperature : 0.3,
      maxOutputTokens: resolveMaxOutputTokens(options.model, options.maxOutputTokens),
    },
    safetySettings: Array.isArray(options.safetySettings) && options.safetySettings.length > 0
      ? options.safetySettings
      : getPermissiveSafetySettings(),
  };

  if (options.systemInstruction && options.systemInstruction.trim()) {
    payload.systemInstruction = {
      parts: [{ text: options.systemInstruction.trim() }],
    };
  }

  if (options.schema) {
    payload.generationConfig.responseMimeType = 'application/json';
    payload.generationConfig.responseSchema = options.schema;
  }

  return payload;
}
