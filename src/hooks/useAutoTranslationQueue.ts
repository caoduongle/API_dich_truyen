import { useState, useCallback, useRef } from 'react';
import { StoryProject, GlossaryItem } from '../types';
import { useTranslationProcess } from './useTranslationProcess';
import { useChapterReviewQueue, ActiveQueuePhase } from './useChapterReviewQueue';
import { useGlossaryScan } from './useGlossaryScan';
import { useGlossaryApply } from './useGlossaryApply';
import { useExportFiles } from './useExportFiles';

export interface UseAutoTranslationQueueProps {
  activeProject: StoryProject;
  onUpdateProject: (updated: StoryProject) => void;
  apiKeys: string[];
  selectedModel: string;
  polishCycles: number;
  autoTranslateMode: 'resume' | 'from_scratch' | 'repolish';
  additionalInstructions: string;
  isExtractionDuringTranslationEnabled: boolean;
  
  // Scopes and ranges
  rangeEnabled: boolean;
  rangeStart: number;
  rangeEnd: number;

  applyGlossaryRangeEnabled: boolean;
  applyGlossaryRangeStart: number;
  applyGlossaryRangeEnd: number;

  scanRangeEnabled: boolean;
  scanRangeStart: number;
  scanRangeEnd: number;
  extractionLoops: number;

  // Export configs
  chaptersPerFile: number;
  exportScope: 'all' | 'translated';
  exportMode: 'web' | 'audio';
  exportRangeEnabled: boolean;
  exportRangeStart: number;
  exportRangeEnd: number;
  
  // Retry options
  skipFailedChapters: boolean;

  // Concurrency
  concurrency: number;

  enableAiQaCritique: boolean;
  enableSegmentTranslation: boolean;
  enableAutoTargetedRepair?: boolean;
  autoReviewAfterBatch?: boolean;
  autoReviewMaxRounds?: number;
}

export interface LogEntry {
  timestamp: string;
  type: 'info' | 'warn' | 'success' | 'error' | 'gemini';
  message: string;
}

export function useAutoTranslationQueue(props: UseAutoTranslationQueueProps) {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [autoDiscoveredBatch, setAutoDiscoveredBatch] = useState<GlossaryItem[]>([]);
  const currentApiKeyIndexRef = useRef<number>(0);
  const activeQueuePhaseRef = useRef<ActiveQueuePhase>('idle');

  const addLog = useCallback((message: string, type: LogEntry['type'] = 'info') => {
    const time = new Date().toLocaleTimeString('vi-VN');
    setLogs((prev) => [...prev, { timestamp: time, type, message }]);
  }, []);

  const chapterReview = useChapterReviewQueue({
    activeProject: props.activeProject,
    onUpdateProject: props.onUpdateProject,
    apiKeys: props.apiKeys,
    selectedModel: props.selectedModel,
    enableAiQaCritique: props.enableAiQaCritique,
    autoReviewMaxRounds: props.autoReviewMaxRounds,
    activeQueuePhaseRef,
    currentApiKeyIndexRef,
    addLog,
  });

  const translation = useTranslationProcess({
    ...props,
    activeQueuePhaseRef,
    onRunPostBatchAutoReview: chapterReview.handleAutoReviewAndRepair,
    currentApiKeyIndexRef,
    addLog,
    setAutoDiscoveredBatch,
    setLogs,
  });

  const glossaryScan = useGlossaryScan({
    ...props,
    currentApiKeyIndexRef,
    addLog,
    setAutoDiscoveredBatch,
  });

  const glossaryApply = useGlossaryApply({
    ...props,
    addLog,
  });

  const exportFiles = useExportFiles({
    ...props,
    addLog,
  });

  return {
    ...translation,
    ...chapterReview,
    ...glossaryScan,
    ...glossaryApply,
    ...exportFiles,
    logs,
    setLogs,
    autoDiscoveredBatch,
  };
}
