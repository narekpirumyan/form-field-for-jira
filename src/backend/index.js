// Forge entry points. The copy trigger: after create, write the form answers into their Jira fields.
import api, { assumeTrustedRoute, getAppContext } from '@forge/api';
import { InvocationError, InvocationErrorCode } from '@forge/events';
import { runCopy } from './copy-core.js';

export const FIELD_MODULE_KEY = 'form';

/** asApp Jira call for copy-core. Paths are built there from encoded ids only. */
async function jira(method, path, body) {
  try {
    const r = await api.asApp().requestJira(assumeTrustedRoute(path), {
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
    const after = Number.parseInt(r.headers.get('Retry-After') ?? '', 10);
    return { status: r.status, json, retryAfter: Number.isFinite(after) ? after : undefined };
  } catch {
    return { status: 0, json: null }; // network: retryable
  }
}

/** Our field's custom key: ari:cloud:ecosystem::extension/<app>/<environment>/static/form */
function fieldKey() {
  const { appAri, environmentAri } = getAppContext();
  return `ari:cloud:ecosystem::extension/${appAri.appId}/${environmentAri.environmentId}/static/${FIELD_MODULE_KEY}`;
}

export const copy = async (event) => {
  const issueId = event?.issue?.id;
  if (!issueId) return undefined;
  // customFieldsStatus says whether the filter saw the receipt or let the event through unseen (OMITTED).
  const status = event?.customFieldsStatus ?? null;
  const result = await runCopy({ issueId, fieldKey: fieldKey(), jira, log: (line) => console.log(line, JSON.stringify({ customFieldsStatus: status })) });
  if (result.outcome !== 'retry') return undefined;
  const attempt = event?.retryContext?.retryCount ?? 0;
  return new InvocationError({
    retryAfter: Math.min(900, result.retryAfter ?? 30 * 2 ** attempt),
    retryReason: result.status === 429 ? InvocationErrorCode.FUNCTION_UPSTREAM_RATE_LIMITED : InvocationErrorCode.FUNCTION_RETRY_REQUEST,
    retryData: { step: result.step ?? null },
  });
};
