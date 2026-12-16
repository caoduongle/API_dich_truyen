/**
 * Types for AI Chinese-Vietnamese Story Translator (Full Merged Version)
 * Combines: 2-phase AI translation + parallel line view + deduplication queue
 */

export type GlossaryType = 'character' | 'location' | 'term' | 'phrase' | 'other';

export type CharacterGender = 'male' | 'female' | 'neutral' | 'unknown';

export interface CharacterRelationRule {
    /** Tên tiếng Trung, tên tiếng Việt hoặc vai trò của đối phương */
    targetName: string;
    /** Đại từ nhân vật này tự xưng với đối phương */
    selfPronoun: string;
    /** Đại từ nhân vật này gọi đối phương */
    targetPronoun: string;
    /** Ghi chú hoàn cảnh áp dụng tùy chọn */
    note?: string;
}

export interface CharacterProfile {
    /** Giới tính nhân vật để cố định đại từ ngôi thứ 3 và xưng hô */
    gender?: CharacterGender;
    /** Ngôi tự xưng mặc định khi nói chuyện chung */
    defaultSelfPronoun?: string;
    /** Đại từ ngôi thứ 3 trong lời dẫn tự sự */
    defaultNarrativePronoun?: string;
    /** Danh sách quy tắc xưng hô cụ thể với các nhân vật/vai trò khác */
    relations?: CharacterRelationRule[];
}

export interface GlossaryItem {
    id: string;
    chinese: string;      // Original Chinese characters, e.g. "萧炎"
    pinyin: string;       // Pinyin/Sino-Vietnamese equivalent, e.g. "Tiêu Viêm"
    vietnamese: string;   // Final polished Vietnamese translation or custom rename
    type: GlossaryType;   // Item category
    note: string;         // Explanation or role
    createdAt?: string;   // ISO timestamp
    sourceChapter?: string;
    sourceParagraph?: string;
    sourceChapterId?: string;
    origin?: 'guideline' | 'scanned' | 'manual';
    variants?: string[];  // Traditional/Simplified variants under canonicalization
    needsReview?: boolean;
    isPinned?: boolean;
    characterProfile?: CharacterProfile;
}

/**
 * Pending glossary item — holds items flagged as duplicates during import/extraction.
 * User must review and confirm/discard before they enter the main glossary.
 */
export interface PendingGlossaryItem {
    id: string;
    chinese: string;
    pinyin: string;
    vietnamese: string;
    type: GlossaryType;
    note: string;
    reason: 'Duplicate Chinese' | 'Duplicate Vietnamese' | 'Duplicate Both' | 'AI trích xuất nghi ngờ hallucinate';
    originalValue?: string; // value of the duplicate already in the main glossary
    importedAt: string;
    needsReview?: boolean;
    sourceChapterId?: string;
    isPinned?: boolean;
    characterProfile?: CharacterProfile;
}

export type ChapterStatus = 'not_started' | 'in_progress' | 'completed';

// Trạng thái đồng bộ giữa chương trong app và chương đã đăng trên ZumiNovel.
// 'never_published' = chưa từng đăng; 'synced' = bản trên Zumi khớp bản dịch mới nhất;
// 'out_of_date' = chương đã đăng nhưng bản dịch local đã sửa sau đó; 'error' = lần đăng/cập nhật gần nhất thất bại.
export type ZuminovelSyncStatus = 'never_published' | 'synced' | 'out_of_date' | 'error';

export type QaIssueType =
    | 'omission'
    | 'addition'
    | 'repetition'
    | 'terminology'
    | 'mistranslation'
    | 'pronoun'
    | 'raw_leak'
    | 'other';

export interface ChapterQaIssue {
    type: QaIssueType;
    severity: 'critical' | 'warning' | 'info';
    targetText: string;
    description: string;
    paragraphIndex?: number;
    source?: 'deterministic' | 'ai_critique';
    expectedTerm?: { chinese: string; vietnamese: string };
    repaired?: boolean;
}

export interface ChapterMetadata {
    id: string;
    title: string;
    status: ChapterStatus;
    createdAt: string;
    updatedAt: string;
    zuminovelChapterId?: string;
    zuminovelSyncStatus?: ZuminovelSyncStatus;
    qaIssues?: ChapterQaIssue[];
}

export interface Chapter {
    id: string;
    title: string;
    projectId?: string;           // Parent project ID for indexing
    // --- Full-chapter 2-phase translation (primary workflow) ---
    sourceText: string;           // Original Chinese text block

