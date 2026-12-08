import { describe, expect, it } from 'vitest';
import {
  MAX_CHARS, conditionText, dependantsOf, emptyForm, errorsOf, isConflict, moveQuestion, needsAttention,
  nextQuestionId, parseImport, prepareSave, propertyKey, questionName, removeQuestion, toExport, validate, warningsOf,
} from '../../src/shared/definition.js';
import { F, form, meta, q } from './helpers.js';

const codes = (def) => validate(def, meta).map((e) => `${e.severity}:${e.code}`);

describe('validate', () => {
  it('U-DEF-01 a valid form has no findings', () => {
    const def = form([q('q1', F.select, { required: true }), q('q2', F.text, { showWhen: { field: F.select, op: 'in', values: ['10601'] } })]);
    expect(validate(def, meta)).toEqual([]);
  });
  it('U-DEF-02 empty form is an error', () => {
    expect(codes(form([]))).toEqual(['error:empty']);
  });
  it('U-DEF-03 missing field', () => {
    expect(codes(form([q('q1', '')]))).toContain('error:field-missing');
  });
  it('U-DEF-04 the same field twice', () => {
    expect(codes(form([q('q1', F.text), q('q2', F.text)]))).toEqual(['error:field-duplicate']);
  });
  it('U-DEF-05 duplicate question id', () => {
    expect(codes(form([q('q1', F.text), q('q1', F.url)]))).toEqual(['error:id-duplicate']);
  });
  it('U-DEF-06 condition on a later question is an order error; on a missing field a missing error', () => {
    expect(codes(form([q('q1', F.text, { showWhen: { field: F.select, op: 'in', values: ['10601'] } }), q('q2', F.select)]))).toEqual(['error:cond-order']);
    expect(codes(form([q('q1', F.text, { showWhen: { field: F.radio, op: 'in', values: ['10702'] } })]))).toEqual(['error:cond-missing']);
  });
  it('U-DEF-07 condition on a non-option question', () => {
    expect(codes(form([q('q1', F.text), q('q2', F.url, { showWhen: { field: F.text, op: 'in', values: ['x'] } })]))).toEqual(['error:cond-type']);
  });
  it('U-DEF-08 unsupported operator and empty values', () => {
    expect(codes(form([q('q1', F.select), q('q2', F.text, { showWhen: { field: F.select, op: 'equals', values: ['10600'] } })]))).toEqual(['error:cond-op']);
    expect(codes(form([q('q1', F.select), q('q2', F.text, { showWhen: { field: F.select, op: 'in', values: [] } })]))).toEqual(['error:cond-values']);
  });
  it('U-DEF-09 unknown option id; cascading child ids are valid values', () => {
    expect(codes(form([q('q1', F.select), q('q2', F.text, { showWhen: { field: F.select, op: 'in', values: ['999'] } })]))).toEqual(['error:cond-option']);
    expect(codes(form([q('q1', F.cascading), q('q2', F.text, { showWhen: { field: F.cascading, op: 'in', values: ['10705', '10708'] } })]))).toEqual([]);
    expect(validate(form([q('q1', F.select), q('q2', F.text, { showWhen: { field: F.select, op: 'in', values: ['1', '2'] } })]), meta)[0].message).toContain('are not options');
  });
  it('U-DEF-10 size over 32,768 characters', () => {
    const big = form([q('q1', F.text, { label: 'x'.repeat(200) })]);
    big.padding = 'y'.repeat(MAX_CHARS);
    expect(codes(big)).toContain('error:size');
  });
  it('U-DEF-10b size counts bytes: 17,000 two-byte characters fit as characters, not as bytes', () => {
    const accented = form([q('q1', F.text, { label: 'é'.repeat(200) })]);
    accented.padding = 'é'.repeat(17000);
    expect(JSON.stringify(accented).length).toBeLessThan(MAX_CHARS);
    expect(codes(accented)).toContain('error:size');
  });
  it('U-DEF-11 field not on the Create screen is a warning only', () => {
    const found = validate(form([q('q1', 'customfield_99999')]), meta);
    expect(errorsOf(found)).toEqual([]);
    expect(warningsOf(found).map((e) => e.code)).toEqual(['field-unavailable']);
  });
  it('U-DEF-12 required by Jira without default is an error; with a default (Priority) is not; unsupported type is an error; long label', () => {
    expect(codes(form([q('q1', F.reqNoDefault)]))).toEqual(['error:required-no-default']);
    expect(codes(form([q('q1', 'priority')]))).toEqual([]);
    expect(codes(form([q('q1', F.unsupported)]))).toEqual(['error:field-type']);
    expect(codes(form([q('q1', F.text, { label: 'l'.repeat(256) })]))).toEqual(['error:label-long']);
  });
});

