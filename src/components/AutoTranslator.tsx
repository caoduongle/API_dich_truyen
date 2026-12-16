import { useState, useEffect, useCallback } from 'react';
import { StoryProject, Chapter } from '../types';
import { OpenInTranslatorOptions } from '../types/audit';
import { ClipboardList, Cpu } from 'lucide-react';
import { getChapterFromDB } from '../services/db';
import { useRangeState } from '../hooks/useRangeState';
import { LogEntry } from '../hooks/useAutoTranslationQueue';
import { useZuminovelPublish } from '../hooks/useZuminovelPublish';

// Hooks
import { useAutoTranslationQueue } from '../hooks/useAutoTranslationQueue';

// Sub-components
import { TranslationConfigPanel } from './auto-translator/TranslationConfigPanel';
import { ChapterDefectSummaryPanel } from './auto-translator/ChapterDefectSummaryPanel';
import { ReviewQueueModal } from './auto-translator/ReviewQueueModal';
import { ApplyGlossaryPanel } from './auto-translator/ApplyGlossaryPanel';
import { BulkScanConfigPanel } from './auto-translator/BulkScanConfigPanel';
import { ExportFilesPanel } from './auto-translator/ExportFilesPanel';
import { ZuminovelPublishPanel } from './auto-translator/ZuminovelPublishPanel';
import { QueueStatusPanel } from './auto-translator/QueueStatusPanel';
import { DiscoveredTermsPanel } from './auto-translator/DiscoveredTermsPanel';
import { DiffModal } from './auto-translator/DiffModal';
import { Badge } from './ui/Badge';
import { Modal } from './ui/Modal';
import { EmptyState } from './ui/EmptyState';
import { Button } from './ui/Button';

// Existing sub-components
import { TerminalConsole } from './auto-translator/TerminalConsole';
import { DriveProgressWidget } from './auto-translator/DriveProgressWidget';
import { GlossaryScanWidget } from './auto-translator/GlossaryScanWidget';

interface AutoTranslatorProps {
  activeProject: StoryProject;
  onUpdateProject: (updated: StoryProject) => void;
  apiKeys: string[];
  selectedModel: string;
  onProcessingChange?: (processing: boolean) => void;
  enableAiQaCritique: boolean;
  enableSegmentTranslation: boolean;
  enableAutoTargetedRepair?: boolean;
  autoReviewAfterBatch?: boolean;
  autoReviewMaxRounds?: number;
  onOpenInTranslator?: (chapterId: string, options?: OpenInTranslatorOptions) => void;
}

