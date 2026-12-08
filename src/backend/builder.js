// Resolver of the form builder page. The builder writes the form property itself, as the person (Jira checks
// Administer Projects). This resolver does what only the app can do: keep the UI modification in step.
// Named export: the package is CommonJS and this app is ESM, so its default export arrives as the module object.
import { makeResolver } from '@forge/resolver';
import api, { assumeTrustedRoute } from '@forge/api';
import { syncProject, syncUim } from './uim-core.js';
import { PROPERTY_PREFIX } from '../shared/definition.js';

const ID = /^\d{1,18}$/;

async function call(as, method, path, body) {
  const r = await as.requestJira(assumeTrustedRoute(path), {
    method,
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: r.status, json };
}

const asApp = (method, path, body) => call(api.asApp(), method, path, body);

/** The caller may administer this project (checked as the person, not the app). Jira admins may too, as in
 *  Jira itself: they edit any project's settings without the project's Administer Projects permission. */
async function canAdminister(projectId) {
  const r = await call(api.asUser(), 'GET', `/rest/api/3/mypermissions?projectId=${projectId}&permissions=ADMINISTER_PROJECTS,ADMINISTER`);
  const p = r.json?.permissions || {};
  const ok = r.status === 200 && (p.ADMINISTER_PROJECTS?.havePermission === true || p.ADMINISTER?.havePermission === true);
  if (!ok) console.log(JSON.stringify({ canAdminister: false, projectId, status: r.status }));
  return ok;
}

/** payload: { issueTypeId }. The project comes from the page's context, never from the payload. */
export async function syncUimHandler({ payload, context }) {
  const projectId = String(context?.extension?.project?.id ?? '');
  const issueTypeId = String(payload?.issueTypeId ?? '');
  if (!ID.test(projectId) || !ID.test(issueTypeId)) return { ok: false, error: 'bad-request' };
  if (!(await canAdminister(projectId))) return { ok: false, error: 'forbidden' };
  const prop = await asApp('GET', `/rest/api/3/project/${projectId}/properties/${PROPERTY_PREFIX}${issueTypeId}`);
  if (prop.status !== 200 && prop.status !== 404) return { ok: false, error: `form-${prop.status}` };
  try {
    const done = await syncUim(asApp, { projectId, issueTypeId, def: prop.status === 200 ? prop.json?.value : null });
    console.log(JSON.stringify({ syncUim: done.steps, projectId, issueTypeId, hidden: done.hidden }));
    return { ok: true, ...done };
  } catch (e) {
    console.log(JSON.stringify({ syncUim: 'failed', projectId, issueTypeId, error: String(e?.message || e) }));
    return { ok: false, error: 'sync' };
  }
}

/** Called when the builder opens: brings every UIM of the project in line with the stored forms, so forms saved
 *  outside the builder (import over REST, a failed sync) get theirs too. */
export async function syncProjectHandler({ context }) {
  const projectId = String(context?.extension?.project?.id ?? '');
  if (!ID.test(projectId)) return { ok: false, error: 'bad-request' };
  if (!(await canAdminister(projectId))) return { ok: false, error: 'forbidden' };
  const keys = await asApp('GET', `/rest/api/3/project/${projectId}/properties`);
  if (keys.status !== 200) return { ok: false, error: `keys-${keys.status}` };
  const forms = new Map();
  for (const k of keys.json?.keys || []) {
    const typeId = typeof k?.key === 'string' && k.key.startsWith(PROPERTY_PREFIX) ? k.key.slice(PROPERTY_PREFIX.length) : '';
    if (!ID.test(typeId)) continue;
    const prop = await asApp('GET', `/rest/api/3/project/${projectId}/properties/${PROPERTY_PREFIX}${typeId}`);
    if (prop.status === 404) continue; // deleted since the keys were listed: no form, its UIM goes
    if (prop.status !== 200) return { ok: false, error: `form-${prop.status}` };
    forms.set(typeId, prop.json?.value);
  }
  try {
    const done = await syncProject(asApp, { projectId, forms });
    if (Object.keys(done).length) console.log(JSON.stringify({ syncProject: done, projectId }));
    return { ok: true, done };
  } catch (e) {
    console.log(JSON.stringify({ syncProject: 'failed', projectId, error: String(e?.message || e) }));
    return { ok: false, error: 'sync' };
  }
}

export const handler = makeResolver({ syncUim: syncUimHandler, syncProject: syncProjectHandler });
