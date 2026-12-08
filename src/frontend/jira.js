// Jira reads shared by the Create form and the builder (as the person, through the bridge).
import { requestJira } from '@forge/bridge';
import { indexMeta } from '../shared/types.js';

export async function getJson(path) {
  const r = await requestJira(path);
  if (r.status === 404) return { status: 404, body: null };
  return { status: r.status, body: await r.json().catch(() => null) };
}

/** Create metadata of one work type, every page, as indexMeta(). */
export async function loadCreateMeta(projectId, typeId) {
  const fields = [];
  for (let startAt = 0; startAt < 2000; startAt += 200) {
    const r = await getJson(`/rest/api/3/issue/createmeta/${projectId}/issuetypes/${typeId}?startAt=${startAt}&maxResults=200`);
    if (r.status !== 200) throw new Error(`createmeta ${r.status}`);
    const page = r.body?.fields || r.body?.values || [];
    fields.push(...page);
    const total = Number(r.body?.total);
    if (page.length === 0 || (Number.isFinite(total) ? fields.length >= total : page.length < 200)) break;
  }
  return indexMeta(fields);
}