export default function AutoTranslator({
  activeProject,
  onUpdateProject,
  apiKeys,
  selectedModel,
  onProcessingChange,
  enableAiQaCritique,
  enableSegmentTranslation,
  enableAutoTargetedRepair = false,
  autoReviewAfterBatch = true,
  autoReviewMaxRounds = 2,
  onOpenInTranslator,
}: AutoTranslatorProps) {
  const totalChapters = activeProject.chapters.length || 0;

  // Local configs
  const [polishCycles, setPolishCycles] = useState<number>(1);
  const [autoTranslateMode, setAutoTranslateMode] = useState<'resume' | 'from_scratch' | 'repolish'>('resume');
  const [additionalInstructions, setAdditionalInstructions] = useState<string>(activeProject.additionalInstructions || '');
  const [isExtractionDuringTranslationEnabled, setIsExtractionDuringTranslationEnabled] = useState<boolean>(true);
  const [skipFailedChapters, setSkipFailedChapters] = useState<boolean>(true);
  const [concurrency, setConcurrency] = useState<number>(1);

  // Sync additionalInstructions setting from activeProject if available
  useEffect(() => {
    setAdditionalInstructions(activeProject.additionalInstructions || '');
  }, [activeProject.id, activeProject.additionalInstructions]);

  const handleAdditionalInstructionsChange = useCallback(
    (newVal: string) => {
      setAdditionalInstructions(newVal);
      if (activeProject.additionalInstructions !== newVal) {
        onUpdateProject({
          ...activeProject,
          additionalInstructions: newVal,
        });
      }
    },
    [activeProject, onUpdateProject]
  );

  // Sync skipFailedChapters setting from translationQueueState if available
  useEffect(() => {
    if (activeProject.translationQueueState?.skipFailedChapters !== undefined) {
      setSkipFailedChapters(activeProject.translationQueueState.skipFailedChapters);
    }
  }, [activeProject.id, activeProject.translationQueueState?.skipFailedChapters]);

  // Range selections using custom useRangeState hook
  const translationRange = useRangeState(totalChapters);
  const applyGlossaryRange = useRangeState(totalChapters);
  const scanRange = useRangeState(totalChapters);
  const exportRange = useRangeState(totalChapters);
  const publishRange = useRangeState(totalChapters);
  const [extractionLoops, setExtractionLoops] = useState<number>(1);

  // Export configs
  const [chaptersPerFile, setChaptersPerFile] = useState<number>(10);
  const [exportScope, setExportScope] = useState<'all' | 'translated'>('translated');
  const [exportMode, setExportMode] = useState<'web' | 'audio'>('web');

  // Modal and Widget visibility (UI states)
  const [isDiffModalOpen, setIsDiffModalOpen] = useState<boolean>(false);
  const [diffModalChapterIndex, setDiffModalChapterIndex] = useState<number>(0);
  const [isDriveWidgetVisible, setIsDriveWidgetVisible] = useState<boolean>(false);
  const [isDriveWidgetMinimized, setIsDriveWidgetMinimized] = useState<boolean>(false);
  const [isScanWidgetVisible, setIsScanWidgetVisible] = useState<boolean>(false);
  const [isScanWidgetMinimized, setIsScanWidgetMinimized] = useState<boolean>(false);
  const [isReviewModalOpen, setIsReviewModalOpen] = useState<boolean>(false);

  const [fullChaptersForDiff, setFullChaptersForDiff] = useState<Chapter[]>([]);
  const [isLoadingDiffChapters, setIsLoadingDiffChapters] = useState<boolean>(false);

  useEffect(() => {
    if (isDiffModalOpen) {
      setIsLoadingDiffChapters(true);
      const loadDiffChapters = async () => {
        const metadataList = activeProject.chapters;
        const loaded: Chapter[] = [];
        for (const meta of metadataList) {
          const chap = await getChapterFromDB(meta.id);
          if (chap && chap.processedSourceText) {
            loaded.push(chap);
          }
        }
        setFullChaptersForDiff(loaded);
        setIsLoadingDiffChapters(false);
      };
      loadDiffChapters();
    } else {
      setFullChaptersForDiff([]);
      setIsLoadingDiffChapters(false);
    }
  }, [isDiffModalOpen, activeProject.chapters]);

  // Hook handles translation queues, scanning loops, file exports
  const {
    isProcessing,
    currentChapterIndex,
    chaptersQueue,
    processedCount,
    logs,
    autoDiscoveredBatch,
    estTimeStr,
    isScanningGlossary,
    scanningProgress,
    currentExtractionLoop,
    currentScanningChapterTitle,
    currentScanningChapterIndex,
    totalScanChapters,
    scanFoundCount,
    isApplyingGlossary,
    applyGlossaryResult,
    isExportingTxt,
    setLogs,
    handleToggleProcessing,
    handleStopTranslation,
    handleExportTxt,
    handleApplyGlossaryToAllChapters,
    handleResetQueue,
    handleAutoExtractGlossary,
    triggerExportDownload,
    handleRetryFailedChapters,
    handleRetryFailedGlossaryChapters,
    reviewEntries: effectiveReviewEntries,
    severeEntries: severeReviewEntries,
    localEntries: localReviewEntries,
    isAutoReviewing,
    reviewProgress,
    autoReviewError,
    handleAutoReviewAndRepair,
    handleStopAutoReview,
    handleRevalidateEntry,
  } = useAutoTranslationQueue({
    activeProject,
    onUpdateProject,
    apiKeys,
    selectedModel,
    polishCycles,
    autoTranslateMode,
    additionalInstructions,
    isExtractionDuringTranslationEnabled,
    rangeEnabled: translationRange.enabled,
    rangeStart: translationRange.start,
    rangeEnd: translationRange.end,
    applyGlossaryRangeEnabled: applyGlossaryRange.enabled,
    applyGlossaryRangeStart: applyGlossaryRange.start,
    applyGlossaryRangeEnd: applyGlossaryRange.end,
    scanRangeEnabled: scanRange.enabled,
    scanRangeStart: scanRange.start,
    scanRangeEnd: scanRange.end,
    extractionLoops,
    chaptersPerFile,
    exportScope,
    exportMode,
    exportRangeEnabled: exportRange.enabled,
    exportRangeStart: exportRange.start,
    exportRangeEnd: exportRange.end,
    skipFailedChapters,
    concurrency,
    enableAiQaCritique,
    enableSegmentTranslation,
    enableAutoTargetedRepair,
    autoReviewAfterBatch,
    autoReviewMaxRounds,
  });

  // addLog cục bộ dùng chung cho panel ZumiNovel — cùng định dạng timestamp
  // với addLog nội bộ của useAutoTranslationQueue, ghi vào cùng 1 mảng logs (setLogs).
  const addZuminovelLog = useCallback((message: string, type: LogEntry['type'] = 'info') => {
    const time = new Date().toLocaleTimeString('vi-VN');
    setLogs((prev) => [...prev, { timestamp: time, type, message }]);
  }, [setLogs]);

  const zuminovel = useZuminovelPublish({
    activeProject,
    onUpdateProject,
    addLog: addZuminovelLog,
  });

  const handleExportModeChange = (mode: 'web' | 'audio') => {
    setExportMode(mode);
    if (mode === 'audio' && chaptersPerFile > 10) {
      setChaptersPerFile(10);
    }
  };

  // Open scanning widget when scanning starts
  useEffect(() => {
    if (isScanningGlossary) {
      setIsScanWidgetVisible(true);
      setIsScanWidgetMinimized(false);
    }
  }, [isScanningGlossary]);

  // Clear state when project changes
  useEffect(() => {
    setLogs([]);
  }, [activeProject.id]);

  // Notify parent of processing state (including auto-review phase)
  useEffect(() => {
    if (onProcessingChange) {
      onProcessingChange(isProcessing || isAutoReviewing);
    }
  }, [isProcessing, isAutoReviewing, onProcessingChange]);

  // Open processing widget when queue starts
  useEffect(() => {
    if (isProcessing) {
      setIsDriveWidgetVisible(true);
      setIsDriveWidgetMinimized(false);
    }
  }, [isProcessing]);
  const totalUntranslatedChapters = activeProject.chapters.filter(
    c => c.status !== 'completed'
  ).length;

  const remainingChapters = Math.max(0, chaptersQueue.length - processedCount);
  const requestsPerChapter = 1 + polishCycles;
  const remainingRequests = Math.max(0, remainingChapters * requestsPerChapter);
  const hasProcessedChapters = activeProject.chapters.some(c => c.status !== 'not_started');

  return (
    <div id="auto-translator" className="space-y-6">
      {/* Banner tổng quan tham số */}
      <div className="bg-parchment text-text-main rounded-md p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 border border-parchment-2 shadow-xs">
        <div className="space-y-1">
          <span className="bg-polish/15 text-polish text-[10px] font-bold px-2.5 py-0.5 rounded-[2px] border border-polish/30 uppercase tracking-wider">Hệ thống biên dịch hàng loạt</span>
          <h2 className="text-base font-display font-bold tracking-tight mt-1 flex items-center gap-2 text-text-main">
            <Cpu className="w-5 h-5 text-polish" />
            Biên Dịch Tự Động &amp; Trích Thuật Ngữ Sỉ
          </h2>
          <p className="text-text-muted text-xs">Hệ thống dịch tuần tự song song, tự động phát hiện và nạp từ điển gối đầu chuẩn xác.</p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
          <div className="bg-ink/60 border border-parchment-2 p-3.5 rounded-[2px] text-xs grid grid-cols-2 gap-x-4 gap-y-2 max-w-sm shrink-0">
            <div className="text-text-muted font-medium">Mô hình AI</div>
            <div className="text-text-main font-bold text-right font-mono text-[11px]">{selectedModel}</div>
            <div className="text-text-muted font-medium">Tông xưng hô</div>
            <div className="text-text-main font-semibold text-right line-clamp-1">{activeProject.tone}</div>
            <div className="text-text-muted font-medium text-xs leading-none">Chương chưa dịch</div>
            <div className="text-amber-400 font-bold text-right text-xs leading-none">{totalUntranslatedChapters} / {totalChapters} chap</div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsReviewModalOpen(true)}
            className="shrink-0"
          >
            <ClipboardList className="w-3.5 h-3.5" />
            Danh sách rà soát
            {effectiveReviewEntries.length > 0 && (
              <Badge tone="warning">{effectiveReviewEntries.length}</Badge>
            )}
          </Button>
        </div>
      </div>


      {/* Cấu hình tham số và bảng điều khiển */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="space-y-6 lg:col-span-1">
          <TranslationConfigPanel
            polishCycles={polishCycles}
            setPolishCycles={setPolishCycles}
            autoTranslateMode={autoTranslateMode}
            setAutoTranslateMode={setAutoTranslateMode}
            additionalInstructions={additionalInstructions}
            setAdditionalInstructions={handleAdditionalInstructionsChange}
            isExtractionDuringTranslationEnabled={isExtractionDuringTranslationEnabled}
            setIsExtractionDuringTranslationEnabled={setIsExtractionDuringTranslationEnabled}
            rangeEnabled={translationRange.enabled}
            setRangeEnabled={translationRange.setEnabled}
            rangeStart={translationRange.start}
            setRangeStart={translationRange.setStart}
            rangeEnd={translationRange.end}
            setRangeEnd={translationRange.setEnd}
            totalChapters={totalChapters}
            totalUntranslatedChapters={totalUntranslatedChapters}
            isProcessing={isProcessing}
            handleToggleProcessing={handleToggleProcessing}
            handleStopTranslation={handleStopTranslation}
            handleResetQueue={handleResetQueue}
            triggerExportDownload={triggerExportDownload}
            skipFailedChapters={skipFailedChapters}
            setSkipFailedChapters={setSkipFailedChapters}
            concurrency={concurrency}
            setConcurrency={setConcurrency}
          />

          {/* Khu vực chương lỗi & cần rà soát (tách 2 nhóm rõ ràng) */}
          {(severeReviewEntries.length > 0 || localReviewEntries.length > 0 || autoReviewError) && (
            <ChapterDefectSummaryPanel
              severeEntries={severeReviewEntries}
              localEntries={localReviewEntries}
              isProcessing={isProcessing}
              isAutoReviewing={isAutoReviewing}
              reviewProgress={reviewProgress}
              error={autoReviewError}
              onRetrySevere={handleRetryFailedChapters}
              onAutoReviewAndRepair={() => handleAutoReviewAndRepair()}
              onStopAutoReview={handleStopAutoReview}
              onOpenReviewModal={() => setIsReviewModalOpen(true)}
              onOpenInTranslator={onOpenInTranslator}
              onRetryLoad={() => handleAutoReviewAndRepair()}
            />
          )}

          <ApplyGlossaryPanel
            applyGlossaryRangeEnabled={applyGlossaryRange.enabled}
            setApplyGlossaryRangeEnabled={applyGlossaryRange.setEnabled}
            applyGlossaryRangeStart={applyGlossaryRange.start}
            setApplyGlossaryRangeStart={applyGlossaryRange.setStart}
            applyGlossaryRangeEnd={applyGlossaryRange.end}
            setApplyGlossaryRangeEnd={applyGlossaryRange.setEnd}
            totalChapters={totalChapters}
            glossaryLength={activeProject.glossary.length}
            isApplyingGlossary={isApplyingGlossary}
            applyGlossaryResult={applyGlossaryResult}
            isProcessing={isProcessing}
            handleApplyGlossaryToAllChapters={handleApplyGlossaryToAllChapters}
            onViewDetails={() => { setDiffModalChapterIndex(0); setIsDiffModalOpen(true); }}
            hasProcessedChapters={hasProcessedChapters}
          />

          <BulkScanConfigPanel
            scanRangeEnabled={scanRange.enabled}
            setScanRangeEnabled={scanRange.setEnabled}
            scanRangeStart={scanRange.start}
            setScanRangeStart={scanRange.setStart}
            scanRangeEnd={scanRange.end}
            setScanRangeEnd={scanRange.setEnd}
            totalChapters={totalChapters}
            isScanningGlossary={isScanningGlossary}
            scanningProgress={scanningProgress}
            extractionLoops={extractionLoops}
            setExtractionLoops={setExtractionLoops}
            handleAutoExtractGlossary={handleAutoExtractGlossary}
          />

          <ExportFilesPanel
            exportMode={exportMode}
            handleExportModeChange={handleExportModeChange}
            chaptersPerFile={chaptersPerFile}
            setChaptersPerFile={setChaptersPerFile}
            exportScope={exportScope}
            setExportScope={setExportScope}
            isExportingTxt={isExportingTxt}
            handleExportTxt={handleExportTxt}
            exportRangeEnabled={exportRange.enabled}
            setExportRangeEnabled={exportRange.setEnabled}
            exportRangeStart={exportRange.start}
            setExportRangeStart={exportRange.setStart}
            exportRangeEnd={exportRange.end}
            setExportRangeEnd={exportRange.setEnd}
            totalChapters={totalChapters}
          />

          <ZuminovelPublishPanel
            project={activeProject}
            totalChapters={totalChapters}
            apiKey={zuminovel.apiKey}
            setApiKey={zuminovel.setApiKey}
            isVerifying={zuminovel.isVerifying}
            isKeyValid={zuminovel.isKeyValid}
            novels={zuminovel.novels}
            handleVerifyKey={zuminovel.handleVerifyKey}
            handleLinkNovel={zuminovel.handleLinkNovel}
            handleUnlinkNovel={zuminovel.handleUnlinkNovel}
            isPublishing={zuminovel.isPublishing}
            publishProgress={zuminovel.publishProgress}
            handlePublishChapters={zuminovel.handlePublishChapters}
            deletingChapterId={zuminovel.deletingChapterId}
            handleDeleteChapter={zuminovel.handleDeleteChapter}
            isUploading={zuminovel.isUploading}
            uploadResult={zuminovel.uploadResult}
            handleUploadImage={zuminovel.handleUploadImage}
            publishRangeEnabled={publishRange.enabled}
            setPublishRangeEnabled={publishRange.setEnabled}
            publishRangeStart={publishRange.start}
            setPublishRangeStart={publishRange.setStart}
            publishRangeEnd={publishRange.end}
            setPublishRangeEnd={publishRange.setEnd}
          />
        </div>

        {/* Cột theo dõi trạng thái và Console logs Terminal */}
        <div id="queue-and-discovered-view" className="lg:col-span-2 space-y-4">
          <QueueStatusPanel
            chaptersQueue={chaptersQueue}
            processedCount={processedCount}
            currentChapterIndex={currentChapterIndex}
          />

          <TerminalConsole logs={logs} onClear={() => setLogs([])} />

          <DiscoveredTermsPanel autoDiscoveredBatch={autoDiscoveredBatch} />
        </div>
      </div>

      {/* Modal xem chi tiết diff sourceText vs processedSourceText */}
      {isDiffModalOpen && (
        isLoadingDiffChapters ? (
          <Modal
            open={isDiffModalOpen}
            onClose={() => setIsDiffModalOpen(false)}
            size="sm"
            showCloseButton={false}
          >
            <div className="py-4 text-center">
              <p className="text-xs font-bold text-polish animate-pulse">
                Đang tải dữ liệu so sánh từ IndexedDB...
              </p>
            </div>
          </Modal>
        ) : fullChaptersForDiff.length > 0 ? (
          <DiffModal
            chapters={fullChaptersForDiff}
            glossary={activeProject.glossary}
            diffModalChapterIndex={diffModalChapterIndex}
            setDiffModalChapterIndex={setDiffModalChapterIndex}
            onClose={() => setIsDiffModalOpen(false)}
          />
        ) : (
          <Modal
            open={isDiffModalOpen}
            onClose={() => setIsDiffModalOpen(false)}
            size="md"
          >
            <EmptyState
              icon={<Cpu className="w-5 h-5 text-text-muted" />}
              title="Chưa có dữ liệu so sánh"
              description="Chưa có chương nào áp dụng từ điển để so sánh!"
              action={
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => setIsDiffModalOpen(false)}
                >
                  Đóng
                </Button>
              }
            />
          </Modal>
        )
      )}
      {/* Khối Floating Drive Progress Monitor Widget */}
      <DriveProgressWidget
        isVisible={isDriveWidgetVisible}
        isMinimized={isDriveWidgetMinimized}
        setIsMinimized={setIsDriveWidgetMinimized}
        setIsVisible={setIsDriveWidgetVisible}
        isProcessing={isProcessing}
        processedCount={processedCount}
        totalQueueLength={chaptersQueue.length}
        estTimeStr={estTimeStr}
        remainingRequests={remainingRequests}
        polishCycles={polishCycles}
        remainingChapters={remainingChapters}
        currentChapterTitle={
          concurrency > 1 && currentChapterIndex >= 0
            ? `Lô: Chương ${currentChapterIndex + 1}–${Math.min(currentChapterIndex + concurrency, chaptersQueue.length)}`
            : chaptersQueue[currentChapterIndex]?.title
        }
        selectedModel={selectedModel}
        onStop={handleStopTranslation}
        onResume={handleToggleProcessing}
        onSaveBackup={triggerExportDownload}
        concurrency={concurrency}
      />

      {/* Khối Floating Glossary Scan Progress Widget */}
      <GlossaryScanWidget
        isVisible={isScanWidgetVisible}
        isMinimized={isScanWidgetMinimized}
        setIsMinimized={setIsScanWidgetMinimized}
        setIsVisible={setIsScanWidgetVisible}
        isScanning={isScanningGlossary}
        currentScanningChapterIndex={currentScanningChapterIndex}
        totalScanChapters={totalScanChapters}
        scanningProgress={scanningProgress}
        currentExtractionLoop={currentExtractionLoop}
        extractionLoops={extractionLoops}
        scanFoundCount={scanFoundCount}
        currentScanningChapterTitle={currentScanningChapterTitle}
        selectedModel={selectedModel}
        onToggleScan={() => handleAutoExtractGlossary()}
        failedIds={activeProject.glossaryScanQueueState?.failedIds}
        onRetryFailedGlossaryChapters={handleRetryFailedGlossaryChapters}
        activeProject={activeProject}
      />
      {/* Modal danh sách chương cần rà soát bền vững */}
      <ReviewQueueModal
        open={isReviewModalOpen}
        onClose={() => setIsReviewModalOpen(false)}
        entries={effectiveReviewEntries}
        isProcessing={isProcessing}
        isAutoReviewing={isAutoReviewing}
        reviewProgress={reviewProgress}
        error={autoReviewError}
        onAutoReviewAndRepair={(ids) => handleAutoReviewAndRepair(ids)}
        onStopAutoReview={handleStopAutoReview}
        onRetrySevere={handleRetryFailedChapters}
        onRevalidateEntry={(chapId) => handleRevalidateEntry(chapId)}
        onOpenInTranslator={onOpenInTranslator}
      />
    </div>
  );
}
