import { describe, expect, it } from 'vitest';
import { D1_MAX_BOUND_PARAMS, d1Chunks } from './d1-params';

describe('d1Chunks', () => {
  it('chia theo ngân sách bound params', () => {
    const rows = Array.from({ length: 100 }, (_, i) => i);
    const chunks = d1Chunks(rows, 2);
    expect(chunks.every((chunk) => chunk.length * 2 <= D1_MAX_BOUND_PARAMS - 20)).toBe(true);
    expect(chunks.flat()).toEqual(rows);
    expect(chunks[0]?.length).toBe(40);
    expect(chunks.length).toBe(3);
  });
});
