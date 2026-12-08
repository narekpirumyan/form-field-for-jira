import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  adfToText, buildReceipt, formatOffset, parseReceipt, textToAdf, toLabels, toRest, toRestAnswers,
} from '../../src/shared/receipt.js';
import { normalize, planCopy, sameValue } from '../../src/shared/copy.js';
import { TYPES, conditionOptions, indexMeta, isOptionType, kindOf, optionIds, typeOfMeta } from '../../src/shared/types.js';
import { manifestExpression, readExpression, syncedManifest } from '../../scripts/sync-expression.mjs';
import { F, appRoot, form, meta, q, rawMeta } from './helpers.js';

const on = (field, op, values) => ({ showWhen: { field, op, values } });

describe('types', () => {
  it('maps the 17 v1 types from create metadata and rejects others', () => {
    const types = rawMeta.map((f) => typeOfMeta(f));
    expect(types).toEqual([null, 'text', 'select', 'multiselect', 'user', 'date', 'paragraph', 'number', 'datetime', 'checkboxes', 'radio', 'multiuser', 'url', 'cascading', 'priority', 'labels', 'components', 'fixVersions', 'text', null, null]);
    expect(Object.keys(TYPES)).toHaveLength(17);
    expect(typeOfMeta({})).toBeNull();
    expect(isOptionType('cascading')).toBe(true);
    expect(isOptionType('labels')).toBe(false);
    expect(kindOf('nope')).toBeNull();
  });
  it('indexes options, cascading children, names', () => {
    const c = meta.get(F.cascading);
    expect(optionIds(c)).toEqual(['10705', '10707', '10708', '10706', '10709', '10710']);
    expect(conditionOptions(c)[2]).toEqual({ id: '10708', label: 'A › A2' });
    expect(meta.get('priority').options[1]).toEqual({ id: '2', label: 'High', children: [] });
    expect(indexMeta([{ key: 'k', schema: {} }, {}]).size).toBe(1);
  });
});

describe('toRest (U-REC)', () => {
  it('U-REC-01 short text and URL', () => {
    expect(toRest('text', 'hello')).toBe('hello');
    expect(toRest('url', 'https://x.test')).toBe('https://x.test');
    expect(toRest('text', '   ')).toBeUndefined();
  });
  it('U-REC-02 paragraph is ADF, one paragraph per line, trailing empty lines dropped', () => {
    const adf = toRest('paragraph', 'line one\n\nline three\n\n');
    expect(adf).toEqual({ type: 'doc', version: 1, content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'line one' }] },
      { type: 'paragraph', content: [] },
      { type: 'paragraph', content: [{ type: 'text', text: 'line three' }] },
    ] });
    expect(adfToText(adf)).toBe('line one\n\nline three');
    expect(toRest('paragraph', '\n ')).toBeUndefined();
    expect(adfToText({ content: [{ type: 'paragraph', content: [{ text: 'a' }, { type: 'hardBreak' }, { text: 'b' }] }] })).toBe('a\nb');
    expect(textToAdf('a\r\nb').content).toHaveLength(2);
  });
  it('U-REC-03 number accepts comma decimals, rejects text', () => {
    expect(toRest('number', '42,5')).toBe(42.5);
    expect(toRest('number', 7)).toBe(7);
    expect(toRest('number', 'abc')).toBeUndefined();
    expect(toRest('number', '')).toBeUndefined();
  });
  it('U-REC-04 date must be YYYY-MM-DD', () => {
    expect(toRest('date', '2026-12-20')).toBe('2026-12-20');
    expect(toRest('date', '20/12/2026')).toBeUndefined();
  });
  it('U-REC-05 date time with the person\'s offset, positive and negative', () => {
    expect(toRest('datetime', { date: '2026-12-20', time: '10:30' }, { offsetMinutes: 60 })).toBe('2026-12-20T10:30:00.000+0100');
    expect(toRest('datetime', { date: '2026-12-20', time: '10:30' }, { offsetMinutes: -330 })).toBe('2026-12-20T10:30:00.000-0530');
    expect(toRest('datetime', { date: '2026-12-20' })).toBeUndefined();
    expect(formatOffset(0)).toBe('+0000');
    expect(toRest('datetime', { date: '2026-12-20', time: '10:30' })).toMatch(/^2026-12-20T10:30:00\.000[+-]\d{4}$/);
  });
  it('U-REC-06 single option types', () => {
    for (const t of ['select', 'radio', 'priority']) expect(toRest(t, '10601')).toEqual({ id: '10601' });
    expect(toRest('select', '')).toBeUndefined();
  });
  it('U-REC-07 multi option types', () => {
    for (const t of ['multiselect', 'checkboxes', 'components', 'fixVersions']) expect(toRest(t, ['1', '2'])).toEqual([{ id: '1' }, { id: '2' }]);
    expect(toRest('multiselect', [])).toBeUndefined();
    expect(toRest('multiselect', '3')).toEqual([{ id: '3' }]);
  });
  it('U-REC-08 users', () => {
    expect(toRest('user', 'acc-1')).toEqual({ accountId: 'acc-1' });
    expect(toRest('multiuser', ['a', null, 'b'])).toEqual([{ accountId: 'a' }, { accountId: 'b' }]);
    expect(toRest('user', '')).toBeUndefined();
    expect(toRest('multiuser', 'a')).toEqual([{ accountId: 'a' }]);
  });
  it('U-REC-09 cascading with and without child', () => {
    expect(toRest('cascading', { parent: '10705', child: '10708' })).toEqual({ id: '10705', child: { id: '10708' } });
    expect(toRest('cascading', { parent: '10705' })).toEqual({ id: '10705' });
    expect(toRest('cascading', { child: '10708' })).toBeUndefined();
  });
  it('U-REC-10 labels split on spaces, no empties, no duplicates', () => {
    expect(toRest('labels', ' a  b a ')).toEqual(['a', 'b']);
    expect(toLabels(['x y', 'z'])).toEqual(['x', 'y', 'z']);
    expect(toRest('labels', '  ')).toBeUndefined();
  });
  it('U-REC-11 null and unknown types give undefined', () => {
    expect(toRest('text', null)).toBeUndefined();
    expect(toRest('nope', 'x')).toBeUndefined();
  });
});