describe('import, save, edits', () => {
  it('U-DEF-13 invalid JSON, not an object, wrong schema, no questions', () => {
    expect(parseImport('{', '10002', meta).errors[0]).toMatch(/not valid JSON/);
    expect(parseImport('[]', '10002', meta).errors).toEqual(['The JSON must be an object.']);
    expect(parseImport('{"schema":2,"questions":[]}', '10002', meta).errors[0]).toMatch(/Schema 2/);
    expect(parseImport('{"schema":1}', '10002', meta).errors).toEqual(['The JSON has no questions list.']);
  });
  it('U-DEF-14 valid import resets version, ignores issueTypeId, keeps warnings', () => {
    const file = { schema: 1, issueTypeId: '99999', version: 7, updated: 'x', updatedBy: 'y', questions: [{ id: 'q1', field: F.text, label: 'Why', required: 1, extra: true }, { id: 'q2', field: 'customfield_1' }] };
    const r = parseImport(JSON.stringify(file), '10022', meta);
    expect(r.ok).toBe(true);
    expect(r.def).toMatchObject({ issueTypeId: '10022', version: 0, updated: null, updatedBy: null });
    expect(r.def.questions[0]).toEqual({ id: 'q1', field: F.text, label: 'Why', required: true });
    expect(r.warnings).toHaveLength(1);
  });
  it('U-DEF-15 import with a contract error is rejected and lists it', () => {
    const file = { schema: 1, questions: [{ id: 'q1', field: F.select }, { id: 'q2', field: F.text, showWhen: { field: F.select, op: 'in', values: ['nope'] } }] };
    const r = parseImport(JSON.stringify(file), '10002', meta);
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatch(/nope is not an option of FFS Select/);
  });
  it('U-DEF-16 removeQuestion clears dependants and reports them; dependantsOf lists them', () => {
    const def = form([q('q1', F.select), q('q2', F.text, { showWhen: { field: F.select, op: 'in', values: ['10601'] } }), q('q3', F.url)]);
    expect(dependantsOf(def, 'q1').map((x) => x.id)).toEqual(['q2']);
    expect(dependantsOf(def, 'nope')).toEqual([]);
    const r = removeQuestion(def, 'q1');
    expect(r.cleared).toEqual(['q2']);
    expect(r.def.questions.map((x) => x.id)).toEqual(['q2', 'q3']);
    expect(r.def.questions[0].showWhen).toBeUndefined();
  });
  it('U-DEF-17 moveQuestion moves and ignores out-of-range moves', () => {
    const def = form([q('q1', F.select), q('q2', F.text), q('q3', F.url)]);
    expect(moveQuestion(def, 0, 2).questions.map((x) => x.id)).toEqual(['q2', 'q3', 'q1']);
    expect(moveQuestion(def, 0, 3)).toBe(def);
    expect(moveQuestion(def, 1, 1)).toBe(def);
    expect(moveQuestion(def, -1, 0)).toBe(def);
  });
  it('U-DEF-18 prepareSave bumps the version, stamps, defaults labels; conflict detection', () => {
    const def = form([q('q1', F.select), q('q2', F.text, { label: 'Why' })], { version: 3 });
    const saved = prepareSave(def, { storedVersion: 3, accountId: 'acc', now: new Date('2026-12-08T01:00:00Z'), meta });
    expect(saved).toMatchObject({ schema: 1, version: 4, updated: '2026-12-08T01:00:00.000Z', updatedBy: 'acc' });
    expect(saved.questions.map((x) => x.label)).toEqual(['FFS Select', 'Why']);
    expect(prepareSave(emptyForm('1'), {}).version).toBe(1);
    expect(isConflict(3, { version: 3 })).toBe(false);
    expect(isConflict(3, { version: 4 })).toBe(true);
    expect(isConflict(0, null)).toBe(false);
    expect(isConflict(0, { version: 1 })).toBe(true);
  });
  it('helpers: ids, names, keys, export, condition text, needs attention', () => {
    expect(nextQuestionId([{ id: 'q1' }, { id: 'q3' }])).toBe('q4');
    expect(nextQuestionId([{ id: 'q2' }])).toBe('q3');
    expect(nextQuestionId()).toBe('q1');
    expect(questionName(q('q1', F.text), meta)).toBe('FFS Text');
    expect(questionName(q('q1', 'x'), meta)).toBe('x');
    expect(questionName({}, meta)).toBe('New question');
    expect(propertyKey('10002')).toBe('form-field.form.10002');
    expect(JSON.parse(toExport(form([q('q1', F.text)]))).questions).toHaveLength(1);
    const def = form([q('q1', F.cascading), q('q2', F.text, { showWhen: { field: F.cascading, op: 'notIn', values: ['10705', '10708'] } })]);
    expect(conditionText(def.questions[1], def, meta)).toBe('Shown when FFS Cascading is none of A, A › A2');
    expect(conditionText(def.questions[0], def, meta)).toBe('');
    expect(needsAttention(def, meta)).toBe(false);
    expect(needsAttention(form([q('q1', 'customfield_1')]), meta)).toBe(true);
  });
});
