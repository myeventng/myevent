// Pure paging maths shared by every list table, kept free of React so it can be unit tested.

export const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 25;

export type PageWindow = {
  page: number; // clamped, 1-based
  pageSize: number;
  totalItems: number;
  totalPages: number; // at least 1, so "Page 1 of 1" instead of "Page 1 of 0"
  startIndex: number; // inclusive, 0-based
  endIndex: number; // exclusive
  from: number; // 1-based for display; 0 when empty
  to: number;
};

export function computeWindow(totalItems: number, page: number, pageSize: number): PageWindow {
  const size = Number.isFinite(pageSize) && pageSize > 0 ? Math.floor(pageSize) : DEFAULT_PAGE_SIZE;
  const total = Math.max(0, Math.floor(totalItems) || 0);
  const totalPages = Math.max(1, Math.ceil(total / size));
  const p = Math.min(Math.max(1, Math.floor(page) || 1), totalPages);
  const startIndex = (p - 1) * size;
  const endIndex = Math.min(startIndex + size, total);
  return { page: p, pageSize: size, totalItems: total, totalPages, startIndex, endIndex, from: total === 0 ? 0 : startIndex + 1, to: endIndex };
}

/** Page numbers to show, with null for a gap: 1 … 4 5 [6] 7 8 … 20 */
export function pageButtons(current: number, totalPages: number, siblings = 1): Array<number | null> {
  if (totalPages <= 5 + siblings * 2) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const left = Math.max(2, current - siblings);
  const right = Math.min(totalPages - 1, current + siblings);
  const out: Array<number | null> = [1];
  if (left > 2) out.push(null);
  for (let i = left; i <= right; i++) out.push(i);
  if (right < totalPages - 1) out.push(null);
  out.push(totalPages);
  return out;
}
