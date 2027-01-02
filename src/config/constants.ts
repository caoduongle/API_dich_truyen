/**
 * Hệ thống Hằng số Toàn cục Dùng chung (Global Shared Constants)
 * Quản lý tập trung mọi ngưỡng, kích thước buffer, thời gian chờ và giới hạn của hệ thống.
 */


// --- CẤU HÌNH DỊCH THUẬT & TRÍ TUỆ NHÂN TẠO (AI SERVICE CONFIG) ---
export const AI_SERVICE_CONFIG = {
  /**
   * Khoảng cách tối thiểu giữa 2 request liên tiếp trên cùng 1 API key (4620ms ~ 13 req/phút)
   * Giúp tránh lỗi Rate Limit (429) của gói miễn phí Gemini (15 RPM).
   */
  MIN_REQUEST_INTERVAL_PER_KEY_MS: 4620,
  /** Thời gian ngắt mạch (circuit breaker cooldown) khi API key gặp lỗi cạn quota: 5 phút */
  BLACKLIST_COOLDOWN_MS: 5 * 60 * 1000,
  /** Số lần thử lại tối đa khi gặp lỗi quá tải máy chủ AI (503 Overloaded) */
  MAX_OVERLOAD_RETRIES: 2,
  /** Chu kỳ chạy dọn dẹp các key hết hạn / hết thời gian ngắt mạch: 10 phút */
  CLEANUP_INTERVAL_MS: 10 * 60 * 1000,
  /** Ngưỡng thời gian coi một API key không còn hoạt động: 30 phút */
  STALE_KEY_THRESHOLD_MS: 30 * 60 * 1000,
  /** Thời gian sống của cache phân đoạn dịch (phút) */
  CHUNK_CACHE_TTL_MINUTES: 60,
} as const;

// --- CẤU HÌNH CHỜ HỒI PHỤC HẠN MỨC TẠM THỜI (RATE LIMIT RECOVERY) ---
export const RATE_LIMIT_RECOVERY_CONFIG = {
  /** Ngưỡng tối đa tự động chờ hồi phục RPM cho 1 lần tạm nghỉ (120 giây) */
  MAX_AUTO_WAIT_COOLDOWN_MS: 120_000,
  /** Số lần tự động chờ hồi phục RPM mặc định trên cùng một chương trước khi dừng */
  MAX_COOLDOWN_WAITS_PER_CHAPTER: 12,
  /** Tổng thời gian chờ hồi phục RPM tối đa cho một lượt gọi AI logic (5 phút) */
  MAX_TOTAL_RPM_WAIT_MS_PER_CALL: 300_000,
  /** Khoảng đệm cộng thêm vào retryDelay do nhà cung cấp trả về để tránh chạm mép (1.5 giây) */
  RETRY_DELAY_SAFETY_BUFFER_MS: 1_500,
  /** Khoảng giãn cách tối thiểu giữa các lượt tỉnh dậy sau cooldown RPM (tránh thundering herd) */
  WAKEUP_STAGGER_MS: 250,
  /** Ngân sách luồng mặc định khi chia nhỏ phân đoạn cứu nguy (tuần tự tránh nổ 2 -> 4 -> 8) */
  DEFAULT_RESCUE_SPLIT_CONCURRENCY: 1,
} as const;

