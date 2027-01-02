import { useState, useEffect, useRef, useDeferredValue, useMemo, useCallback } from 'react';
import { StoryProject, GlossaryItem, Chapter } from '../types';
import { parseTxtContent, parseEpubFile } from '../utils/fileParser';
import { validateUploadFile } from '../utils/fileValidator';
import { getChapterFromDB, saveChapterToDB } from '../services/db';
import { useNotifications } from '../context/NotificationContext';
import { classifyDiscoveredEntitiesForGlossary, countHanChars, filterGlossaryForChapter } from '../lib/glossaryMatch';
import {
  classifyScannedGlossaryBatch,
  evaluateScannedTermCandidate,
} from '../lib/glossaryScanQuality';
import {
  buildChapterContinuityContext,
  evaluateAndMergePolishRound,
  runDeterministicTranslationChecks,
  mergeAndDeduplicateQaIssues,
} from '../services/translation/translationValidation';
import { createChapterRequestBudget } from '../services/translation/requestBudget';
import { getStoredChapterRequestBudget } from '../utils/requestBudgetStorage';
import { repairChapterCriticalIssuesDirect } from '../services/translation/targetedRepair';
import { analyzeStructureParity } from '../services/translation/structureParity';
import {
  buildChapterReviewEntry,
  classifyChapterDefect,
  removeReviewEntries,
  upsertReviewEntry,
} from '../services/translation/defectClassifier';
import {
  translateRawDirect,
  polishTranslationDirect,
  qaCritiqueDirect,
  type DirectQaCritiqueIssue,
} from '../services/directTranslationEngine';
import { runHeuristicQualityScan } from '../services/hakoQualityEngine';
import type { QualityIssue } from '../types/hakoChecker';
import type { UnifiedAuditIssue } from '../types/audit';
import { analyzeGlossaryDirect } from '../services/directGlossaryEngine';
import { GLOSSARY_LIMITS } from '../config/constants';
import { sanitizePromptInput } from '../lib/text';
import {
  ensureChapterNumberMatchesSource,
  ensureChapterTitlePreserved,
  ensureSourceTextIncludesChapterTitle,
  extractChapterTitle,
  isCleanVietnameseChapterTitle,
  stripTitleDecorators,
} from '../lib/chapterTitle';
import { hasActiveAICredentials } from '../utils/aiProviderStorage';
import { useChapterCRDT } from './useChapterCRDT';
import { googleAuthService } from '../services/googleAuthService';
import { CHINESE_EXAMPLES } from '../data/examples';
import {
  mergeImportedGlossaryForProject,
  type GuidelineStagedGlossaryAction,
} from '../services/glossaryIO';

export interface SaveChapterOptions {
  currentChapterId: string | null;
  activeProject: StoryProject;
  sourceText: string;
  chapterTitle: string;
  rawTranslation: string;
  polishedTranslation: string;
  qaIssues?: DirectQaCritiqueIssue[];
}

export interface SaveChapterResult {
  updatedProject: StoryProject;
  savedChapter: Chapter;
  isUpdate: boolean;
}

