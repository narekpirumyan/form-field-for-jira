import { describe, expect, it } from 'vitest';
import { hideList } from '../../src/shared/uim-data.js';

describe('UIM bundle (runs in every Create dialog)', () => {
  it('U-UIM-08 reads the hide lists, merges them once, and never throws on bad data', () => {
    expect(hideList([{ data: '{"v":1,"hide":["customfield_1","priority"]}' }, { data: '{"v":1,"hide":["priority"]}' }])).toEqual(['customfield_1', 'priority']);
    expect(hideList([{ data: 'not json' }, { data: '{"hide":"x"}' }, { data: '{"hide":[1,null,"labels"]}' }, {}, null])).toEqual(['labels']);
    expect(hideList(undefined)).toEqual([]);
  });
});
