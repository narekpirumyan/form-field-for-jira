// The copy after create. Pure: Jira is reached through the injected
// `jira(method, path, body)` → { status, json, retryAfter? }, so the rules are unit-tested without Forge.
// Never logs answer values: they may be personal data.
import { parseReceipt } from '../shared/receipt.js';
import { planCopy } from '../shared/copy.js';
import { PROPERTY_PREFIX } from '../shared/definition.js';

export const HISTORY = {
  type: 'form-field:answers',
  description: 'Answers from the form',
  activityDescription: 'Form Field copied the form answers',
  actor: { type: 'application', displayName: 'Form Field' },
};

/** Jira answered with something worth retrying: rate limit, server error or no answer at all. */
export const retryable = (status) => status === 0 || status === 429 || status >= 500;

const enc = encodeURIComponent;
let cachedField = null;

/** Our Form field's id from its custom key (`…/static/form`), cached for the life of the function instance. */
export async function findFormFieldId(jira, fieldKey) {
  if (cachedField?.key === fieldKey) return cachedField.id;
  const r = await jira('GET', '/rest/api/3/field');
  if (r.status !== 200) return { retry: retryable(r.status), status: r.status, retryAfter: r.retryAfter };
  const ours = (Array.isArray(r.json) ? r.json : []).find((f) => f?.schema?.custom === fieldKey);
  if (!ours) return null;
  cachedField = { key: fieldKey, id: ours.id };
  return ours.id;
}

export const resetFieldCache = () => { cachedField = null; };

const keysOf = (errors) => Object.keys(errors || {}).join(',');

/**
 * @param {{ issueId: string, fieldKey: string, jira: Function, log?: Function }} args
 * @returns {Promise<{ outcome: string, key?: string, copied?: string[], refused?: string[], ignored?: string[],
 *   hidden?: string[], retryAfter?: number }>} outcome `retry` asks the trigger to return an InvocationError
 */
export async function runCopy({ issueId, fieldKey, jira, log = () => {} }) {
  const t0 = Date.now();
  const done = (result) => {
    log(JSON.stringify({ copy: result.outcome, key: result.key ?? issueId, copied: result.copied, refused: result.refused, ignored: result.ignored, hidden: result.hidden, status: result.status, ms: Date.now() - t0 }));
    return result;
  };
  const retry = (r, step) => done({ outcome: 'retry', step, status: r.status, retryAfter: r.retryAfter });

  const wasCached = cachedField?.key === fieldKey;
  let fieldId = await findFormFieldId(jira, fieldKey);
  if (fieldId && typeof fieldId === 'object') return fieldId.retry ? retry(fieldId, 'field') : done({ outcome: 'failed', step: 'field', status: fieldId.status });
  if (!fieldId) return done({ outcome: 'no-field' });

  const got = await jira('GET', `/rest/api/3/issue/${enc(issueId)}?fields=*all`);
  if (got.status === 404) return done({ outcome: 'gone' });
  if (got.status !== 200) return retryable(got.status) ? retry(got, 'issue') : done({ outcome: 'failed', step: 'issue', status: got.status });
  const key = got.json?.key;
  const fields = got.json?.fields || {};

  let parsed = parseReceipt(fields[fieldId]);
  if (!parsed.ok && wasCached && !(fieldId in fields)) {
    // `fields=*all` lists every field, empty ones too: a missing id means the field was recreated (same key,
    // new id) since this instance cached it. Look it up once more.
    resetFieldCache();
    const fresh = await findFormFieldId(jira, fieldKey);
    if (typeof fresh === 'string' && fresh !== fieldId) { fieldId = fresh; parsed = parseReceipt(fields[fieldId]); }
  }
  if (!parsed.ok) return done({ outcome: 'no-receipt', key });

  const projectId = fields.project?.id;
  const typeId = fields.issuetype?.id;
  if (!projectId || !typeId) return done({ outcome: 'failed', step: 'context', key });
  const prop = await jira('GET', `/rest/api/3/project/${enc(projectId)}/properties/${enc(PROPERTY_PREFIX + typeId)}`);
  if (prop.status === 404) return done({ outcome: 'no-form', key });
  if (prop.status !== 200) return retryable(prop.status) ? retry(prop, 'form') : done({ outcome: 'failed', step: 'form', status: prop.status, key });

  const plan = planCopy(prop.json?.value, parsed.receipt, fields);
  const ids = Object.keys(plan.fields);
  const base = { key, ignored: plan.ignored, hidden: plan.hidden };
  if (!ids.length) return done({ ...base, outcome: 'nothing', copied: [] });

  const put = (body) => jira('PUT', `/rest/api/3/issue/${enc(issueId)}?notifyUsers=false`, { fields: body, historyMetadata: HISTORY });
  const all = await put(plan.fields);
  if (all.status === 204 || all.status === 200) return done({ ...base, outcome: 'copied', copied: ids });
  if (retryable(all.status)) return retry(all, 'put');
  if (all.status !== 400) return done({ ...base, outcome: 'failed', step: 'put', status: all.status });

  // one refused answer must not lose the others.
  const copied = [];
  const refused = [];
  for (const id of ids) {
    const one = await put({ [id]: plan.fields[id] });
    if (one.status === 204 || one.status === 200) copied.push(id);
    else if (retryable(one.status)) return retry(one, 'put-one');
    else refused.push(id);
  }
  log(JSON.stringify({ copy: 'refused-detail', key, fields: refused, errors: keysOf(all.json?.errors) }));
  return done({ ...base, outcome: copied.length ? 'partial' : 'refused', copied, refused });
}
