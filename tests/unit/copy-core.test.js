import { beforeEach, describe, expect, it } from 'vitest';
import { HISTORY, resetFieldCache, retryable, runCopy } from '../../src/backend/copy-core.js';

const KEY = 'ari:cloud:ecosystem::extension/app/env/static/form';
const FORM = 'customfield_10885';
const S = 'customfield_1'; // select
const T = 'customfield_2'; // text, shown when S is 10
const N = 'customfield_3'; // not in the form

const def = { version: 1, questions: [{ id: 'q1', field: S, required: true }, { id: 'q2', field: T, required: false, showWhen: { field: S, op: 'in', values: ['10'] } }] };

/** A fake Jira: routes map "METHOD path-prefix" to a response, or a function of the body. Records calls. */
function fakeJira(routes) {
  const calls = [];
  const jira = async (method, path, body) => {
    calls.push({ method, path, body });
    const hit = Object.keys(routes).find((k) => `${method} ${path}`.startsWith(k));
    if (!hit) return { status: 500, json: null };
    const r = routes[hit];
    return typeof r === 'function' ? r(body, calls) : r;
  };
  return { jira, calls };
}

const issue = (receipt, extra = {}) => ({ status: 200, json: { key: 'FFS-1', fields: { project: { id: '100' }, issuetype: { id: '200' }, [FORM]: receipt, [S]: null, [T]: null, ...extra } } });
const fieldsOk = { status: 200, json: [{ id: 'customfield_9', schema: { custom: 'other' } }, { id: FORM, schema: { custom: KEY } }] };
const formOk = { status: 200, json: { value: def } };
const puts = (calls) => calls.filter((c) => c.method === 'PUT');

beforeEach(() => resetFieldCache());

