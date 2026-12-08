import { describe, expect, it } from 'vitest';
import { isEmpty, missingRequired, selectedOptionIds, visibleQuestions } from '../../src/shared/evaluate.js';
import { F, form, q } from './helpers.js';

const on = (field, op, values) => ({ showWhen: { field, op, values } });
const vis = (def, answers, opts) => [...visibleQuestions(def, answers, opts)];

describe('visibility', () => {
  const sel = form([q('q1', F.select), q('q2', F.text, on(F.select, 'in', ['10601']))]);
  it('U-EVA-01 no condition: visible', () => expect(vis(form([q('q1', F.text)]), {})).toEqual(['q1']));
  it('U-EVA-02 in: hit shows', () => expect(vis(sel, { [F.select]: { id: '10601' } })).toEqual(['q1', 'q2']));
  it('U-EVA-03 in: miss hides', () => expect(vis(sel, { [F.select]: { id: '10600' } })).toEqual(['q1']));
  const not = form([q('q1', F.select), q('q2', F.text, on(F.select, 'notIn', ['10600']))]);
  it('U-EVA-04 notIn: miss shows', () => expect(vis(not, { [F.select]: { id: '10601' } })).toEqual(['q1', 'q2']));
  it('U-EVA-05 notIn: hit hides', () => expect(vis(not, { [F.select]: { id: '10600' } })).toEqual(['q1']));
  it('U-EVA-06 unanswered source hides for in and notIn', () => {
    expect(vis(sel, {})).toEqual(['q1']);
    expect(vis(not, {})).toEqual(['q1']);
  });
  it('U-EVA-07 hidden source hides its dependants (chain of 3)', () => {
    const def = form([q('q1', F.select), q('q2', F.radio, on(F.select, 'in', ['10601'])), q('q3', F.text, on(F.radio, 'in', ['10702']))]);
    expect(vis(def, { [F.select]: { id: '10601' }, [F.radio]: { id: '10702' } })).toEqual(['q1', 'q2', 'q3']);
    expect(vis(def, { [F.select]: { id: '10600' }, [F.radio]: { id: '10702' } })).toEqual(['q1']);
  });
  it('U-EVA-08 multi-value: any selected option hits', () => {
    const def = form([q('q1', F.checkboxes), q('q2', F.text, on(F.checkboxes, 'in', ['10700'])), q('q3', F.url, on(F.checkboxes, 'notIn', ['10700']))]);
    expect(vis(def, { [F.checkboxes]: [{ id: '10699' }, { id: '10700' }] })).toEqual(['q1', 'q2']);
    expect(vis(def, { [F.checkboxes]: [{ id: '10699' }] })).toEqual(['q1', 'q3']);
  });
  it('U-EVA-09 cascading: parent listed matches the parent alone and any child', () => {
    const def = form([q('q1', F.cascading), q('q2', F.text, on(F.cascading, 'in', ['10705']))]);
    expect(vis(def, { [F.cascading]: { id: '10705' } })).toEqual(['q1', 'q2']);
    expect(vis(def, { [F.cascading]: { id: '10705', child: { id: '10708' } } })).toEqual(['q1', 'q2']);
    expect(vis(def, { [F.cascading]: { id: '10706', child: { id: '10709' } } })).toEqual(['q1']);
  });
  it('U-EVA-10 cascading: child listed matches that child only', () => {
    const def = form([q('q1', F.cascading), q('q2', F.text, on(F.cascading, 'in', ['10708']))]);
    expect(vis(def, { [F.cascading]: { id: '10705', child: { id: '10708' } } })).toEqual(['q1', 'q2']);
    expect(vis(def, { [F.cascading]: { id: '10705', child: { id: '10707' } } })).toEqual(['q1']);
    expect(vis(def, { [F.cascading]: { id: '10705' } })).toEqual(['q1']);
  });
  it('U-EVA-11 skipped (unavailable) source counts as unanswered', () => {
    expect(vis(sel, { [F.select]: { id: '10601' } }, { skip: [F.select] })).toEqual(['q1']);
  });
  it('U-EVA-12 condition on a later question or unknown op hides; priority/components ids work', () => {
    const later = form([q('q1', F.text, on(F.select, 'in', ['10601'])), q('q2', F.select)]);
    expect(vis(later, { [F.select]: { id: '10601' } })).toEqual(['q2']);
    const badOp = form([q('q1', F.select), q('q2', F.text, on(F.select, 'equals', ['10601']))]);
    expect(vis(badOp, { [F.select]: { id: '10601' } })).toEqual(['q1']);
    const sys = form([q('q1', 'priority'), q('q2', 'components'), q('q3', F.text, on('priority', 'in', ['2'])), q('q4', F.url, on('components', 'in', ['10100']))]);
    expect(vis(sys, { priority: { id: '2' }, components: [{ id: '10100' }] })).toEqual(['q1', 'q2', 'q3', 'q4']);
  });
  it('selectedOptionIds shapes', () => {
    expect(selectedOptionIds(null)).toEqual([]);
    expect(selectedOptionIds('x')).toEqual([]);
    expect(selectedOptionIds({})).toEqual([]);
    expect(selectedOptionIds([{ id: 1 }, '2', null])).toEqual(['1', '2']);
    expect(selectedOptionIds({ id: 5, child: { id: 6 } })).toEqual(['5', '6']);
  });
});

describe('required (U-REQ)', () => {
  const def = form([
    q('q1', F.select, { required: true }),
    q('q2', F.text, { required: true, ...on(F.select, 'in', ['10601']) }),
    q('q3', F.multi, { required: true }),
    q('q4', F.cascading, { required: true }),
    q('q5', F.url, { required: true }),
  ]);
  const ids = (answers, opts) => missingRequired(def, answers, opts).map((x) => x.id);
  it('U-REQ-01 visible empty required questions are missing', () => expect(ids({})).toEqual(['q1', 'q3', 'q4', 'q5']));
  it('U-REQ-02 hidden required question is not missing', () => {
    expect(ids({ [F.select]: { id: '10600' } })).toEqual(['q3', 'q4', 'q5']);
    expect(ids({ [F.select]: { id: '10601' } })).toEqual(['q2', 'q3', 'q4', 'q5']);
  });
  it('U-REQ-03 blank text is empty', () => expect(ids({ [F.select]: { id: '10601' }, [F.text]: '   ' })).toContain('q2'));
  it('U-REQ-04 empty list is empty', () => expect(ids({ [F.multi]: [] })).toContain('q3'));
  it('U-REQ-05 cascading without parent is empty', () => {
    expect(ids({ [F.cascading]: { child: { id: '10707' } } })).toContain('q4');
    expect(ids({ [F.cascading]: { id: '10705' } })).not.toContain('q4');
  });
  it('U-REQ-06 a skipped field is never required', () => expect(ids({}, { skip: [F.url, F.multi] })).toEqual(['q1', 'q4']));
  it('isEmpty shapes', () => {
    expect(isEmpty(Number.NaN)).toBe(true);
    expect(isEmpty(0)).toBe(false);
    expect(isEmpty({ type: 'doc', content: [{ type: 'paragraph', content: [] }] })).toBe(true);
    expect(isEmpty({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }] })).toBe(false);
    expect(isEmpty({ accountId: '' })).toBe(true);
    expect(isEmpty({ accountId: 'a' })).toBe(false);
    expect(isEmpty({})).toBe(true);
    expect(isEmpty(true)).toBe(false);
  });
});