describe('receipt (U-REC)', () => {
  const def = form([
    q('q1', F.select, { required: true }),
    q('q2', F.text, on(F.select, 'in', ['10601'])),
    q('q3', 'customfield_99999'),
    q('q4', F.unsupported),
    q('q5', F.number),
  ]);
  it('U-REC-12 toRestAnswers converts available questions and lists the rest in skip', () => {
    const r = toRestAnswers(def, { [F.select]: '10600', [F.text]: 'x', [F.number]: '' }, meta);
    expect(r).toEqual({ answers: { [F.select]: { id: '10600' }, [F.text]: 'x' }, skip: ['customfield_99999', F.unsupported] });
    expect(toRestAnswers(undefined).answers).toEqual({});
  });
  it('U-REC-13 buildReceipt leaves out hidden and empty answers and writes skip', () => {
    const r = buildReceipt(def, { [F.select]: { id: '10600' }, [F.text]: 'hidden one', [F.number]: Number.NaN }, { skip: ['customfield_99999'] });
    expect(r).toEqual({ ff: 1, form: 3, answers: { [F.select]: { id: '10600' } }, skip: ['customfield_99999'] });
  });
  it('U-REC-14 no skip key when nothing is skipped', () => {
    expect(buildReceipt(def, {})).toEqual({ ff: 1, form: 3, answers: {} });
    expect(buildReceipt(undefined, {})).toEqual({ ff: 1, form: 0, answers: {} });
  });
  it('U-REC-15 parseReceipt', () => {
    expect(parseReceipt('')).toEqual({ ok: false, reason: 'empty' });
    expect(parseReceipt(null).ok).toBe(false);
    expect(parseReceipt('nope')).toEqual({ ok: false, reason: 'not-json' });
    expect(parseReceipt('{"ff":2}')).toEqual({ ok: false, reason: 'not-ours' });
    expect(parseReceipt('null').reason).toBe('not-ours');
    expect(parseReceipt('{"ff":1,"form":2,"answers":[],"skip":[1]}')).toEqual({ ok: true, receipt: { ff: 1, form: 2, answers: {}, skip: ['1'] } });
    expect(parseReceipt({ ff: 1, form: 4, answers: { a: 'x' } })).toEqual({ ok: true, receipt: { ff: 1, form: 4, answers: { a: 'x' }, skip: [] } });
    expect(parseReceipt([{ ff: 1 }]).reason).toBe('not-ours');
    expect(parseReceipt({ ff: '1' }).reason).toBe('not-ours');
  });
});