describe('copy after create (slice 3)', () => {
  it('U-RUN-01 copies the visible form answers in one PUT with history metadata, without notifications', async () => {
    const { jira, calls } = fakeJira({ 'GET /rest/api/3/field': fieldsOk, 'GET /rest/api/3/issue/': issue({ ff: 1, form: 1, answers: { [S]: { id: '10' }, [T]: 'why' } }), 'GET /rest/api/3/project/': formOk, 'PUT ': { status: 204 } });
    const r = await runCopy({ issueId: '5', fieldKey: KEY, jira });
    expect(r.outcome).toBe('copied');
    expect(r.copied).toEqual([S, T]);
    expect(puts(calls)).toHaveLength(1);
    expect(puts(calls)[0].path).toBe('/rest/api/3/issue/5?notifyUsers=false');
    expect(puts(calls)[0].body).toEqual({ fields: { [S]: { id: '10' }, [T]: 'why' }, historyMetadata: HISTORY });
    expect(calls.find((c) => c.path.startsWith('/rest/api/3/project/')).path).toBe('/rest/api/3/project/100/properties/form-field.form.200');
  });
  it('U-RUN-02 a field not in the form and a hidden answer are not written', async () => {
    const { jira, calls } = fakeJira({ 'GET /rest/api/3/field': fieldsOk, 'GET /rest/api/3/issue/': issue({ ff: 1, answers: { [S]: { id: '11' }, [T]: 'hidden', [N]: 'x' } }), 'GET /rest/api/3/project/': formOk, 'PUT ': { status: 204 } });
    const r = await runCopy({ issueId: '5', fieldKey: KEY, jira });
    expect(puts(calls)[0].body.fields).toEqual({ [S]: { id: '11' } });
    expect(r.ignored).toEqual([N]);
    expect(r.hidden).toEqual([T]);
  });
  it('U-RUN-03 nothing to write when the values are already there: no PUT', async () => {
    const { jira, calls } = fakeJira({ 'GET /rest/api/3/field': fieldsOk, 'GET /rest/api/3/issue/': issue({ ff: 1, answers: { [S]: { id: '11' } } }, { [S]: { id: '11', value: 'B' } }), 'GET /rest/api/3/project/': formOk });
    expect((await runCopy({ issueId: '5', fieldKey: KEY, jira })).outcome).toBe('nothing');
    expect(puts(calls)).toHaveLength(0);
  });
  it('U-RUN-04 no receipt, not ours, no form, no field, work item gone', async () => {
    const base = { 'GET /rest/api/3/field': fieldsOk, 'GET /rest/api/3/project/': formOk };
    expect((await runCopy({ issueId: '5', fieldKey: KEY, jira: fakeJira({ ...base, 'GET /rest/api/3/issue/': issue(null) }).jira })).outcome).toBe('no-receipt');
    expect((await runCopy({ issueId: '5', fieldKey: KEY, jira: fakeJira({ ...base, 'GET /rest/api/3/issue/': issue({ ff: 2 }) }).jira })).outcome).toBe('no-receipt');
    expect((await runCopy({ issueId: '5', fieldKey: KEY, jira: fakeJira({ ...base, 'GET /rest/api/3/issue/': issue({ ff: 1, answers: {} }), 'GET /rest/api/3/project/': { status: 404 } }).jira })).outcome).toBe('no-form');
    resetFieldCache();
    expect((await runCopy({ issueId: '5', fieldKey: 'other-key', jira: fakeJira({ 'GET /rest/api/3/field': fieldsOk }).jira })).outcome).toBe('no-field');
    expect((await runCopy({ issueId: '5', fieldKey: KEY, jira: fakeJira({ ...base, 'GET /rest/api/3/issue/': { status: 404 } }).jira })).outcome).toBe('gone');
  });
  it('U-RUN-05 a 400 retries field by field and keeps the good answers', async () => {
    const put = (body) => (body.fields[S]?.id === 'bad' || Object.keys(body.fields).length > 1 ? { status: 400, json: { errors: { [S]: 'invalid' } } } : { status: 204 });
    const { jira, calls } = fakeJira({ 'GET /rest/api/3/field': fieldsOk, 'GET /rest/api/3/issue/': issue({ ff: 1, answers: { [S]: { id: 'bad' }, [T]: 'why' } }), 'GET /rest/api/3/project/': { status: 200, json: { value: { questions: [{ id: 'q1', field: S }, { id: 'q2', field: T }] } } }, 'PUT ': put });
    const lines = [];
    const r = await runCopy({ issueId: '5', fieldKey: KEY, jira, log: (l) => lines.push(l) });
    expect(r).toMatchObject({ outcome: 'partial', copied: [T], refused: [S] });
    expect(puts(calls)).toHaveLength(3);
    expect(lines.join('\n')).not.toContain('why'); // values are never logged
  });
  it('U-RUN-06 429 and 5xx ask for a retry with Jira\'s Retry-After; other errors do not', async () => {
    expect(retryable(429) && retryable(503) && retryable(0)).toBe(true);
    expect(retryable(400) || retryable(403)).toBe(false);
    const r = await runCopy({ issueId: '5', fieldKey: KEY, jira: fakeJira({ 'GET /rest/api/3/field': fieldsOk, 'GET /rest/api/3/issue/': { status: 429, retryAfter: 12 } }).jira });
    expect(r).toMatchObject({ outcome: 'retry', step: 'issue', retryAfter: 12 });
    const p = await runCopy({ issueId: '5', fieldKey: KEY, jira: fakeJira({ 'GET /rest/api/3/field': fieldsOk, 'GET /rest/api/3/issue/': issue({ ff: 1, answers: { [S]: { id: '1' } } }), 'GET /rest/api/3/project/': formOk, 'PUT ': { status: 502 } }).jira });
    expect(p.outcome).toBe('retry');
    const f = await runCopy({ issueId: '5', fieldKey: KEY, jira: fakeJira({ 'GET /rest/api/3/field': fieldsOk, 'GET /rest/api/3/issue/': { status: 403 } }).jira });
    expect(f).toMatchObject({ outcome: 'failed', step: 'issue' });
  });
  it('U-RUN-07 the field id is looked up once per instance', async () => {
    const { jira, calls } = fakeJira({ 'GET /rest/api/3/field': fieldsOk, 'GET /rest/api/3/issue/': issue(null) });
    await runCopy({ issueId: '5', fieldKey: KEY, jira });
    await runCopy({ issueId: '6', fieldKey: KEY, jira });
    expect(calls.filter((c) => c.path === '/rest/api/3/field')).toHaveLength(1);
  });
  it('U-RUN-08 ids in paths are encoded', async () => {
    const { jira, calls } = fakeJira({ 'GET /rest/api/3/field': fieldsOk, 'GET /rest/api/3/issue/': { status: 404 } });
    await runCopy({ issueId: '5/../x', fieldKey: KEY, jira });
    expect(calls[1].path).toBe('/rest/api/3/issue/5%2F..%2Fx?fields=*all');
  });
  it('U-RUN-09 a field recreated under the same key (new id) is found again on a warm instance', async () => {
    const one = fakeJira({ 'GET /rest/api/3/field': fieldsOk, 'GET /rest/api/3/issue/': issue({ ff: 1, form: 1, answers: {} }), 'GET /rest/api/3/project/': formOk, 'PUT ': { status: 204 } });
    await runCopy({ issueId: '5', fieldKey: KEY, jira: one.jira }); // caches FORM
    const NEW = 'customfield_20000';
    const two = fakeJira({ 'GET /rest/api/3/field': { status: 200, json: [{ id: NEW, schema: { custom: KEY } }] }, 'GET /rest/api/3/issue/': { status: 200, json: { key: 'FFS-2', fields: { project: { id: '100' }, issuetype: { id: '200' }, [NEW]: { ff: 1, form: 1, answers: { [S]: { id: '11' } } }, [S]: null } } }, 'GET /rest/api/3/project/': formOk, 'PUT ': { status: 204 } });
    const r = await runCopy({ issueId: '6', fieldKey: KEY, jira: two.jira });
    expect(r.outcome).toBe('copied');
    expect(two.calls.filter((c) => c.path === '/rest/api/3/field')).toHaveLength(1);
  });
});
