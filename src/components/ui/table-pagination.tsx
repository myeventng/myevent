'use client';

import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS, computeWindow, pageButtons } from '@/lib/pagination';

/**
 * Client-side paging for a list that is already in memory (after search / filters).
 * `resetKey` should change whenever the filters change, so the table jumps back to page 1.
 */
export function usePagination<T>(items: T[], opts: { pageSize?: number; resetKey?: unknown } = {}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(opts.pageSize ?? DEFAULT_PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [opts.resetKey]);

  const window = useMemo(() => computeWindow(items.length, page, pageSize), [items.length, page, pageSize]);
  const pageItems = useMemo(() => items.slice(window.startIndex, window.endIndex), [items, window.startIndex, window.endIndex]);

  return {
    pageItems,
    window,
    setPage,
    setPageSize: (n: number) => {
      setPageSize(n);
      setPage(1);
    },
  };
}

type Controls = Pick<ReturnType<typeof usePagination>, 'window' | 'setPage' | 'setPageSize'>;

export function TablePagination({ window: w, setPage, setPageSize, label = 'items', className = '' }: Controls & { label?: string; className?: string }) {
  if (w.totalItems === 0) return null;
  const small = w.totalItems <= Math.min(...PAGE_SIZE_OPTIONS);
  return (
    <div className={`flex flex-col gap-3 pt-4 sm:flex-row sm:items-center sm:justify-between ${className}`}>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        Showing {w.from}–{w.to} of {w.totalItems} {label}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {!small && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="hidden sm:inline">Rows</span>
            <Select value={String(w.pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
              <SelectTrigger className="h-8 w-[72px]" aria-label="Rows per page">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZE_OPTIONS.map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        {w.totalPages > 1 && (
          <nav className="flex items-center gap-1" aria-label="Pagination">
            <Button variant="outline" size="icon" className="h-8 w-8" disabled={w.page <= 1} onClick={() => setPage(1)} aria-label="First page">
              <ChevronsLeft className="h-4 w-4" />
            </Button>
            <Button variant="outline" size="icon" className="h-8 w-8" disabled={w.page <= 1} onClick={() => setPage(w.page - 1)} aria-label="Previous page">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            {pageButtons(w.page, w.totalPages).map((p, i) =>
              p === null ? (
                <span key={`gap-${i}`} className="px-1 text-muted-foreground">…</span>
              ) : (
                <Button
                  key={p}
                  variant={p === w.page ? 'default' : 'outline'}
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setPage(p)}
                  aria-label={`Page ${p}`}
                  aria-current={p === w.page ? 'page' : undefined}
                >
                  {p}
                </Button>
              ),
            )}
            <Button variant="outline" size="icon" className="h-8 w-8" disabled={w.page >= w.totalPages} onClick={() => setPage(w.page + 1)} aria-label="Next page">
              <ChevronRight className="h-4 w-4" />
            </Button>
            <Button variant="outline" size="icon" className="h-8 w-8" disabled={w.page >= w.totalPages} onClick={() => setPage(w.totalPages)} aria-label="Last page">
              <ChevronsRight className="h-4 w-4" />
            </Button>
          </nav>
        )}
      </div>
    </div>
  );
}