    processedSourceText?: string; // sourceText after glossary pre-replacement (used by auto-translator if set)
    rawTranslation: string;       // Phase 1: raw translation
    polishedTranslation: string;  // Phase 2: polished literary output
    // --- Parallel line-by-line view (secondary/export helper) ---
    paragraphs: string[];       // sourceText split into paragraphs
    translatedLines: string[];  // Matching Vietnamese for each paragraph
    status: ChapterStatus;
    createdAt: string;
    updatedAt: string;
    // --- ZumiNovel publish integration (optional, additive) ---
    zuminovelChapterId?: string;         // ID chương trên ZumiNovel sau lần đăng đầu tiên
    zuminovelSyncStatus?: ZuminovelSyncStatus;
    zuminovelPublishedAt?: string;       // ISO timestamp lần đăng/cập nhật thành công gần nhất
    // --- QA Critique results (optional, additive) ---
    qaIssues?: ChapterQaIssue[];
}

export interface StoryProject {
    id: string;
    title: string;
    author: string;
    genre: string;        // e.g. Tiên Hiệp, Võ Hiệp, Ngôn Tình, Đô Thị, Khoa Huyễn, Huyền Huyễn
    tone: string;         // Translation tone
    description: string;
    additionalInstructions?: string; // Persistent custom instructions for polishing phase
    glossary: GlossaryItem[];
    pendingGlossary: PendingGlossaryItem[];  // Deduplication verification queue
    chapters: ChapterMetadata[];
    createdAt: string;
    updatedAt?: string;
    driveFolderId?: string;
    driveFileId?: string;
    driveStorageFormat?: 'monolithic' | 'granular' | 'bundle';
    // --- ZumiNovel publish integration (optional, additive) ---
    zuminovelNovelId?: string;       // ID truyện trên ZumiNovel sau khi liên kết
    zuminovelNovelSlug?: string;     // Slug truyện trên ZumiNovel (dùng khi gọi API)
    zuminovelNovelTitle?: string;    // Tên hiển thị cache lại từ lúc liên kết, chỉ để hiển thị UI
    isShared?: boolean;
    isOwner?: boolean;
    collaborators?: Array<{
        permissionId: string;
        emailAddress: string;
        displayName?: string;
        role: 'writer' | 'reader' | 'owner';
        photoLink?: string;
    }>;
    translationQueueState?: {
        queueIds: string[];
        currentIndex: number;
        mode: string;
        skipFailedChapters?: boolean;
        failedIds?: string[];
    };
    glossaryScanQueueState?: {
        failedIds?: string[];
        lastScanRange?: { start: number; end: number } | null;
    };
    ignoredDuplicatePairs?: string[];
    /** Danh sách chương cần rà soát bền vững (additive, Feature 178) */
    reviewQueue?: ChapterReviewEntry[];
}

export type ChapterDefectSeverity = 'severe' | 'local' | 'clean';

export type ChapterReviewStatus =
    | 'pending_auto_repair'
    | 'needs_human_review'
    | 'severe_retranslate';

export type ReviewDefectType =
    | QaIssueType
    | 'partial_fallback'
    | 'empty_output'
    | 'execution_error';

export interface DefectTypeCount {
    type: ReviewDefectType;
    count: number;
    label: string;
}

export interface ChapterReviewEntry {
    chapterId: string;
    chapterTitle: string;
    severity: 'severe' | 'local';
    status: ChapterReviewStatus;
    defectSummary: string;
    defectCounts: DefectTypeCount[];
    affectedParagraphIndices: number[];
    firstTargetSnippet?: string;
    unresolvedCriticalCount: number;
    detectedAt: string;
    updatedAt: string;
    contentFingerprint: string;
    autoRepairAttempts: number;
    lastFailureReason?: string;
}

// ---- API Request/Response types ----

export interface AnalyzeGlossaryRequest {
    text: string;
}

export interface AnalyzeGlossaryResponse {
    suggestions: Omit<GlossaryItem, 'id'>[];
}

export interface TranslateRawRequest {
    text: string;
    genre: string;
    tone: string;
    glossary: GlossaryItem[];
}

export interface TranslateRawResponse {
    rawTranslation: string;
    discoveredEntities: Omit<GlossaryItem, 'id'>[];
    isPartial?: boolean;
}

export interface PolishTranslationRequest {
    sourceText: string;
    rawTranslation: string;
    genre: string;
    tone: string;
    glossary: GlossaryItem[];
    additionalInstructions?: string;
}

export interface PolishTranslationResponse {
    polishedTranslation: string;
    newlyDiscoveredDuringPolish?: Omit<GlossaryItem, 'id'>[];
    isPartial?: boolean;
}