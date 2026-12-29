/**
 * Bounded Concurrency Utility
 * Điều phối thực thi tác vụ song song có kiểm soát giới hạn, giữ nguyên thứ tự kết quả
 */

export async function mapWithConcurrencyLimit<T, R>(
  items: T[],
  limit: number = 2,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (!items || items.length === 0) {
    return [];
  }

  const snapshot = Array.from(items);
  const effectiveLimit = Math.max(1, Math.floor(limit || 2));
  if (effectiveLimit >= snapshot.length) {
    return Promise.all(snapshot.map((item, index) => worker(item, index)));
  }

  const results: R[] = new Array(snapshot.length);
  const completedMask: boolean[] = new Array(snapshot.length).fill(false);
  let nextIndex = 0;
  let activeError: unknown = null;

  async function runner(): Promise<void> {
    while (nextIndex < snapshot.length) {
      if (activeError) break;
      const currentIndex = nextIndex++;
      try {
        const res = await worker(snapshot[currentIndex], currentIndex);
        results[currentIndex] = res;
        completedMask[currentIndex] = true;
      } catch (err) {
        activeError = err;
        throw err;
      }
    }
  }

  const poolSize = Math.min(effectiveLimit, snapshot.length);
  const workers: Promise<void>[] = [];
  for (let i = 0; i < poolSize; i++) {
    workers.push(runner());
  }

  await Promise.all(workers);

  const missingSlot = completedMask.indexOf(false);
  if (missingSlot !== -1) {
    throw new Error(
      `CONCURRENCY_SLOT_INCOMPLETE: Phân đoạn tại chỉ mục ${missingSlot} chưa hoàn tất khi hợp nhất.`
    );
  }

  return results;
}
