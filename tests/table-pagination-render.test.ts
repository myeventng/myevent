import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TablePagination } from '@/components/ui/table-pagination';
import { computeWindow } from '@/lib/pagination';

const noop = () => {};
const html = (total: number, page = 1, size = 25) =>
  renderToStaticMarkup(
    createElement(TablePagination, { window: computeWindow(total, page, size), setPage: noop, setPageSize: noop, label: 'orders' }),
  );

describe('<TablePagination>', () => {
  it('renders nothing for an empty list', () => {
    expect(html(0)).toBe('');
  });
  it('shows the range and count', () => {
    expect(html(101, 3)).toContain('Showing 51–75 of 101 orders');
  });
  it('has no page buttons when everything fits on one page', () => {
    const h = html(8);
    expect(h).toContain('Showing 1–8 of 8 orders');
    expect(h).not.toContain('Next page');
  });
  it('marks the current page and disables Previous on the first page', () => {
    const h = html(101, 1);
    expect(h).toContain('aria-current="page"');
    expect(h).toMatch(/disabled=""[^>]*aria-label="Previous page"|aria-label="Previous page"[^>]*disabled=""/);
  });
});