describe('copy plan', () => {
  const def = form([
    q('q1', F.select),
    q('q2', F.text, on(F.select, 'in', ['10601'])),
    q('q3', F.multi), q('q4', F.user), q('q5', 'fixVersions'), q('q6', 'components'), q('q7', F.cascading),
    q('q8', F.paragraph), q('q9', F.datetime), q('q10', F.number), q('q11', 'labels'), q('q12', F.url),
  ]);
  it('U-CPY-01 copies only differing answers of form questions', () => {
    const r = planCopy(def, { answers: { [F.select]: { id: '10601' }, [F.text]: 'why' } }, { [F.select]: { id: '10601', value: 'Exception' } });
    expect(r.fields).toEqual({ [F.text]: 'why' });
    expect(r.same).toEqual([F.select]);
  });
  it('U-CPY-02 hidden answer is not copied', () => {
    const r = planCopy(def, { answers: { [F.select]: { id: '10600' }, [F.text]: 'sneaky' } }, {});
    expect(r.fields).toEqual({ [F.select]: { id: '10600' } });
    expect(r.hidden).toEqual([F.text]);
  });
  it('U-CPY-03 a field that is not a question is ignored (crafted receipt)', () => {
    const r = planCopy(def, { answers: { assignee: { accountId: 'x' }, customfield_1: 'y' } }, {});
    expect(r.fields).toEqual({});
    expect(r.ignored).toEqual(['assignee', 'customfield_1']);
  });
  it('U-CPY-04 the same values → nothing to write', () => {
    const answers = {
      [F.multi]: [{ id: '2' }, { id: '1' }], [F.user]: { accountId: 'a' }, fixVersions: [{ id: '10200' }], components: [{ id: '10100' }],
      [F.cascading]: { id: '10705', child: { id: '10708' } }, [F.paragraph]: textToAdf('hi\nthere'), [F.datetime]: '2026-12-20T10:30:00.000+0100',
      [F.number]: 42, labels: ['b', 'a'], [F.url]: 'https://x.test',
    };
    const current = {
      [F.multi]: [{ id: '1', value: 'Red' }, { id: '2', value: 'Green' }], [F.user]: { accountId: 'a', displayName: 'A' },
      fixVersions: [{ id: '10200', name: 'FFS v1' }], components: [{ id: '10100', name: 'C' }],
      [F.cascading]: { id: '10705', value: 'A', child: { id: '10708', value: 'A2' } },
      [F.paragraph]: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'there' }] }] },
      [F.datetime]: '2026-12-20T09:30:00.000+0000', [F.number]: 42.0, labels: ['a', 'b'], [F.url]: 'https://x.test',
    };
    const r = planCopy(def, { answers }, current);
    expect(r.fields).toEqual({});
    expect(r.same).toHaveLength(10);
  });
  it('U-CPY-05 option, user, version, component compared by id', () => {
    expect(sameValue({ id: '1', value: 'x' }, { id: '1' })).toBe(true);
    expect(sameValue({ id: '1' }, { id: '2' })).toBe(false);
    expect(sameValue({ accountId: 'a' }, { accountId: 'b' })).toBe(false);
    expect(sameValue([{ id: '10200', name: 'v' }], [{ id: '10200' }])).toBe(true);
  });
  it('U-CPY-06 cascading compares parent and child', () => {
    expect(sameValue({ id: '10705', child: { id: '10708' } }, { id: '10705', child: { id: '10707' } })).toBe(false);
    expect(sameValue({ id: '10705' }, { id: '10705', child: { id: '10707' } })).toBe(false);
  });
  it('U-CPY-07 ADF compared by text', () => {
    expect(sameValue(textToAdf('a'), textToAdf('b'))).toBe(false);
  });
  it('U-CPY-08 date times compared as instants', () => {
    expect(sameValue('2026-12-20T10:30:00.000+0100', '2026-12-20T10:30:00.000+0000')).toBe(false);
    expect(sameValue('2026-12-20T10:30:00.000+01:00', '2026-12-20T09:30:00.000+0000')).toBe(true);
  });
  it('U-CPY-09 numbers 42 and 42.0 equal; text "007" and "7" differ', () => {
    expect(sameValue(42, 42.0)).toBe(true);
    expect(sameValue('007', '7')).toBe(false);
  });
  it('U-CPY-10 labels order-insensitive; empty answers and empty currents', () => {
    expect(sameValue(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(normalize([])).toBeNull();
    const r = planCopy(def, { answers: { [F.url]: '' } }, {});
    expect(r.fields).toEqual({});
    expect(planCopy(def, null, undefined).fields).toEqual({});
    expect(planCopy(def, { answers: { [F.url]: 'x' }, skip: [F.url] }, {}).hidden).toEqual([F.url]);
  });
});

describe('expression in the manifest (U-EXP)', () => {
  it('U-EXP-01 manifest.yml validation expression equals src/expression/check.jexp', () => {
    const manifest = readFileSync(join(appRoot, 'manifest.yml'), 'utf8');
    expect(manifestExpression(manifest).text).toBe(readExpression());
  });
  it('sync replaces the block and is idempotent', () => {
    const m = 'modules:\n  a:\n    - key: x\n      edit:\n        validation:\n          expression: |-\n            old\n            lines\n      other: 1\n';
    const once = syncedManifest(m, 'new\n\nexpr');
    expect(once).toBe('modules:\n  a:\n    - key: x\n      edit:\n        validation:\n          expression: |-\n            new\n\n            expr\n      other: 1\n');
    expect(syncedManifest(once, 'new\n\nexpr')).toBe(once);
    expect(() => syncedManifest('modules: {}', 'x')).toThrow(/No validation expression/);
    expect(manifestExpression('modules: {}')).toBeNull();
  });
});
