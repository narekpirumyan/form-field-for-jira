import { describe, expect, it } from 'vitest';
import { TEXT_LIMIT, tooLongAnswers } from '../../src/shared/evaluate.js';
import { MAX_RECEIPT_BYTES, receiptBytes, utf8Length } from '../../src/shared/receipt.js';

const def = { questions: [{ id: 'q1', field: 'a' }, { id: 'q2', field: 'b' }, { id: 'q3', field: 'c' }] };

describe('length limits (slice 2)', () => {
  it('U-LIM-01 a string answer over 255 characters is too long, 255 is not', () => {
    expect(TEXT_LIMIT).toBe(255);
    expect(tooLongAnswers(def, { a: 'x'.repeat(255) })).toEqual([]);
    expect(tooLongAnswers(def, { a: 'x'.repeat(256) }).map((q) => q.id)).toEqual(['q1']);
  });
  it('U-LIM-02 a list item over 255 characters is too long; ids and ADF are not checked', () => {
    expect(tooLongAnswers(def, { b: ['ok', 'y'.repeat(256)], c: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'z'.repeat(999) }] }] } }).map((q) => q.id)).toEqual(['q2']);
    expect(tooLongAnswers(def, { b: [{ id: 'x'.repeat(300) }] })).toEqual([]);
    expect(tooLongAnswers(undefined, { a: 'x'.repeat(999) })).toEqual([]);
  });
  it('U-LIM-03 utf8Length counts bytes', () => {
    expect(utf8Length('abc')).toBe(3);
    expect(utf8Length('é')).toBe(2);
    expect(utf8Length('€')).toBe(3);
    expect(utf8Length('😀')).toBe(4);
  });
  it('U-LIM-04 receiptBytes measures the serialized receipt', () => {
    expect(MAX_RECEIPT_BYTES).toBe(32768);
    expect(receiptBytes({ ff: 1 })).toBe(8);
  });
});
