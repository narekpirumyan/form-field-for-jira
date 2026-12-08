import { beforeEach, describe, expect, it, vi } from 'vitest';

// Each Jira call is answered from `routes` by "METHOD path-prefix"; unmatched calls return 404.
const calls = [];
let routes = {};
const reply = (who) => async (path, opts = {}) => {
  const method = opts.method || 'GET';
  calls.push(`${who} ${method} ${path}`);
  const key = Object.keys(routes).find((k) => `${who} ${method} ${path}`.startsWith(k));
  const r = key ? routes[key] : { status: 404 };
  return { status: r.status, text: async () => (r.json === undefined ? '' : JSON.stringify(r.json)) };
};
vi.mock('@forge/api', () => ({
  default: { asApp: () => ({ requestJira: reply('app') }), asUser: () => ({ requestJira: reply('user') }) },
  assumeTrustedRoute: (p) => p,
}));
const { syncUimHandler, handler } = await import('../../src/backend/builder.js');

const ctx = { extension: { project: { id: '10246' } } };
const admin = { 'user GET /rest/api/3/mypermissions': { status: 200, json: { permissions: { ADMINISTER_PROJECTS: { havePermission: true } } } } };
const noUims = { 'app GET /rest/api/3/uiModifications': { status: 200, json: { isLast: true, values: [] } } };

describe('builder resolver (slice 4)', () => {
  beforeEach(() => { calls.length = 0; routes = {}; });
  it('U-BLD-01 rejects ids that are not numbers, and never reads the project from the payload', async () => {
    expect(await syncUimHandler({ payload: { issueTypeId: '10022' }, context: {} })).toEqual({ ok: false, error: 'bad-request' });
    expect(await syncUimHandler({ payload: { issueTypeId: '../x' }, context: ctx })).toEqual({ ok: false, error: 'bad-request' });
    expect(await syncUimHandler({ payload: { issueTypeId: '10022', projectId: '1' }, context: {} })).toEqual({ ok: false, error: 'bad-request' });
    expect(calls).toEqual([]);
  });
  it('U-BLD-02 refuses a person who cannot administer the project, before any app call', async () => {
    routes = { 'user GET /rest/api/3/mypermissions': { status: 200, json: { permissions: { ADMINISTER_PROJECTS: { havePermission: false } } } } };
    expect(await syncUimHandler({ payload: { issueTypeId: '10022' }, context: ctx })).toEqual({ ok: false, error: 'forbidden' });
    expect(calls.filter((c) => c.startsWith('app'))).toEqual([]);
  });
  it('U-BLD-02b a Jira admin without the project permission may sync, as in Jira', async () => {
    routes = { ...noUims, 'user GET /rest/api/3/mypermissions': { status: 200, json: { permissions: { ADMINISTER_PROJECTS: { havePermission: false }, ADMINISTER: { havePermission: true } } } } };
    expect(await syncUimHandler({ payload: { issueTypeId: '10022' }, context: ctx })).toEqual({ ok: true, steps: [], hidden: 0 });
    expect(calls[0]).toContain('permissions=ADMINISTER_PROJECTS,ADMINISTER');
  });
  it('U-BLD-03 creates the UIM from the stored form; no form (404) and no UIM means nothing to do', async () => {
    routes = { ...admin, ...noUims,
      'app GET /rest/api/3/project/10246/properties/form-field.form.10022': { status: 200, json: { value: { questions: [{ id: 'q1', field: 'customfield_1' }] } } },
      'app POST /rest/api/3/uiModifications': { status: 201, json: { id: 'u1' } } };
    expect(await syncUimHandler({ payload: { issueTypeId: '10022' }, context: ctx })).toEqual({ ok: true, steps: ['create'], hidden: 1 });
    routes = { ...admin, ...noUims };
    expect(await syncUimHandler({ payload: { issueTypeId: '10023' }, context: ctx })).toEqual({ ok: true, steps: [], hidden: 0 });
  });
  it('U-BLD-04 a property read error or a failed UIM write is reported, not thrown', async () => {
    routes = { ...admin, 'app GET /rest/api/3/project/10246/properties': { status: 500 } };
    expect(await syncUimHandler({ payload: { issueTypeId: '10022' }, context: ctx })).toEqual({ ok: false, error: 'form-500' });
    routes = { ...admin, ...noUims,
      'app GET /rest/api/3/project/10246/properties': { status: 200, json: { value: { questions: [{ id: 'q1', field: 'priority' }] } } },
      'app POST /rest/api/3/uiModifications': { status: 403 } };
    expect(await syncUimHandler({ payload: { issueTypeId: '10022' }, context: ctx })).toEqual({ ok: false, error: 'sync' });
  });
  it('U-BLD-05 the exported handler is a resolver function', () => {
    expect(typeof handler).toBe('function');
  });
});

describe('project-wide sync resolver', () => {
  beforeEach(() => { calls.length = 0; routes = {}; });
  it('U-BLD-06 reads every form property of the project and syncs them in one pass; ignores other keys', async () => {
    const { syncProjectHandler } = await import('../../src/backend/builder.js');
    routes = { ...admin, ...noUims,
      'app GET /rest/api/3/project/10246/properties/form-field.form.10002': { status: 200, json: { value: { questions: [{ id: 'q1', field: 'customfield_1' }] } } },
      'app GET /rest/api/3/project/10246/properties': { status: 200, json: { keys: [{ key: 'form-field.form.10002' }, { key: 'other.key' }, { key: 'form-field.form.x' }] } },
      'app POST /rest/api/3/uiModifications': { status: 201, json: { id: 'u1' } } };
    expect(await syncProjectHandler({ context: ctx })).toEqual({ ok: true, done: { 10002: ['create'] } });
    expect(calls.filter((c) => c.includes('/properties/')).length).toBe(1);
  });
  it('U-BLD-06b a form deleted between listing and reading counts as no form', async () => {
    const { syncProjectHandler } = await import('../../src/backend/builder.js');
    routes = { ...admin, ...noUims,
      'app GET /rest/api/3/project/10246/properties/form-field.form.10002': { status: 404 },
      'app GET /rest/api/3/project/10246/properties': { status: 200, json: { keys: [{ key: 'form-field.form.10002' }] } } };
    expect(await syncProjectHandler({ context: ctx })).toEqual({ ok: true, done: {} });
  });
  it('U-BLD-07 checks the person first', async () => {
    const { syncProjectHandler } = await import('../../src/backend/builder.js');
    routes = { 'user GET /rest/api/3/mypermissions': { status: 200, json: { permissions: {} } } };
    expect(await syncProjectHandler({ context: ctx })).toEqual({ ok: false, error: 'forbidden' });
    expect(await syncProjectHandler({ context: {} })).toEqual({ ok: false, error: 'bad-request' });
  });
});