// --- CẤU HÌNH HIỆU QUẢ REQUEST & NGÂN SÁCH MỖI CHƯƠNG (FEATURE 185) ---
export const REQUEST_EFFICIENCY_CONFIG = {
  /** Số lượt xoay khóa tối đa khi gặp phản hồi STOP rỗng (tối đa 2 HTTP attempts thay vì xoay cả 8 khóa) */
  EMPTY_RESPONSE_MAX_KEY_RETRIES: 1,
  /** Ngân sách request HTTP mặc định cho mỗi chương (gồm dịch thô, chuốt văn, QA, sửa lỗi) */
  DEFAULT_CHAPTER_REQUEST_BUDGET: 12,
  /** Ngưỡng tối thiểu người dùng được đặt cho ngân sách request/chương */
  MIN_CHAPTER_REQUEST_BUDGET: 4,
  /** Ngưỡng tối đa người dùng được đặt cho ngân sách request/chương */
  MAX_CHAPTER_REQUEST_BUDGET: 40,
  /** Độ sâu chia nhỏ tối đa khi gặp CONTENT_BLOCKED (chặn cây 1 -> 2 -> 4 -> 8) */
  CONTENT_BLOCKED_MAX_SPLIT_DEPTH: 1,
  /** Ngưỡng tiền phân đoạn GĐ1 (token CN) cho model dòng flash-lite */
  FLASH_LITE_RAW_PRESPLIT_TOKENS: 1350,
  /** Ngưỡng tiền phân đoạn GĐ1 (số đoạn) cho model dòng flash-lite */
  FLASH_LITE_RAW_PRESPLIT_PARAGRAPHS: 65,
  /** Ngưỡng tiền phân đoạn GĐ2 (token CN) cho model dòng flash-lite */
  FLASH_LITE_POLISH_SOURCE_PRESPLIT_TOKENS: 1200,
  /** Ngưỡng tiền phân đoạn GĐ2 (token VI) cho model dòng flash-lite */
  FLASH_LITE_POLISH_RAW_PRESPLIT_TOKENS: 1500,
  /** Ngưỡng tiền phân đoạn GĐ2 (số đoạn) cho model dòng flash-lite */
  FLASH_LITE_POLISH_PRESPLIT_PARAGRAPHS: 65,
  /** Ngưỡng tiền phân đoạn GĐ1 mặc định cho model tiêu chuẩn */
  DEFAULT_RAW_PRESPLIT_TOKENS: 2000,
  /** Ngưỡng tiền phân đoạn GĐ1 (số đoạn) mặc định cho model tiêu chuẩn */
  DEFAULT_RAW_PRESPLIT_PARAGRAPHS: 100,
  /** Ngưỡng tiền phân đoạn GĐ2 (token CN) mặc định cho model tiêu chuẩn */
  DEFAULT_POLISH_SOURCE_PRESPLIT_TOKENS: 1500,
  /** Ngưỡng tiền phân đoạn GĐ2 (token VI) mặc định cho model tiêu chuẩn */
  DEFAULT_POLISH_RAW_PRESPLIT_TOKENS: 1800,
  /** Ngưỡng tiền phân đoạn GĐ2 (số đoạn) mặc định cho model tiêu chuẩn */
  DEFAULT_POLISH_PRESPLIT_PARAGRAPHS: 100,
  /** Số phân đoạn tiền chia tối đa cho chương mật độ cao / ngoại cỡ */
  MAX_PRESPLIT_PARTS: 6,
  /** Số request tối thiểu dự phòng cho GĐ3 QA trước khi cho phép chạy GĐ2 lượt 2+ */
  QA_BUDGET_RESERVE_BEFORE_SECONDARY_POLISH: 1,
  /** Giới hạn token đầu ra mặc định khi gọi Gemini API */
  DEFAULT_MAX_OUTPUT_TOKENS: 8192,
  /** Giới hạn token đầu ra mặc định cho model có thinking (tránh thought ăn hết ngân sách JSON) */
  THINKING_MODEL_MAX_OUTPUT_TOKENS: 16384,
} as const;

// --- GIỚI HẠN XỬ LÝ TỪ ĐIỂN (GLOSSARY LIMITS) ---
export const GLOSSARY_LIMITS = {
  /** Giới hạn ký tự gửi đến AI khi phân tích trích xuất thực thể/nhân vật từ văn bản truyện */
  MAX_CHARS_FOR_GLOSSARY_ANALYSIS: 8000,
  /** Giới hạn ký tự phần văn xuôi quy tắc gửi đến AI khi phân tích cẩm nang dịch thuật (.md) */
  MAX_CHARS_FOR_GUIDELINES_ANALYSIS: 24000,
  /** Kích thước tệp cẩm nang (.md/.txt) tối đa cho phép tải lên (5MB) */
  MAX_GUIDELINES_UPLOAD_BYTES: 5 * 1024 * 1024,
  /** Số lượng từ vựng tối đa hiển thị nhanh trên thanh công cụ bàn dịch */
  WORKSPACE_GLOSSARY_VISIBLE_LIMIT: 100,
  /** Kích thước phân trang mặc định trong bảng từ điển */
  DEFAULT_PAGE_SIZE: 20,
} as const;

// --- CẤU HÌNH GIAO DIỆN NGƯỜI DÙNG (UI & VIRTUAL LIST CONFIG) ---
export const UI_CONFIG = {
  /** Chiều cao của mỗi dòng chương trong danh sách ảo (px) */
  VIRTUAL_LIST_ITEM_HEIGHT: 72,
  /** Chiều cao khung nhìn cuộn của danh sách chương ảo (px) */
  VIRTUAL_LIST_CONTAINER_HEIGHT: 400,
  /** Số item đệm trước/sau vùng nhìn thấy của danh sách ảo */
  VIRTUAL_LIST_OVERSCAN: 10,
  /** Thời gian hiển thị mặc định của thông báo Toast (ms) */
  TOAST_DEFAULT_DURATION_MS: 4000,
  /** Thời gian hiển thị Toast có nút Undo (ms) */
  TOAST_UNDO_DURATION_MS: 6000,
} as const;

// --- CẤU HÌNH LƯU TRỮ TRÌNH DUYỆT (STORAGE CONFIG) ---
export const STORAGE_CONFIG = {
  /** Tỷ lệ phần trăm dung lượng đĩa đã dùng kích hoạt cảnh báo người dùng (80%) */
  NEAR_LIMIT_PERCENT: 80,
  /** Dung lượng trống tối thiểu kích hoạt cảnh báo (100MB) */
  NEAR_LIMIT_MIN_BYTES: 100 * 1024 * 1024,
  /** Tên cơ sở dữ liệu IndexedDB */
  DB_NAME: 'ai-story-translator-db',
  /** Phiên bản schema cơ sở dữ liệu IndexedDB hiện tại */
  DB_VERSION: 5,
} as const;
