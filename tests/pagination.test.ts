import { describe, expect, it } from 'vitest';
import { computeWindow, pageButtons } from '@/lib/pagination';

describe('computeWindow', () => {
  it('first, middle and last page of 101 rows at 25 per page', () => {
    expect(computeWindow(101, 1, 25)).toMatchObject({ page: 1, totalPages: 5, startIndex: 0, endIndex: 25, from: 1, to: 25 });
    expect(computeWindow(101, 3, 25)).toMatchObject({ startIndex: 50, endIndex: 75, from: 51, to: 75 });
    expect(computeWindow(101, 5, 25)).toMatchObject({ startIndex: 100, endIndex: 101, from: 101, to: 101 });
  });
  it('an empty list is page 1 of 1 and shows 0 rows (never "Page 1 of 0")', () => {
    expect(computeWindow(0, 1, 25)).toMatchObject({ page: 1, totalPages: 1, from: 0, to: 0, startIndex: 0, endIndex: 0 });
  });
  it('clamps a page that no longer exists after the list shrinks (e.g. filtering)', () => {
    expect(computeWindow(30, 9, 25)).toMatchObject({ page: 2, from: 26, to: 30 });
    expect(computeWindow(30, -4, 25).page).toBe(1);
    expect(computeWindow(30, NaN, 25).page).toBe(1);
  });
  it('falls back to a sane page size for bad input', () => {
    expect(computeWindow(100, 1, 0).pageSize).toBe(25);
    expect(computeWindow(100, 1, NaN).pageSize).toBe(25);
  });
  it('an exact multiple has no empty trailing page', () => {
    expect(computeWindow(50, 1, 25).totalPages).toBe(2);
  });
});

describe('pageButtons', () => {
  it('shows every page when there are few', () => {
    expect(pageButtons(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageButtons(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
  it('collapses long ranges with gaps and always keeps first and last', () => {
    expect(pageButtons(1, 20)).toEqual([1, 2, null, 20]);
    expect(pageButtons(10, 20)).toEqual([1, null, 9, 10, 11, null, 20]);
    expect(pageButtons(20, 20)).toEqual([1, null, 19, 20]);
  });
});
