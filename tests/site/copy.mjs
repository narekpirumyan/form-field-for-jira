// T-CPY: the copy trigger on real creates. Development site, project FFS, work type Task.
// Writes a test form to the FFS Task property (restored after), creates work items through REST with a
// receipt, waits for the trigger, checks the fields and the history, and deletes the work items.
// Usage: node tests/site/copy.mjs
import { sameValue } from '../../src/shared/copy.js';
import { textToAdf } from '../../src/shared/receipt.js';
import { jira, sleep } from './jira.mjs';
import { F, TASK, createIssue, deleteIssue, formFieldId, getForm, putForm, deleteForm } from './fixtures.mjs';

const FORM = await formFieldId();
const me = (await jira('GET', '/rest/api/3/myself')).json.accountId;
const OTHER = process.env.SITE_TEST_OTHER_ACCOUNT_ID; // optional: a second account for the multi-user answer
const WAIT_MS = 45000;

const q = (id, field, more = {}) => ({ id, field, label: `L-${id}`, required: false, ...more });
const ALL = {
  [F.text]: 'copy text',
  [F.paragraph]: textToAdf('line one\nline two'),
  [F.number]: 42.5,
  [F.date]: '2026-12-20',
  [F.datetime]: '2026-12-20T10:30:00.000+0100',
  [F.select]: { id: '10694' },
  [F.multi]: [{ id: '10696' }, { id: '10698' }],
  [F.user]: { accountId: me },
  [F.checkboxes]: [{ id: '10699' }],
  [F.radio]: { id: '10703' },
  [F.multiuser]: OTHER ? [{ accountId: me }, { accountId: OTHER }] : [{ accountId: me }],
  [F.url]: 'https://example.com/evidence',
  [F.cascading]: { id: '10705', child: { id: '10708' } },
  priority: { id: '2' },
  labels: ['ff-copy', 'second'],
  components: [{ id: '10186' }],
  fixVersions: [{ id: '10133' }],
};
const FULL = { schema: 1, issueTypeId: TASK, version: 7, updated: null, updatedBy: null, questions: Object.keys(ALL).map((f, i) => q(`q${i + 1}`, f)) };

