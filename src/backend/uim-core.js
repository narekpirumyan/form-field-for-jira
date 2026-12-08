// Keeps one UI modification per project and work type in step with its saved form.
// The UIM's data carries the fields to hide, so the UIM itself reads nothing at Create time.
// Pure: Jira is injected as `jira(method, path, body)` → { status, json }.

export const uimName = (projectId, issueTypeId) => `form-field:${projectId}:${issueTypeId}`;

/** Field ids the UIM hides: every field the form maps, once. */
export const fieldsToHide = (def) => [...new Set((def?.questions || []).map((q) => q.field).filter((f) => typeof f === 'string' && f))];

export const uimData = (hide) => JSON.stringify({ v: 1, hide });

/** What to do with the UIMs named for this project and work type: create, update, delete, or nothing. */
export function planUim(existing, { projectId, issueTypeId, hide }) {
  const name = uimName(projectId, issueTypeId);
  const mine = (existing || []).filter((u) => u?.name === name);
  const [keep, ...extra] = mine;
  const steps = extra.map((u) => ({ op: 'delete', id: u.id }));
  if (!hide.length) return [...mine.map((u) => ({ op: 'delete', id: u.id }))];
  const context = { projectId: String(projectId), issueTypeId: String(issueTypeId), viewType: 'GIC' };
  if (!keep) return [...steps, { op: 'create', body: { name, data: uimData(hide), contexts: [context] } }];
  const sameData = keep.data === uimData(hide);
  const ctx = keep.contexts || [];
  const sameCtx = ctx.length === 1 && String(ctx[0].projectId) === context.projectId && String(ctx[0].issueTypeId) === context.issueTypeId && ctx[0].viewType === 'GIC';
  if (sameData && sameCtx) return steps;
  return [...steps, { op: 'update', id: keep.id, body: { data: uimData(hide), contexts: [context] } }];
}

/** Every UI modification the app owns (Jira lists only the calling app's). */
export async function listUims(jira) {
  const out = [];
  for (let startAt = 0; startAt < 5000; startAt += 50) {
    const r = await jira('GET', `/rest/api/3/uiModifications?startAt=${startAt}&maxResults=50&expand=data,contexts`);
    if (r.status !== 200) throw new Error(`uiModifications ${r.status}`);
    const page = r.json?.values || [];
    out.push(...page);
    if (r.json?.isLast !== false || !page.length) break;
  }
  return out;
}

/** Brings the UIM of one project and work type in line with the stored form. Returns what it did. */
export async function syncUim(jira, { projectId, issueTypeId, def }) {
  const steps = planUim(await listUims(jira), { projectId, issueTypeId, hide: fieldsToHide(def) });
  for (const s of steps) {
    const r = s.op === 'create' ? await jira('POST', '/rest/api/3/uiModifications', s.body)
      : s.op === 'update' ? await jira('PUT', `/rest/api/3/uiModifications/${encodeURIComponent(s.id)}`, s.body)
        : await jira('DELETE', `/rest/api/3/uiModifications/${encodeURIComponent(s.id)}`);
    if (r.status >= 300) throw new Error(`${s.op} UI modification: ${r.status}`);
  }
  return { steps: steps.map((s) => s.op), hidden: fieldsToHide(def).length };
}

/** Every work type of one project at once: one list call, then the steps per work type. `forms` maps a work type
 *  id to its stored form; a UIM of this project whose work type has no form is deleted. */
export async function syncProject(jira, { projectId, forms }) {
  const existing = await listUims(jira);
  const prefix = `form-field:${projectId}:`;
  const types = new Set([...forms.keys()]);
  for (const u of existing) if (typeof u?.name === 'string' && u.name.startsWith(prefix)) types.add(u.name.slice(prefix.length));
  const done = {};
  for (const issueTypeId of [...types].sort()) {
    const steps = planUim(existing, { projectId, issueTypeId, hide: fieldsToHide(forms.get(issueTypeId)) });
    for (const s of steps) {
      const r = s.op === 'create' ? await jira('POST', '/rest/api/3/uiModifications', s.body)
        : s.op === 'update' ? await jira('PUT', `/rest/api/3/uiModifications/${encodeURIComponent(s.id)}`, s.body)
          : await jira('DELETE', `/rest/api/3/uiModifications/${encodeURIComponent(s.id)}`);
      if (r.status >= 300) throw new Error(`${s.op} UI modification: ${r.status}`);
    }
    if (steps.length) done[issueTypeId] = steps.map((x) => x.op);
  }
  return done;
}