export function saveOrUpdateChapter({
  currentChapterId,
  activeProject,
  sourceText,
  chapterTitle,
  rawTranslation,
  polishedTranslation,
  qaIssues,
}: SaveChapterOptions): SaveChapterResult | null {
  if (!sourceText.trim()) {
    return null;
  }

  const finalTitle = chapterTitle.trim() || `Chương ${activeProject.chapters.length + 1}: Chưa đặt tên`;
  const paragraphs = sourceText.split(/\n+/).map(l => l.trim()).filter(l => l.length > 0);
  const translatedLines = polishedTranslation
    ? polishedTranslation.split(/\n+/).map(l => l.trim()).filter(l => l.length > 0)
    : rawTranslation.split(/\n+/).map(l => l.trim()).filter(l => l.length > 0);

  const status: Chapter['status'] = polishedTranslation.trim()
    ? 'completed'
    : rawTranslation.trim()
    ? 'in_progress'
    : 'not_started';

  const existingChapter = currentChapterId
    ? activeProject.chapters.find(c => c.id === currentChapterId)
    : undefined;

  if (existingChapter) {
    const updatedChapter: Chapter = {
      ...existingChapter,
      title: finalTitle,
      sourceText,
      rawTranslation,
      polishedTranslation,
      paragraphs,
      translatedLines,
      status,
      qaIssues: qaIssues !== undefined ? qaIssues : existingChapter.qaIssues,
      updatedAt: new Date().toISOString(),
    };

    const updatedProject: StoryProject = {
      ...activeProject,
      chapters: activeProject.chapters.map(c =>
        c.id === currentChapterId ? updatedChapter : c
      ),
    };

    return {
      updatedProject,
      savedChapter: updatedChapter,
      isUpdate: true,
    };
  } else {
    const newChapterId = 'chap_' + Date.now();
    const newChapter: Chapter = {
      id: newChapterId,
      title: finalTitle,
      sourceText,
      rawTranslation,
      polishedTranslation,
      paragraphs,
      translatedLines,
      status,
      qaIssues: qaIssues || [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const updatedProject: StoryProject = {
      ...activeProject,
      chapters: [newChapter, ...activeProject.chapters],
    };

    return {
      updatedProject,
      savedChapter: newChapter,
      isUpdate: false,
    };
  }
}

export interface UseWorkspaceStateProps {
  activeProject: StoryProject;
  onUpdateProject: (updated: StoryProject) => void;
  apiKeys: string[];
  selectedModel: string;
  loadedChapter?: Chapter | null;
  onClearLoadedChapter?: () => void;
  warningParagraphMismatch: boolean;
  enableAiQaCritique: boolean;
  enableSegmentTranslation: boolean;
}

export function useWorkspaceState({
  activeProject,
  onUpdateProject,
  apiKeys,
  selectedModel,
  loadedChapter,
  onClearLoadedChapter,
  enableAiQaCritique: _enableAiQaCritique,
  enableSegmentTranslation,
}: UseWorkspaceStateProps) {
  const { showToast, showConfirm } = useNotifications();
  const [activeChapterIndex, setActiveChapterIndex] = useState<number>(0);
  const [currentChapterId, setCurrentChapterId] = useState<string | null>(null);
  const [sourceText, setSourceText] = useState('');
  const [originalSourceText, setOriginalSourceText] = useState('');
  const [isGlossaryApplied, setIsGlossaryApplied] = useState(false);
  const [isExtractionEnabled, setIsExtractionEnabled] = useState(true);
  const [rawTranslation, setRawTranslation] = useState('');
  const [polishedTranslation, setPolishedTranslation] = useState('');
  const [additionalInstructions, setAdditionalInstructions] = useState(activeProject.additionalInstructions || '');
  const [chapterTitle, setChapterTitle] = useState('');
  const [qaIssues, setQaIssues] = useState<DirectQaCritiqueIssue[]>([]);
  const [hakoIssues, setHakoIssues] = useState<QualityIssue[]>([]);
  const [isCheckingQa, setIsCheckingQa] = useState<boolean>(false);

  // Local states for optimized glossary helper filtering
  const [glossarySearch, setGlossarySearch] = useState('');
  const [onlyShowMatching, setOnlyShowMatching] = useState(false);
  const deferredSourceText = useDeferredValue(sourceText);

  // States for Editing Project Metadata Modal
  const [isEditingMetadata, setIsEditingMetadata] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editAuthor, setEditAuthor] = useState('');
  const [editGenre, setEditGenre] = useState('');
  const [editTone, setEditTone] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [stagedMetadataGlossary, setStagedMetadataGlossary] =
    useState<GuidelineStagedGlossaryAction | null>(null);
  const [metadataGenreError, setMetadataGenreError] = useState<string | null>(null);
  const [metadataToneError, setMetadataToneError] = useState<string | null>(null);

  // States for importing chapters from a new file inside workspace
  const importFileRef = useRef<HTMLInputElement>(null);
  const [importedFileName, setImportedFileName] = useState('');
  const [parsedImportChapters, setParsedImportChapters] = useState<{ title: string; sourceText: string }[]>([]);
  const [importMode, setImportMode] = useState<'append' | 'replace'>('append');
  const [importSplitMethod, setImportSplitMethod] = useState<'regex' | 'chunk'>('regex');
  const [isParsingImportFile, setIsParsingImportFile] = useState(false);

  // Loading states
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [isPolishing, setIsPolishing] = useState(false);
  const rawRequestSeqRef = useRef<number>(0);
  const polishRequestSeqRef = useRef<number>(0);
  const rawAbortControllerRef = useRef<AbortController | null>(null);
  const polishAbortControllerRef = useRef<AbortController | null>(null);
  const abortActiveTranslations = useCallback(() => {
    rawAbortControllerRef.current?.abort();
    rawAbortControllerRef.current = null;
    polishAbortControllerRef.current?.abort();
    polishAbortControllerRef.current = null;
    rawRequestSeqRef.current++;
    polishRequestSeqRef.current++;
    setIsTranslating(false);
    setIsPolishing(false);
  }, []);
  const [copiedRaw, setCopiedRaw] = useState(false);
  const [copiedPolished, setCopiedPolished] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [autoDiscoveredTerms, setAutoDiscoveredTerms] = useState<GlossaryItem[]>([]);
  const [isApplyingGlossaryToSource, setIsApplyingGlossaryToSource] = useState(false);
  const [applyGlossarySourceCount, setApplyGlossarySourceCount] = useState<number | null>(null);

  // Suggested Glossary items state (from analysis)
  const [suggestions, setSuggestions] = useState<Omit<GlossaryItem, 'id'>[]>([]);
  const [selectedSuggestions, setSelectedSuggestions] = useState<Record<number, boolean>>({});

  // Active viewing stage tab
  const [activeStage, setActiveStage] = useState<'raw' | 'polished'>('raw');

  // Xử lý cập nhật real-time từ Yjs CRDT
  const handleRemoteCRDTChange = useCallback((updated: Partial<Chapter>) => {
    if (updated.rawTranslation !== undefined) {
      setRawTranslation(updated.rawTranslation);
    }
    if (updated.polishedTranslation !== undefined) {
      setPolishedTranslation(updated.polishedTranslation);
    }
    if (updated.title !== undefined) {
      setChapterTitle(updated.title);
    }
  }, []);

  // Khởi tạo Real-Time CRDT Session (Yjs) cho chương hiện tại
  const googleUser = googleAuthService.getUser();
  const crdt = useChapterCRDT({
    projectId: activeProject.id,
    chapterId: currentChapterId,
    initialChapter: loadedChapter,
    isShared: activeProject.isShared || false,
    userEmail: googleUser?.email,
    userName: googleUser?.name,
    userPicture: googleUser?.picture,
    onRemoteChange: handleRemoteCRDTChange,
  });

  const handleRawTranslationChange = useCallback(
    (newVal: string) => {
      setRawTranslation(newVal);
      crdt.updateRawTranslation?.(newVal);
    },
    [crdt]
  );

  const handlePolishedTranslationChange = useCallback(
    (newVal: string) => {
      setPolishedTranslation(newVal);
      crdt.updatePolishedTranslation?.(newVal);
    },
    [crdt]
  );

  const handleSourceTextChange = useCallback(
    (newTextOrUpdater: string | ((prev: string) => string)) => {
      setSourceText((prev) => {
        const nextVal = typeof newTextOrUpdater === 'function' ? newTextOrUpdater(prev) : newTextOrUpdater;
        crdt.updateMetadata?.({ sourceText: nextVal });
        return nextVal;
      });
    },
    [crdt]
  );

  const handleChapterTitleChange = useCallback(
    (newTitleOrUpdater: string | ((prev: string) => string)) => {
      setChapterTitle((prev) => {
        const nextVal = typeof newTitleOrUpdater === 'function' ? newTitleOrUpdater(prev) : newTitleOrUpdater;
        crdt.updateMetadata?.({ title: nextVal });
        return nextVal;
      });
    },
    [crdt]
  );

  const handleAdditionalInstructionsChange = useCallback(
    (valueOrUpdater: string | ((prev: string) => string)) => {
      setAdditionalInstructions((prev) => {
        const nextVal = typeof valueOrUpdater === 'function' ? valueOrUpdater(prev) : valueOrUpdater;
        if (activeProject.additionalInstructions !== nextVal) {
          onUpdateProject({
            ...activeProject,
            additionalInstructions: nextVal,
          });
        }
        return nextVal;
      });
    },
    [activeProject, onUpdateProject]
  );

  // Triggering alerts/sync on project id change
  useEffect(() => {
    setCurrentChapterId(null);
    setSourceText('');
    setOriginalSourceText('');
    setIsGlossaryApplied(false);
    setRawTranslation('');
    setPolishedTranslation('');
    setSuggestions([]);
    setSelectedSuggestions({});
    setErrorMessage(null);
    setAutoDiscoveredTerms([]);
    setQaIssues([]);
    setChapterTitle(`Chương ${activeProject.chapters.length + 1}: `);

    setEditTitle(activeProject.title);
    setEditAuthor(activeProject.author || '');
    setEditGenre(activeProject.genre);
    setEditTone(activeProject.tone);
    setEditDescription(activeProject.description || '');
    setStagedMetadataGlossary(null);
    setMetadataGenreError(null);
    setMetadataToneError(null);
    setAdditionalInstructions(activeProject.additionalInstructions || '');

    setImportedFileName('');
    setParsedImportChapters([]);
    setImportMode('append');
    setImportSplitMethod('regex');
    setIsParsingImportFile(false);
    if (importFileRef.current) importFileRef.current.value = '';
  }, [activeProject.id]);

  // Sync additionalInstructions when updated externally (e.g. from AutoTranslator)
  useEffect(() => {
    if (activeProject.additionalInstructions !== undefined) {
      setAdditionalInstructions(activeProject.additionalInstructions);
    }
  }, [activeProject.additionalInstructions]);

  // Load a chapter from history when loadedChapter changes
  useEffect(() => {
    if (loadedChapter) {
      abortActiveTranslations();
      setCurrentChapterId(loadedChapter.id);
      setChapterTitle(loadedChapter.title);
      setSourceText(loadedChapter.sourceText);
      setOriginalSourceText(loadedChapter.sourceText);
      setIsGlossaryApplied(false);
      setRawTranslation(loadedChapter.rawTranslation || '');
      setPolishedTranslation(loadedChapter.polishedTranslation || '');
      setSuggestions([]);
      setSelectedSuggestions({});
      setErrorMessage(null);
      setAutoDiscoveredTerms([]);
      setQaIssues(loadedChapter.qaIssues || []);

      // Đồng bộ thông tin chương đã nạp sang CRDT session
      crdt.updateMetadata?.({
        title: loadedChapter.title,
        sourceText: loadedChapter.sourceText,
        status: loadedChapter.status,
        paragraphs: loadedChapter.paragraphs,
        translatedLines: loadedChapter.translatedLines,
      });
      if (loadedChapter.rawTranslation) {
        crdt.updateRawTranslation?.(loadedChapter.rawTranslation);
      }
      if (loadedChapter.polishedTranslation) {
        crdt.updatePolishedTranslation?.(loadedChapter.polishedTranslation);
      }

      onClearLoadedChapter?.();
    }
  }, [loadedChapter, crdt, abortActiveTranslations]);

  const handleOpenEditModal = useCallback(() => {
    setEditTitle(activeProject.title);
    setEditAuthor(activeProject.author || '');
    setEditGenre(activeProject.genre);
    setEditTone(activeProject.tone);
    setEditDescription(activeProject.description || '');
    setStagedMetadataGlossary(null);
    setMetadataGenreError(null);
    setMetadataToneError(null);

    setImportedFileName('');
    setParsedImportChapters([]);
    setImportMode('append');
    setImportSplitMethod('regex');
    setIsParsingImportFile(false);
    if (importFileRef.current) importFileRef.current.value = '';

    setIsEditingMetadata(true);
  }, [activeProject]);

  const handleImportRawFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportedFileName(file.name);
    setParsedImportChapters([]);
    setIsParsingImportFile(true);

    try {
      await validateUploadFile(file);
      if (file.name.endsWith('.txt')) {
        const fullText = await file.text();
        const chaps = parseTxtContent(fullText, importSplitMethod);
        setParsedImportChapters(chaps);
      } else if (file.name.endsWith('.epub')) {
        const chaps = await parseEpubFile(file);
        setParsedImportChapters(chaps);
      } else {
        showToast({ message: "Chỉ hỗ trợ định dạng tệp .txt hoặc .epub.", type: 'warning' });
        setImportedFileName('');
      }
    } catch (err: any) {
      console.error(err);
      showToast({ message: "Lỗi khi đọc file raw gốc: " + err.message, type: 'error' });
      setImportedFileName('');
    } finally {
      setIsParsingImportFile(false);
    }
  };

  const handleToggleImportSplitMethod = async (method: 'regex' | 'chunk') => {
    setImportSplitMethod(method);
    if (importFileRef.current?.files?.[0] && importFileRef.current.files[0].name.endsWith('.txt')) {
      setIsParsingImportFile(true);
      try {
        const fullText = await importFileRef.current.files[0].text();
        const chaps = parseTxtContent(fullText, method);
        setParsedImportChapters(chaps);
      } catch (err: any) {
        showToast({ message: err.message, type: 'error' });
      } finally {
        setIsParsingImportFile(false);
      }
    }
  };

  const handleSaveMetadata = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTitle.trim()) {
      showToast({ message: "Vui lòng điền tên tiểu thuyết.", type: 'warning' });
      return;
    }

    if (!editGenre.trim()) {
      setMetadataGenreError("Vui lòng chọn hoặc nhập tên Thể loại chính.");
      showToast({ message: "Vui lòng chọn hoặc nhập Thể loại chính.", type: 'warning' });
      return;
    }
    setMetadataGenreError(null);

    if (!editTone.trim()) {
      setMetadataToneError("Vui lòng chọn hoặc nhập Tông giọng biên tập.");
      showToast({ message: "Vui lòng chọn hoặc nhập Tông giọng biên tập.", type: 'warning' });
      return;
    }
    setMetadataToneError(null);

    let updatedChapters = [...activeProject.chapters];
    if (parsedImportChapters.length > 0) {
      const newChapters: Chapter[] = parsedImportChapters.map((pc, idx) => ({
        id: 'chap_file_import_' + Date.now() + '_' + idx,
        title: pc.title,
        sourceText: pc.sourceText,
        rawTranslation: '',
        polishedTranslation: '',
        paragraphs: [],
        translatedLines: [],
        status: 'not_started',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }));

      if (importMode === 'replace') {
        const confirmed = await showConfirm({
          title: 'Thay thế chương cũ',
          message: "Hành động này sẽ XÓA TOÀN BỘ lịch sử và bản dịch của các chương cũ trong dự án này để thay thế bằng file mới. Bạn có chắc chắn không?",
          confirmText: 'Xác nhận thay thế',
          cancelText: 'Hủy',
          type: 'danger'
        });
        if (confirmed) {
          updatedChapters = newChapters;
        } else {
          return;
        }
      } else {
        updatedChapters = [...activeProject.chapters, ...newChapters];
      }
    }

    const updatedGlossary =
      stagedMetadataGlossary && stagedMetadataGlossary.items.length > 0
        ? mergeImportedGlossaryForProject(
            activeProject.glossary,
            stagedMetadataGlossary.items,
            stagedMetadataGlossary.mode
          )
        : activeProject.glossary;

    const updated = {
      ...activeProject,
      title: editTitle.trim(),
      author: editAuthor.trim() || "Khuyết Danh",
      genre: editGenre.trim(),
      tone: editTone.trim(),
      description: editDescription.trim(),
      chapters: updatedChapters,
      glossary: updatedGlossary,
    };
    onUpdateProject(updated);
    setIsEditingMetadata(false);

    setStagedMetadataGlossary(null);
    setImportedFileName('');
    setParsedImportChapters([]);
    if (importFileRef.current) importFileRef.current.value = '';

    if (parsedImportChapters.length > 0) {
      showToast({ message: `Đã cập nhật dự án và ${importMode === 'replace' ? 'thay thế' : 'nhập thêm'} thành công ${parsedImportChapters.length} chương mới!`, type: 'success' });
    } else {
      showToast({ message: "Đã cập nhật thông tin dự án thành công!", type: 'success' });
    }
  };

  const handleLoadExample = useCallback((index: number) => {
    abortActiveTranslations();
    const ex = CHINESE_EXAMPLES[index];
    setCurrentChapterId(null);
    setSourceText(ex.sourceText);
    setOriginalSourceText(ex.sourceText);
    setIsGlossaryApplied(false);
    const updated = {
      ...activeProject,
      genre: ex.genre,
      tone: ex.tone,
    };
    onUpdateProject(updated);
    setErrorMessage(null);
  }, [activeProject, onUpdateProject, abortActiveTranslations]);

  const handleAnalyzeGlossary = async () => {
    const hasValidKeys = hasActiveAICredentials(apiKeys);
    if (!hasValidKeys) {
      setErrorMessage("Chưa cấu hình API Key cá nhân. Vui lòng thêm ít nhất một Gemini API Key trong phần Cấu hình AI để phân tích.");
      return;
    }
    if (!sourceText.trim()) {
      setErrorMessage("Vui lòng điền nội dung chữ Trung Quốc để phân tích.");
      return;
    }
    setIsAnalyzing(true);
    setErrorMessage(null);
    setSuggestions([]);
    setSelectedSuggestions({});

    try {
      const knownGlossaryEntries = filterGlossaryForChapter(sourceText, activeProject.glossary, {
        includePinned: false,
      })
        .matchedInSource.slice(0, 150)
        .map((item) => ({
          chinese: item.chinese,
          vietnamese: item.vietnamese || '',
          ...(item.isPinned ? { isPinned: true } : {}),
        }));
      const data = await analyzeGlossaryDirect({
        text: sourceText,
        apiKeys,
        model: selectedModel,
        sourceChapterId: currentChapterId || undefined,
        knownGlossaryEntries,
        genre: activeProject.genre,
        tone: activeProject.tone,
        description: activeProject.description,
      });

      if (data.suggestions && Array.isArray(data.suggestions)) {
        const cleanedSuggestions = data.suggestions
          .map((s: any) => {
            const evaluation = evaluateScannedTermCandidate({
              candidate: s,
              existingGlossary: [],
              sourceText,
            });
            if (evaluation.verdict === 'reject') return null;
            return {
              ...s,
              note: evaluation.cleanedNote,
            };
          })
          .filter(Boolean);
        setSuggestions(cleanedSuggestions);
        const checks: Record<number, boolean> = {};
        cleanedSuggestions.forEach((_: any, idx: number) => {
          checks[idx] = true;
        });
        setSelectedSuggestions(checks);
        if (data.truncated) {
          showToast({
            message: `Lưu ý: Chỉ ${data.analyzedLength!.toLocaleString()} / ${data.originalLength!.toLocaleString()} ký tự đầu được phân tích (giới hạn tiết kiệm token).`,
            type: 'warning'
          });
        }
      } else {
        throw new Error("Không tìm thấy thuật ngữ nào.");
      }
    } catch (err: any) {
      console.error(err);
      setErrorMessage(err.message || "Lỗi máy chủ khi kết xuất thuật ngữ.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleImportSuggestions = useCallback(() => {
    const chosen = suggestions.filter((_, idx) => Boolean(selectedSuggestions[idx]));
    const batch = classifyScannedGlossaryBatch({
      candidates: chosen,
      existingGlossary: activeProject.glossary,
      existingPendingGlossary: activeProject.pendingGlossary || [],
      sourceText,
      chapterId: currentChapterId || undefined,
      idPrefix: 'ws',
      defaultOrigin: 'scanned',
    });
    const itemsToAdd = batch.acceptedItems;
    const pendingToAdd = batch.reviewItems;

    if (itemsToAdd.length === 0 && pendingToAdd.length === 0) {
      showToast({ message: "Không có từ khóa mới hoặc chưa chọn từ khóa nào để lưu.", type: 'warning' });
      return;
    }

    const updated = {
      ...activeProject,
      glossary: [...activeProject.glossary, ...itemsToAdd],
      pendingGlossary: [...(activeProject.pendingGlossary || []), ...pendingToAdd]
    };
    onUpdateProject(updated);
    setSuggestions([]);
    setSelectedSuggestions({});

    let msg = `Đã thêm thành công ${itemsToAdd.length} thuật ngữ vào Từ điển.`;
    if (pendingToAdd.length > 0) {
      msg += ` Có ${pendingToAdd.length} từ nghi ngờ AI nhận diện sai đã được chuyển vào hàng chờ kiểm duyệt.`;
    }
    showToast({ message: msg, type: 'success' });
  }, [suggestions, selectedSuggestions, activeProject, onUpdateProject, showToast, currentChapterId, sourceText]);

  const resolvePreviousChapterContinuity = async () => {
    if (!currentChapterId) return undefined;
    const chaps = activeProject.chapters || [];
    const idx = chaps.findIndex((c) => c.id === currentChapterId);
    if (idx <= 0) return undefined;
    try {
      const prevChap = await getChapterFromDB(chaps[idx - 1].id);
      return buildChapterContinuityContext(prevChap);
    } catch {
      return undefined;
    }
  };

  useEffect(() => {
    abortActiveTranslations();
    return abortActiveTranslations;
  }, [activeProject.id, currentChapterId, abortActiveTranslations]);

  const isWorkspaceAbortError = (err: unknown): boolean =>
    Boolean(
      err &&
        typeof err === 'object' &&
        ((err as { name?: string }).name === 'AbortError' ||
          (err instanceof DOMException && err.name === 'AbortError'))
    );

  const handleTranslateRaw = async () => {
    const hasValidKeys = hasActiveAICredentials(apiKeys);
    if (!hasValidKeys) {
      setErrorMessage("Chưa cấu hình API Key cá nhân. Vui lòng thêm ít nhất một Gemini API Key trong phần Cấu hình AI để thực hiện dịch thuật.");
      return;
    }
    if (!sourceText.trim()) {
      setErrorMessage("Chưa nhập tiếng Trung gốc.");
      return;
    }

    rawAbortControllerRef.current?.abort();
    const controller = new AbortController();
    rawAbortControllerRef.current = controller;
    const requestSeq = ++rawRequestSeqRef.current;

    setIsTranslating(true);
    setErrorMessage(null);
    setAutoDiscoveredTerms([]);
    setActiveStage('raw');

    try {
      const sanitizedTitle = sanitizePromptInput(chapterTitle || '').trim();
      const effectiveSourceText = ensureSourceTextIncludesChapterTitle(
        sourceText,
        sanitizedTitle
      ).effectiveSourceText;
      const continuity = await resolvePreviousChapterContinuity();
      if (requestSeq !== rawRequestSeqRef.current || controller.signal.aborted) {
        return;
      }
      const chapterBudget = createChapterRequestBudget(getStoredChapterRequestBudget());
      const data = await translateRawDirect({
        text: effectiveSourceText,
        rawSourceText: effectiveSourceText,
        genre: activeProject.genre,
        tone: activeProject.tone,
        description: activeProject.description,
        glossary: activeProject.glossary,
        apiKeys,
        model: selectedModel,
        enableSegmentTranslation,
        signal: controller.signal,
        requestBudget: chapterBudget,
        ...(continuity ? { continuity } : {}),
      });
      if (requestSeq !== rawRequestSeqRef.current || controller.signal.aborted) {
        return;
      }

      let rawResult = data.rawTranslation || "";
      if (isCleanVietnameseChapterTitle(sanitizedTitle) && !extractChapterTitle(rawResult)) {
        rawResult = ensureChapterTitlePreserved(stripTitleDecorators(sanitizedTitle), rawResult);
      }
      rawResult = ensureChapterNumberMatchesSource(effectiveSourceText, rawResult, sanitizedTitle);
      handleRawTranslationChange(rawResult);
      crdt.updateMetadata?.({ sourceText, title: chapterTitle });

      if (data.discoveredEntities && Array.isArray(data.discoveredEntities) && data.discoveredEntities.length > 0) {
        const { newGlossaryItems, newPendingItems } = classifyDiscoveredEntitiesForGlossary({
          discoveredEntities: data.discoveredEntities,
          existingGlossary: activeProject.glossary,
          sourceText: effectiveSourceText,
          chapterTitle: chapterTitle || "Mặt trận dịch đơn chương",
          chapterId: currentChapterId || undefined,
          idPrefix: 'auto',
          defaultPinyinToVietnamese: false,
        });

        if (newGlossaryItems.length > 0 || newPendingItems.length > 0) {
          const updatedGlossary = [...activeProject.glossary, ...newGlossaryItems];
          const updatedPending = [...(activeProject.pendingGlossary || []), ...newPendingItems];
          onUpdateProject({
            ...activeProject,
            glossary: updatedGlossary,
            pendingGlossary: updatedPending,
          });
          if (newGlossaryItems.length > 0) {
            setAutoDiscoveredTerms(newGlossaryItems);
          }
        }
      }
    } catch (err: any) {
      if (
        isWorkspaceAbortError(err) ||
        requestSeq !== rawRequestSeqRef.current ||
        controller.signal.aborted
      ) {
        return;
      }
      console.error(err);
      setErrorMessage(err.message || "Lỗi khi dịch thô.");
    } finally {
      if (requestSeq === rawRequestSeqRef.current) {
        setIsTranslating(false);
        if (rawAbortControllerRef.current === controller) {
          rawAbortControllerRef.current = null;
        }
      }
    }
  };

  const handlePolishTranslation = async () => {
    const hasValidKeys = hasActiveAICredentials(apiKeys);
    if (!hasValidKeys) {
      setErrorMessage("Chưa cấu hình API Key cá nhân. Vui lòng thêm ít nhất một Gemini API Key trong phần Cấu hình AI để thực hiện chuốt văn.");
      return;
    }
    if (!rawTranslation.trim()) {
      setErrorMessage("Vui lòng thực hiện dịch thô lần 1 trước khi chuốt văn phong.");
      return;
    }

    polishAbortControllerRef.current?.abort();
    const controller = new AbortController();
    polishAbortControllerRef.current = controller;
    const requestSeq = ++polishRequestSeqRef.current;

    setIsPolishing(true);
    setErrorMessage(null);
    setActiveStage('polished');

    const textToPolish = (polishedTranslation && polishedTranslation.trim()) ? polishedTranslation.trim() : rawTranslation.trim();
    const isRePolish = Boolean(polishedTranslation && polishedTranslation.trim() && polishedTranslation.trim() !== rawTranslation.trim());
    const currentRound = isRePolish ? 2 : 1;

    try {
      const sanitizedTitle = sanitizePromptInput(chapterTitle || '').trim();
      const effectiveSourceText = ensureSourceTextIncludesChapterTitle(
        sourceText,
        sanitizedTitle
      ).effectiveSourceText;
      const continuity = await resolvePreviousChapterContinuity();
      if (requestSeq !== polishRequestSeqRef.current || controller.signal.aborted) {
        return;
      }
      const handoffIssues =
        currentRound === 1
          ? runDeterministicTranslationChecks({
              sourceText: effectiveSourceText,
              translatedText: textToPolish,
              glossary: activeProject.glossary,
              includeStructureParity: false,
            }).filter(
              (iss) => iss.type === 'terminology' || iss.type === 'pronoun' || iss.type === 'raw_leak'
            )
          : [];
      const chapterBudget = createChapterRequestBudget(getStoredChapterRequestBudget());
      const data = await polishTranslationDirect({
        sourceText: effectiveSourceText,
        rawTranslation: textToPolish,
        genre: activeProject.genre,
        tone: activeProject.tone,
        description: activeProject.description,
        glossary: activeProject.glossary,
        additionalInstructions: additionalInstructions,
        apiKeys,
        model: selectedModel,
        isExtractionEnabled,
        enableSegmentTranslation,
        roundIndex: currentRound,
        totalRounds: 2,
        signal: controller.signal,
        requestBudget: chapterBudget,
        ...(handoffIssues.length > 0 ? { complianceIssuesToFix: handoffIssues } : {}),
        ...(continuity ? { continuity } : {}),
      });
      if (requestSeq !== polishRequestSeqRef.current || controller.signal.aborted) {
        return;
      }

      let polishedResult = data.polishedTranslation || "";
      if (polishedResult) {
        polishedResult = ensureChapterTitlePreserved(textToPolish, polishedResult);
        const mergeResult = evaluateAndMergePolishRound({
          sourceText: effectiveSourceText,
          previousDraft: textToPolish,
          candidatePolished: polishedResult,
          glossary: activeProject.glossary,
          roundIndex: currentRound,
        });
        if (mergeResult.isCatastrophicRollback || !mergeResult.isAcceptable) {
          showToast({
            message: `Đã giữ lại bản dịch trước đó vì lượt chuốt làm giảm độ trung thành (${mergeResult.rejectionReason || 'sai lệch từ điển/tên riêng'}).`,
            type: 'warning',
          });
          return;
        }
        if (mergeResult.revertedParagraphs.length > 0) {
          showToast({
            message: `Đã chuốt ${mergeResult.acceptedParagraphCount} đoạn và giữ nguyên ${mergeResult.revertedParagraphs.length} đoạn lượt trước để bảo toàn từ điển/cấu trúc.`,
            type: 'warning',
          });
        }
        polishedResult = mergeResult.mergedPolishedText || polishedResult;
        polishedResult = ensureChapterNumberMatchesSource(
          effectiveSourceText,
          polishedResult,
          sanitizedTitle
        );
      }

      handlePolishedTranslationChange(polishedResult);
      crdt.updateMetadata?.({ sourceText, title: chapterTitle });

      if (data.discoveredEntities && Array.isArray(data.discoveredEntities) && data.discoveredEntities.length > 0) {
        const { newGlossaryItems, newPendingItems } = classifyDiscoveredEntitiesForGlossary({
          discoveredEntities: data.discoveredEntities,
          existingGlossary: activeProject.glossary,
          sourceText: effectiveSourceText,
          chapterTitle: chapterTitle || undefined,
          chapterId: currentChapterId || undefined,
          idPrefix: 'auto_polish',
          defaultPinyinToVietnamese: false,
        });

        if (newGlossaryItems.length > 0 || newPendingItems.length > 0) {
          const updatedGlossary = [...activeProject.glossary, ...newGlossaryItems];
          const updatedPending = [...(activeProject.pendingGlossary || []), ...newPendingItems];
          if (newGlossaryItems.length > 0) {
            setAutoDiscoveredTerms((prev) => [...prev, ...newGlossaryItems]);
          }
          onUpdateProject({
            ...activeProject,
            glossary: updatedGlossary,
            pendingGlossary: updatedPending,
          });
        }
      }
    } catch (err: any) {
      if (
        isWorkspaceAbortError(err) ||
        requestSeq !== polishRequestSeqRef.current ||
        controller.signal.aborted
      ) {
        return;
      }
      console.error(err);
      setErrorMessage(err.message || "Lỗi kết nối máy chủ biên tập.");
    } finally {
      if (requestSeq === polishRequestSeqRef.current) {
        setIsPolishing(false);
        if (polishAbortControllerRef.current === controller) {
          polishAbortControllerRef.current = null;
        }
      }
    }
  };

  /**
   * Kích hoạt kiểm định chất lượng AI QA Critique thủ công theo yêu cầu người dùng
   */
  const handleRunAiQaCritique = async () => {
    const hasValidKeys = hasActiveAICredentials(apiKeys);
    if (!hasValidKeys) {
      setErrorMessage("Chưa cấu hình API Key cá nhân. Vui lòng thêm ít nhất một Gemini API Key trong phần Cấu hình AI để kiểm duyệt.");
      showToast({ message: "Vui lòng cấu hình API Key để thực hiện kiểm duyệt AI.", type: 'warning' });
      return;
    }
    if (!polishedTranslation.trim()) {
      showToast({ message: "Chưa có bản dịch hoàn thiện để kiểm định chất lượng.", type: 'warning' });
      return;
    }

    setIsCheckingQa(true);
    setQaIssues([]);
    try {
      const qaData = await qaCritiqueDirect({
        sourceText,
        translatedText: polishedTranslation,
        genre: activeProject.genre,
        tone: activeProject.tone,
        description: activeProject.description,
        glossary: activeProject.glossary,
        apiKeys,
        model: selectedModel,
        startKeyIndex: 0,
      });
      const aiIssues = Array.isArray(qaData.issues) ? qaData.issues : [];
      const deterministicIssues = runDeterministicTranslationChecks({
        sourceText,
        translatedText: polishedTranslation,
        glossary: activeProject.glossary,
        includeStructureParity: true,
        chapterTitle,
      });
      const issues = mergeAndDeduplicateQaIssues({
        deterministicIssues,
        aiIssues,
        translatedText: polishedTranslation,
      });
      setQaIssues(issues);

      if (currentChapterId) {
        try {
          const existingChap = await getChapterFromDB(currentChapterId);
          if (existingChap) {
            await saveChapterToDB({
              ...existingChap,
              qaIssues: issues,
            });
          }
        } catch (dbErr) {
          console.error("Lỗi khi lưu kết quả QA vào IndexedDB:", dbErr);
        }
      }

      if ((!qaData.isValid || deterministicIssues.length > 0) && issues.length > 0) {
        showToast({
          message: `Phát hiện ${issues.length} vấn đề cần lưu ý khi kiểm duyệt chất lượng dịch.`,
          type: 'warning',
        });
      } else {
        showToast({
          message: "Kiểm duyệt AI hoàn tất: Bản dịch đạt chuẩn, không phát hiện lỗi bỏ sót/thêm thắt/lặp lại.",
          type: 'success',
        });
      }
    } catch (qaErr: any) {
      console.error("Lỗi gọi API QA Critique:", qaErr);
      showToast({
        message: qaErr?.message || "Lỗi khi thực hiện kiểm định QA Critique.",
        type: 'error',
      });
    } finally {
      setIsCheckingQa(false);
    }
  };

  /**
   * Sửa có mục tiêu tối đa 1 lượt đối với các lỗi nghiêm trọng có paragraphIndex
   */
  const handleRepairCriticalQaIssues = async () => {
    const hasValidKeys = hasActiveAICredentials(apiKeys);
    if (!hasValidKeys) {
      setErrorMessage("Chưa cấu hình API Key cá nhân. Vui lòng thêm ít nhất một Gemini API Key trong phần Cấu hình AI để sửa lỗi.");
      showToast({ message: "Vui lòng cấu hình API Key để thực hiện sửa lỗi mục tiêu.", type: 'warning' });
      return;
    }
    if (!polishedTranslation.trim()) {
      showToast({ message: "Chưa có bản dịch hoàn thiện để sửa lỗi.", type: 'warning' });
      return;
    }
    const repairable = qaIssues.filter(
      (i) => i.severity === 'critical' && typeof i.paragraphIndex === 'number'
    );
    if (repairable.length === 0) {
      showToast({ message: "Không có lỗi nghiêm trọng định vị theo đoạn để tự động sửa.", type: 'info' });
      return;
    }

    setIsCheckingQa(true);
    try {
      const repairRes = await repairChapterCriticalIssuesDirect({
        sourceText,
        translatedText: polishedTranslation,
        issues: qaIssues,
        glossary: activeProject.glossary,
        genre: activeProject.genre,
        tone: activeProject.tone,
        description: activeProject.description,
        apiKeys,
        model: selectedModel,
        startKeyIndex: 0,
        chapterTitle,
      });

      setPolishedTranslation(repairRes.repairedTranslatedText);
      crdt.updatePolishedTranslation(repairRes.repairedTranslatedText);
      setQaIssues(repairRes.updatedIssues);

      if (currentChapterId) {
        try {
          const existingChap = await getChapterFromDB(currentChapterId);
          if (existingChap) {
            await saveChapterToDB({
              ...existingChap,
              polishedTranslation: repairRes.repairedTranslatedText,
              qaIssues: repairRes.updatedIssues,
              updatedAt: new Date().toISOString(),
            });
          }
        } catch (dbErr) {
          console.error("Lỗi khi lưu bản sửa mục tiêu vào IndexedDB:", dbErr);
        }

        const detIssues = runDeterministicTranslationChecks({
          sourceText,
          translatedText: repairRes.repairedTranslatedText,
          glossary: activeProject.glossary,
          includeStructureParity: true,
          chapterTitle,
        });
        const mergedForReview = mergeAndDeduplicateQaIssues({
          deterministicIssues: detIssues,
          aiIssues: repairRes.updatedIssues.filter((i) => !i.repaired),
          translatedText: repairRes.repairedTranslatedText,
        });
        const classification = classifyChapterDefect({
          sourceText,
          translatedText: repairRes.repairedTranslatedText,
          qaIssues: mergedForReview,
          chapterTitle,
        });
        const prevEntry = (activeProject.reviewQueue || []).find((e) => e.chapterId === currentChapterId);
        const reviewEntry = buildChapterReviewEntry({
          chapterId: currentChapterId,
          chapterTitle: chapterTitle || currentChapterId,
          sourceText,
          translatedText: repairRes.repairedTranslatedText,
          classification,
          previousEntry: prevEntry,
        });
        if (activeProject.reviewQueue !== undefined || reviewEntry !== null) {
          const nextReviewQueue = upsertReviewEntry(activeProject.reviewQueue, reviewEntry, currentChapterId);
          const nextQueueState =
            classification.severity === 'clean' && activeProject.translationQueueState?.failedIds?.includes(currentChapterId)
              ? {
                  ...activeProject.translationQueueState,
                  failedIds: activeProject.translationQueueState.failedIds.filter((id) => id !== currentChapterId),
                }
              : activeProject.translationQueueState;
          onUpdateProject({
            ...activeProject,
            reviewQueue: nextReviewQueue,
            ...(nextQueueState ? { translationQueueState: nextQueueState } : {}),
          });
        }
      }

      const fixedSegmentsTotal =
        repairRes.repairedParagraphIndices.length +
        (repairRes.recoveredOmissionCount ?? 0) +
        (repairRes.removedAdditionCount ?? 0) +
        (repairRes.repairedTitleCount ?? 0);
      if (fixedSegmentsTotal > 0) {
        showToast({
          message:
            repairRes.repairedTitleCount && fixedSegmentsTotal === 1
              ? 'Đã sửa an toàn tiêu đề chương bị thiếu hoặc sót chữ Hán.'
              : `Đã sửa an toàn ${fixedSegmentsTotal} đoạn/mục lỗi nghiêm trọng.`,
          type: 'success',
        });
      } else {
        showToast({
          message: "Không có đoạn nào đạt điều kiện thay thế an toàn; giữ nguyên bản trước sửa.",
          type: 'warning',
        });
      }
    } catch (repairErr: any) {
      console.error("Lỗi khi sửa lỗi mục tiêu:", repairErr);
      showToast({
        message: repairErr?.message || "Lỗi khi sửa lỗi mục tiêu.",
        type: 'error',
      });
    } finally {
      setIsCheckingQa(false);
    }
  };

  /**
   * Quét quy tắc lỗi nhanh (Heuristic Quality Scan) không tốn API
   */
  const handleRunHakoScan = useCallback(() => {
    if (!polishedTranslation.trim()) {
      setHakoIssues([]);
      return;
    }
    const currentChapter = activeProject.chapters.find((c) => c.id === currentChapterId);
    const issues = runHeuristicQualityScan({
      chapterId: currentChapterId || undefined,
      title: chapterTitle || currentChapter?.title || 'Chương hiện tại',
      chapterNumber: (currentChapter as any)?.chapterNumber || 1,
      vietnameseContent: polishedTranslation,
    });
    setHakoIssues(issues);
  }, [polishedTranslation, currentChapterId, chapterTitle, activeProject.chapters]);

  // Debounced auto-run heuristic scan when polishedTranslation changes
  useEffect(() => {
    if (!polishedTranslation.trim()) {
      setHakoIssues([]);
      return;
    }
    const timer = setTimeout(() => {
      handleRunHakoScan();
    }, 500);

    return () => clearTimeout(timer);
  }, [polishedTranslation, handleRunHakoScan]);

  // ─── Feature 104: Centralized Audit Fix Handler ─────────────────────────────
  /**
   * Áp dụng sửa lỗi kiểm định tập trung — tất cả text replacement đều đi qua đây.
   * Sử dụng CRDT-aware setters (handleRawTranslationChange / handlePolishedTranslationChange)
   * để đồng bộ realtime qua Yjs.
   *
   * @returns true nếu áp dụng thành công, false nếu targetText không tìm thấy
   */
  const handleApplyAuditFix = useCallback(
    (issue: UnifiedAuditIssue): boolean => {
      if (!issue.autoFixable && !issue.suggestion) return false;

      const suggestion = issue.suggestion || '';
      if (!suggestion.trim()) return false;

      const targetText = issue.targetText || '';
      if (!targetText) return false;

      // Xác định text target dựa trên activeStage:
      // - polished stage → sửa polishedTranslation
      // - raw stage → sửa rawTranslation
      const isPolishedStage = activeStage === 'polished';
      const currentText = isPolishedStage ? polishedTranslation : rawTranslation;

      // Kiểm tra targetText có tồn tại trong nội dung hiện tại
      if (currentText.indexOf(targetText) === -1) {
        showToast({
          message: 'Nội dung đã thay đổi, không thể áp dụng sửa nhanh, vui lòng chạy lại kiểm định.',
          type: 'warning',
        });
        return false;
      }

      // Thay thế lần xuất hiện đầu tiên
      const newText = currentText.replace(targetText, suggestion);

      // Gọi ĐÚNG CRDT-aware setter đã export
      if (isPolishedStage) {
        handlePolishedTranslationChange(newText);
      } else {
        handleRawTranslationChange(newText);
      }

      if (currentChapterId && activeProject.reviewQueue?.some((e) => e.chapterId === currentChapterId)) {
        const nextPolished = isPolishedStage ? newText : polishedTranslation;
        const nextRaw = isPolishedStage ? rawTranslation : newText;
        const effectiveText = nextPolished.trim() ? nextPolished : nextRaw;
        const detIssues = runDeterministicTranslationChecks({
          sourceText,
          translatedText: effectiveText,
          glossary: activeProject.glossary,
          includeStructureParity: true,
          chapterTitle,
        });
        const classification = classifyChapterDefect({
          sourceText,
          translatedText: effectiveText,
          qaIssues: detIssues,
          chapterTitle,
        });
        const prevEntry = activeProject.reviewQueue.find((e) => e.chapterId === currentChapterId);
        const reviewEntry = buildChapterReviewEntry({
          chapterId: currentChapterId,
          chapterTitle: chapterTitle || currentChapterId,
          sourceText,
          translatedText: effectiveText,
          classification,
          previousEntry: prevEntry,
        });
        const nextQueueState =
          classification.severity === 'clean' &&
          activeProject.translationQueueState?.failedIds?.includes(currentChapterId)
            ? {
                ...activeProject.translationQueueState,
                failedIds: activeProject.translationQueueState.failedIds.filter(
                  (id) => id !== currentChapterId
                ),
              }
            : activeProject.translationQueueState;
        onUpdateProject({
          ...activeProject,
          reviewQueue: upsertReviewEntry(activeProject.reviewQueue, reviewEntry, currentChapterId),
          ...(nextQueueState ? { translationQueueState: nextQueueState } : {}),
        });
      }

      showToast({
        message: 'Đã áp dụng sửa lỗi thành công.',
        type: 'success',
      });

      return true;
    },
    [
      activeStage,
      activeProject,
      chapterTitle,
      currentChapterId,
      onUpdateProject,
      polishedTranslation,
      rawTranslation,
      sourceText,
      handlePolishedTranslationChange,
      handleRawTranslationChange,
      showToast,
    ]
  );

  const handleSaveChapter = () => {
    const effectiveTrans = polishedTranslation.trim() ? polishedTranslation : rawTranslation;
    const detIssues =
      sourceText.trim() && effectiveTrans.trim()
        ? runDeterministicTranslationChecks({
            sourceText,
            translatedText: effectiveTrans,
            glossary: activeProject.glossary,
            includeStructureParity: true,
            chapterTitle,
          })
        : [];
    const parityDelta =
      sourceText.trim() && effectiveTrans.trim()
        ? analyzeStructureParity(sourceText, effectiveTrans).paragraphCountDelta
        : 0;
    const hasDetRawLeak = detIssues.some((i) => i.type === 'raw_leak');
    const remainingAiIssues = qaIssues.filter((iss) => {
      if (!iss || iss.source !== 'ai_critique' || iss.repaired) return false;
      const targetSnippet = iss.targetText?.trim();
      if (targetSnippet && !effectiveTrans.includes(targetSnippet)) return false;
      if ((iss.type === 'omission' || iss.type === 'addition') && parityDelta === 0) return false;
      if (iss.type === 'raw_leak' && !hasDetRawLeak) return false;
      return true;
    });
    const mergedQaIssues = mergeAndDeduplicateQaIssues({
      deterministicIssues: detIssues,
      aiIssues: remainingAiIssues,
      translatedText: effectiveTrans,
    });
    setQaIssues(mergedQaIssues);

    const result = saveOrUpdateChapter({
      currentChapterId,
      activeProject,
      sourceText,
      chapterTitle,
      rawTranslation,
      polishedTranslation,
      qaIssues: mergedQaIssues,
    });

    if (!result) {
      showToast({ message: "Không có nội dung để lưu.", type: 'warning' });
      return;
    }

    const classification = classifyChapterDefect({
      sourceText,
      translatedText: effectiveTrans,
      qaIssues: mergedQaIssues,
      chapterStatus: result.savedChapter.status,
      chapterTitle: result.savedChapter.title,
    });
    const prevEntry = (result.updatedProject.reviewQueue || []).find(
      (e) => e.chapterId === result.savedChapter.id
    );
    const nextEntry = buildChapterReviewEntry({
      chapterId: result.savedChapter.id,
      chapterTitle: result.savedChapter.title,
      sourceText,
      translatedText: effectiveTrans,
      classification,
      previousEntry: prevEntry,
    });

    const syncedReviewQueue = nextEntry
      ? upsertReviewEntry(result.updatedProject.reviewQueue, nextEntry, result.savedChapter.id)
      : removeReviewEntries(result.updatedProject.reviewQueue, [result.savedChapter.id]);
    const syncedQueueState =
      classification.severity === 'clean' &&
      result.updatedProject.translationQueueState?.failedIds?.includes(result.savedChapter.id)
        ? {
            ...result.updatedProject.translationQueueState,
            failedIds: result.updatedProject.translationQueueState.failedIds.filter(
              (id) => id !== result.savedChapter.id
            ),
          }
        : result.updatedProject.translationQueueState;

    const syncedProject: StoryProject = {
      ...result.updatedProject,
      ...(result.updatedProject.reviewQueue !== undefined || nextEntry !== null
        ? { reviewQueue: syncedReviewQueue }
        : {}),
      ...(syncedQueueState ? { translationQueueState: syncedQueueState } : {}),
    };

    if (result.isUpdate) {
      onUpdateProject(syncedProject);
      showToast({
        message: `Đã cập nhật thành công chương: "${result.savedChapter.title}"`,
        type: 'success',
      });
    } else {
      setCurrentChapterId(result.savedChapter.id);
      onUpdateProject(syncedProject);
      showToast({
        message: `Đã lưu trữ thành công chương: "${result.savedChapter.title}" vào bộ nhớ lưu trữ lịch sử dịch.`,
        type: 'success',
      });
    }
  };

  const handleApplyGlossaryToSource = () => {
    if (!sourceText.trim()) {
      showToast({ message: 'Chưa có văn bản tiếng Trung gốc để áp dụng!', type: 'warning' });
      return;
    }
    if (activeProject.glossary.length === 0) {
      showToast({ message: 'Từ điển dự án đang trống!', type: 'warning' });
      return;
    }

    let baseText = sourceText;
    if (isGlossaryApplied) {
      baseText = originalSourceText;
    } else {
      setOriginalSourceText(sourceText);
    }

    setIsApplyingGlossaryToSource(true);
    setApplyGlossarySourceCount(null);

    setTimeout(() => {
      const sortedGlossary = [...activeProject.glossary].sort(
        (a, b) => b.chinese.length - a.chinese.length
      );

      const glossaryMap = new Map<string, string>();
      const terms: string[] = [];

      sortedGlossary.forEach((item) => {
        if (item.chinese && item.vietnamese) {
          const cleanChinese = item.chinese.trim();
          if (countHanChars(cleanChinese) < 2) return;
          glossaryMap.set(cleanChinese, item.vietnamese.trim());
          terms.push(cleanChinese);
        }
      });

      let result = baseText;
      let replacedCount = 0;

      if (terms.length > 0) {
        const escapedTerms = terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        const pattern = new RegExp(escapedTerms.join('|'), 'g');
        const matchedTerms = new Set<string>();

        result = baseText.replace(pattern, (match) => {
          matchedTerms.add(match);
          return glossaryMap.get(match) || match;
        });

        replacedCount = matchedTerms.size;
      }

      setSourceText(result);
      setApplyGlossarySourceCount(replacedCount);
      setIsApplyingGlossaryToSource(false);
      setIsGlossaryApplied(true);
    }, 300);
  };

  const handleCopyText = useCallback((text: string, type: 'raw' | 'polished') => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    if (type === 'raw') {
      setCopiedRaw(true);
      setTimeout(() => setCopiedRaw(false), 2000);
    } else {
      setCopiedPolished(true);
      setTimeout(() => setCopiedPolished(false), 2000);
    }
  }, []);

  const toggleCheck = useCallback((idx: number) => {
    setSelectedSuggestions((prev) => ({
      ...prev,
      [idx]: !prev[idx],
    }));
  }, []);

  const handleLoadChapterById = useCallback(async (id: string) => {
    const selectedChapMeta = activeProject.chapters.find(c => c.id === id);
    if (selectedChapMeta) {
      const selectedChap = await getChapterFromDB(id);
      if (selectedChap) {
        setCurrentChapterId(id);
        setChapterTitle(selectedChap.title);
        setSourceText(selectedChap.sourceText);
        setOriginalSourceText(selectedChap.sourceText);
        setIsGlossaryApplied(false);
        setRawTranslation(selectedChap.rawTranslation || '');
        setPolishedTranslation(selectedChap.polishedTranslation || '');
        setQaIssues(selectedChap.qaIssues || []);
        setSuggestions([]);
        setSelectedSuggestions({});
        setErrorMessage(null);
        setAutoDiscoveredTerms([]);

        // T013: Đồng bộ metadata và các bản dịch vào CRDT
        crdt.updateMetadata?.({
          title: selectedChap.title,
          sourceText: selectedChap.sourceText,
          status: selectedChap.status,
          paragraphs: selectedChap.paragraphs,
          translatedLines: selectedChap.translatedLines,
        });
        if (selectedChap.rawTranslation) {
          crdt.updateRawTranslation?.(selectedChap.rawTranslation);
        }
        if (selectedChap.polishedTranslation) {
          crdt.updatePolishedTranslation?.(selectedChap.polishedTranslation);
        }
      }
    }
  }, [activeProject, crdt]);

  const visibleGlossary = useMemo(() => {
    let list = activeProject.glossary;
    if (onlyShowMatching && deferredSourceText.trim()) {
      list = list.filter(item =>
        item.chinese && deferredSourceText.includes(item.chinese)
      );
    }
    if (glossarySearch.trim()) {
      const q = glossarySearch.toLowerCase();
      list = list.filter(item =>
        item.chinese.toLowerCase().includes(q) ||
        item.vietnamese.toLowerCase().includes(q) ||
        (item.pinyin && item.pinyin.toLowerCase().includes(q))
      );
    }
    return list.slice(0, GLOSSARY_LIMITS.WORKSPACE_GLOSSARY_VISIBLE_LIMIT);
  }, [activeProject.glossary, onlyShowMatching, deferredSourceText, glossarySearch]);

  const untranslatedChapters = useMemo(() => {
    return activeProject.chapters.filter(c =>
      c.status !== 'completed'
    );
  }, [activeProject.chapters]);

  return {
    activeChapterIndex,
    setActiveChapterIndex,
    currentChapterId,
    sourceText,
    setSourceText: handleSourceTextChange,
    originalSourceText,
    setOriginalSourceText,
    isGlossaryApplied,
    setIsGlossaryApplied,
    isExtractionEnabled,
    setIsExtractionEnabled,
    rawTranslation,
    setRawTranslation: handleRawTranslationChange,
    polishedTranslation,
    setPolishedTranslation: handlePolishedTranslationChange,
    additionalInstructions,
    setAdditionalInstructions: handleAdditionalInstructionsChange,
    chapterTitle,
    setChapterTitle: handleChapterTitleChange,
    qaIssues,
    hakoIssues,
    isCheckingQa,
    glossarySearch,
    setGlossarySearch,
    onlyShowMatching,
    setOnlyShowMatching,
    isEditingMetadata,
    setIsEditingMetadata,
    editTitle,
    setEditTitle,
    editAuthor,
    setEditAuthor,
    editGenre,
    setEditGenre,
    editTone,
    setEditTone,
    editDescription,
    setEditDescription,
    stagedMetadataGlossary,
    setStagedMetadataGlossary,
    metadataGenreError,
    metadataToneError,
    setMetadataGenreError,
    setMetadataToneError,
    showToast,
    importFileRef,
    importedFileName,
    parsedImportChapters,
    importMode,
    setImportMode,
    importSplitMethod,
    isParsingImportFile,
    isAnalyzing,
    isTranslating,
    isPolishing,
    copiedRaw,
    copiedPolished,
    errorMessage,
    autoDiscoveredTerms,
    isApplyingGlossaryToSource,
    applyGlossarySourceCount,
    suggestions,
    selectedSuggestions,
    setSelectedSuggestions,
    activeStage,
    setActiveStage,
    crdt,
    visibleGlossary,
    untranslatedChapters,
    handleOpenEditModal,
    handleImportRawFileChange,
    handleToggleImportSplitMethod,
    handleSaveMetadata,
    handleLoadExample,
    handleAnalyzeGlossary,
    handleImportSuggestions,
    handleTranslateRaw,
    handlePolishTranslation,
    handleRunAiQaCritique,
    handleRepairCriticalQaIssues,
    handleRunHakoScan,
    handleSaveChapter,
    handleApplyGlossaryToSource,
    handleCopyText,
    toggleCheck,
    handleLoadChapterById,
    handleApplyAuditFix,
  };
}
