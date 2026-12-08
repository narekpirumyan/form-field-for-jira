import { describe, expect, it } from 'vitest';
import { fieldsToHide, planUim, syncUim, uimData, uimName } from '../../src/backend/uim-core.js';

const def = { questions: [{ id: 'q1', field: 'customfield_1' }, { id: 'q2', field: 'priority' }, { id: 'q3', field: 'customfield_1' }, { id: 'q4' }] };
const ctx = { projectId: '100', issueTypeId: '200' };
const hide = fieldsToHide(def);

describe('UI modification sync (slice 4)', () => {
  it('U-UIM-01 hides every mapped field once', () => {
    expect(hide).toEqual(['customfield_1', 'priority']);
    expect(fieldsToHide(null)).toEqual([]);
    expect(uimName('100', '200')).toBe('form-field:100:200');
  });
  it('U-UIM-02 creates one UIM for the project and work type in the Create dialog', () => {
    expect(planUim([], { ...ctx, hide })).toEqual([{ op: 'create', body: { name: 'form-field:100:200', data: uimData(hide), contexts: [{ projectId: '100', issueTypeId: '200', viewType: 'GIC' }] } }]);
  });
  it('U-UIM-03 nothing to do when data and context match; update when the fields changed', () => {
    const existing = [{ id: 'u1', name: 'form-field:100:200', data: uimData(hide), contexts: [{ projectId: 100, issueTypeId: '200', viewType: 'GIC' }] }];
    expect(planUim(existing, { ...ctx, hide })).toEqual([]);
    expect(planUim(existing, { ...ctx, hide: ['customfield_1'] })).toEqual([{ op: 'update', id: 'u1', body: { data: uimData(['customfield_1']), contexts: [{ projectId: '100', issueTypeId: '200', viewType: 'GIC' }] } }]);
  });
  it('U-UIM-04 deletes the UIM when the form is gone or empty, and removes duplicates', () => {
    const two = [{ id: 'u1', name: 'form-field:100:200', data: uimData(hide), contexts: [{ projectId: '100', issueTypeId: '200', viewType: 'GIC' }] }, { id: 'u2', name: 'form-field:100:200' }, { id: 'u3', name: 'form-field:100:201' }];
    expect(planUim(two, { ...ctx, hide: [] })).toEqual([{ op: 'delete', id: 'u1' }, { op: 'delete', id: 'u2' }]);
    expect(planUim(two, { ...ctx, hide })).toEqual([{ op: 'delete', id: 'u2' }]);
  });
  it('U-UIM-05 syncUim pages through the list and applies the plan', async () => {
    const calls = [];
    const jira = async (method, path, body) => {
      calls.push(`${method} ${path}`);
      if (method === 'GET' && path.includes('startAt=0')) return { status: 200, json: { isLast: false, values: [{ id: 'x', name: 'form-field:9:9' }] } };
      if (method === 'GET') return { status: 200, json: { isLast: true, values: [] } };
      return { status: method === 'POST' ? 201 : 204, json: body };
    };
    const r = await syncUim(jira, { ...ctx, def });
    expect(r).toEqual({ steps: ['create'], hidden: 2 });
    expect(calls.filter((c) => c.startsWith('GET'))).toHaveLength(2);
    expect(calls.at(-1)).toBe('POST /rest/api/3/uiModifications');
  });
  it('U-UIM-06 a failed write throws so the builder can say so', async () => {
    const jira = async (method) => (method === 'GET' ? { status: 200, json: { isLast: true, values: [] } } : { status: 403 });
    await expect(syncUim(jira, { ...ctx, def })).rejects.toThrow('create UI modification: 403');
  });
});

describe('project-wide sync (opening the builder repairs drift)', () => {
  it('U-UIM-07 creates the missing UIM, keeps the right one, deletes the orphan, leaves other projects alone', async () => {
    const { syncProject } = await import('../../src/backend/uim-core.js');
    const calls = [];
    const ok = { questions: [{ id: 'q1', field: 'customfield_1' }] };
    const existing = [
      { id: 'a', name: 'form-field:100:1', data: uimData(['customfield_1']), contexts: [{ projectId: '100', issueTypeId: '1', viewType: 'GIC' }] },
      { id: 'b', name: 'form-field:100:3' },
      { id: 'c', name: 'form-field:999:2' },
    ];
    const jira = async (method, path, body) => {
      calls.push(`${method} ${path}`);
      if (method === 'GET') return { status: 200, json: { isLast: true, values: existing } };
      return { status: method === 'POST' ? 201 : 204, json: body };
    };
    const done = await syncProject(jira, { projectId: '100', forms: new Map([['1', ok], ['2', ok]]) });
    expect(done).toEqual({ 2: ['create'], 3: ['delete'] });
    expect(calls.filter((c) => !c.startsWith('GET'))).toEqual(['POST /rest/api/3/uiModifications', 'DELETE /rest/api/3/uiModifications/b']);
  });
});
