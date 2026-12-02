import { describe, expect, it } from 'vitest';
import { between, formatPageSelection, parsePageRange } from './pageSelection';

describe('parsePageRange', () => {
  it('reads pages and ranges, sorted and without repeats', () => {
    expect(parsePageRange('1-3, 7, 9-10', 20)).toEqual({ ok: true, pages: [1, 2, 3, 7, 9, 10] });
    expect(parsePageRange(' 7 , 2-3 ,3', 20)).toEqual({ ok: true, pages: [2, 3, 7] });
    expect(parsePageRange('4 5;6', 20)).toEqual({ ok: true, pages: [4, 5, 6] });
    expect(parsePageRange('2–4', 20)).toEqual({ ok: true, pages: [2, 3, 4] });
  });

  it('says what is wrong', () => {
    expect(parsePageRange('  ', 20)).toEqual({ ok: false, error: { code: 'empty' } });
    for (const text of ['0', 'a', '3-1', '1-', '-2', '1-2-3', '1.5']) {
      expect(parsePageRange(text, 20), text).toMatchObject({ ok: false, error: { code: 'syntax' } });
    }
    expect(parsePageRange('18-25', 20)).toEqual({ ok: false, error: { code: 'outside', page: 25, total: 20 } });
  });

  it('keeps to the page limit without building a huge list', () => {
    expect(parsePageRange('1-11', 100, 10)).toEqual({ ok: false, error: { code: 'tooMany', max: 10 } });
    expect(parsePageRange('1-5, 20-25', 100, 10)).toEqual({ ok: false, error: { code: 'tooMany', max: 10 } });
    expect(parsePageRange('1-9999999', 9999999, 10)).toEqual({ ok: false, error: { code: 'tooMany', max: 10 } });
    expect(parsePageRange('1-10', 100, 10)).toMatchObject({ ok: true });
  });
});

describe('formatPageSelection', () => {
  it('joins runs into ranges', () => {
    expect(formatPageSelection([1, 2, 3, 7, 9, 10])).toBe('1-3,7,9-10');
    expect(formatPageSelection([10, 2, 3, 3])).toBe('2-3,10');
    expect(formatPageSelection([5])).toBe('5');
    expect(formatPageSelection([])).toBe('');
    expect(formatPageSelection([1, 2, 4], ', ')).toBe('1-2, 4');
  });

  it('round-trips with parsePageRange', () => {
    const pages = [1, 2, 3, 8, 12, 13];
    expect(parsePageRange(formatPageSelection(pages), 20)).toEqual({ ok: true, pages });
  });
});

describe('between', () => {
  it('is inclusive and works either way round', () => {
    expect(between(3, 5)).toEqual([3, 4, 5]);
    expect(between(5, 3)).toEqual([3, 4, 5]);
    expect(between(4, 4)).toEqual([4]);
  });
});