const created = [];
let passed = 0;
let failed = 0;
const report = (id, name, ok, detail = '') => {
  if (ok) passed += 1;
  else failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${ok || !detail ? '' : `\n  ${detail}`}`);
};

async function create(fields, typeId = TASK) {
  const r = await createIssue(typeId, fields);
  if (r.status !== 201) throw new Error(`create ${r.status} ${r.text.slice(0, 300)}`);
  created.push(r.json.key);
  return r.json.key;
}

const receipt = (answers, extra = {}) => ({ [FORM]: { ff: 1, form: 7, answers, ...extra } });

/** Changelog entries the app wrote (historyMetadata type form-field:answers). */
async function appEntries(key) {
  const r = await jira('GET', `/rest/api/3/issue/${key}/changelog?maxResults=100`);
  return (r.json?.values || []).filter((h) => h.historyMetadata?.type === 'form-field:answers');
}

/** Waits until every field in `want` holds its value (sameValue), or the timeout. Returns the fields read last. */
async function waitFor(key, want, ms = WAIT_MS) {
  const ids = Object.keys(want);
  const t0 = Date.now();
  let fields = {};
  while (Date.now() - t0 < ms) {
    fields = (await jira('GET', `/rest/api/3/issue/${key}?fields=${ids.join(',')}`)).json?.fields || {};
    if (ids.every((id) => sameValue(fields[id], want[id]))) return { ok: true, fields, ms: Date.now() - t0 };
    await sleep(2000);
  }
  return { ok: false, fields, ms: Date.now() - t0 };
}

const differing = (fields, want) => Object.keys(want).filter((id) => !sameValue(fields[id], want[id]));

const original = await getForm(TASK);
try {
  await putForm(TASK, FULL);

  // T-CPY-01: every type copied, one history entry by the app.
  {
    const key = await create(receipt(ALL));
    const w = await waitFor(key, ALL);
    report('T-CPY-01', `all 17 types copied (${key}, ${w.ms} ms)`, w.ok, `not copied: ${differing(w.fields, ALL).join(', ')}`);
    await sleep(3000);
    const entries = await appEntries(key);
    report('T-CPY-01b', 'one history entry by the app (form-field:answers)', entries.length === 1, `entries: ${entries.length}`);
    report('T-CPY-01c', 'the entry is authored by the app with our description', entries[0]?.historyMetadata?.activityDescription === 'Form Field copied the form answers' && entries[0]?.historyMetadata?.actor?.type === 'application', JSON.stringify(entries[0]?.historyMetadata ?? null));
  }

  // T-CPY-02: values already there → no write.
  {
    const same = { [F.text]: 'already', [F.select]: { id: '10693' } };
    const key = await create({ ...same, ...receipt(same) });
    await sleep(20000);
    const entries = await appEntries(key);
    report('T-CPY-02', 'values already equal: no history entry', entries.length === 0, `entries: ${entries.length}`);
  }

  // T-CPY-03 / 04: a crafted receipt cannot reach fields outside the form or hidden questions.
  await putForm(TASK, { ...FULL, questions: [q('q1', F.select), q('q2', F.text, { showWhen: { field: F.select, op: 'in', values: ['10694'] } }), q('q3', F.number)] });
  {
    const key = await create(receipt({ [F.select]: { id: '10693' }, [F.text]: 'hidden answer', [F.url]: 'https://not-in-form.example', [F.number]: 7 }));
    const w = await waitFor(key, { [F.select]: { id: '10693' }, [F.number]: 7 });
    report('T-CPY-03a', 'form answers copied', w.ok, `not copied: ${differing(w.fields, { [F.select]: { id: '10693' }, [F.number]: 7 }).join(', ')}`);
    await sleep(3000);
    const f = (await jira('GET', `/rest/api/3/issue/${key}?fields=${F.url},${F.text}`)).json.fields;
    report('T-CPY-03', 'a field not in the form is not written', f[F.url] == null, `url = ${f[F.url]}`);
    report('T-CPY-04', 'a hidden question\'s answer is not written', f[F.text] == null, `text = ${f[F.text]}`);
  }

  // T-CPY-05: one refused answer does not lose the others.
  await putForm(TASK, { ...FULL, questions: [q('q1', F.select), q('q2', F.number), q('q3', F.text)] });
  {
    const key = await create(receipt({ [F.select]: { id: '99999' }, [F.number]: 3, [F.text]: 'kept' }));
    const w = await waitFor(key, { [F.number]: 3, [F.text]: 'kept' });
    report('T-CPY-05', 'an invalid option is refused, the other answers are copied', w.ok, `not copied: ${differing(w.fields, { [F.number]: 3, [F.text]: 'kept' }).join(', ')}`);
  }

  // T-CPY-06: no receipt → nothing written by the app.
  {
    const key = await create({ [F.text]: 'plain create' });
    await sleep(15000);
    report('T-CPY-06', 'no receipt: no history entry', (await appEntries(key)).length === 0);
  }

  // T-CPY-07: a receipt over 25 KB (Jira omits custom fields from the event) is still copied.
  await putForm(TASK, { ...FULL, questions: [q('q1', F.paragraph), q('q2', F.select)] });
  {
    const big = { [F.paragraph]: textToAdf('p'.repeat(32580)), [F.select]: { id: '10695' } };
    const key = await create(receipt(big));
    const w = await waitFor(key, big);
    report('T-CPY-07', `receipt near the 32 KB maximum still copied (${w.ms} ms)`, w.ok, `not copied: ${differing(w.fields, big).join(', ')}`);
  }
} finally {
  if (original) await putForm(TASK, original);
  else await deleteForm(TASK);
  for (const key of created) await deleteIssue(key);
}

console.log(`\n${passed} passed, ${failed} failed (created and deleted ${created.length} work items)`);
process.exit(failed ? 1 : 0);
