// T-CHK: the Form field's validation expression on real creates. Development site, project FFS.
// Writes test forms to the FFS Task property, creates work items through REST, deletes them afterwards and
// restores the Task form it found. Usage: node tests/site/check.mjs
import { buildReceipt } from '../../src/shared/receipt.js';
import { F, TASK, BUG, createIssue, deleteIssue, formFieldId, getForm, putForm, deleteForm } from './fixtures.mjs';

const FORM = await formFieldId();
const q = (id, field, more = {}) => ({ id, field, label: `L-${id}`, required: true, ...more });
const on = (field, op, values) => ({ showWhen: { field, op, values } });
const def = (questions, version = 1) => ({ schema: 1, issueTypeId: TASK, version, updated: null, updatedBy: null, questions });

const MAIN = def([
  q('q1', F.select),
  q('q2', F.text, on(F.select, 'in', ['10694'])),
  q('q3', F.radio, on(F.select, 'notIn', ['10693'])),
  q('q4', F.url, on(F.radio, 'in', ['10702'])),
  q('q5', F.cascading, { required: false }),
  q('q6', F.date, on(F.cascading, 'in', ['10705'])),
  q('q7', F.checkboxes, { required: false }),
  q('q8', F.number, on(F.checkboxes, 'in', ['10700'])),
]);

const created = [];
let failed = 0;
let passed = 0;

async function expectCreate(id, name, fields, want) {
  const r = await createIssue(TASK, fields);
  if (r.status === 201) created.push(r.json.key);
  const msg = r.status === 201 ? null : JSON.stringify(r.json?.errors ?? r.json);
  const ok = want.status === r.status && (!want.message || (msg && msg.includes(want.message)));
  if (ok) passed += 1;
  else failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${ok ? '' : `\n  want ${want.status} ${want.message ?? ''}\n  got  ${r.status} ${msg ?? ''}`}`);
}

const receipt = (answers, extra = {}) => ({ [FORM]: { ff: 1, form: 1, answers, ...extra } }); // the Form field is an object field

const original = await getForm(TASK);
try {
  await putForm(TASK, MAIN);

  await expectCreate('T-CHK-01', 'no Form value passes', {}, { status: 201 });
  await expectCreate('T-CHK-02', 'required visible question missing', receipt({ [F.select]: { id: '10694' } }), { status: 400, message: 'Answer these questions: L-q2, L-q3' });
  await expectCreate('T-CHK-03', 'an object that is not a receipt', { [FORM]: { foo: 'bar' } }, { status: 400, message: 'could not be read' });
  await expectCreate('T-CHK-03b', 'a string value is refused (object field)', { [FORM]: 'not json' }, { status: 400 });
  await expectCreate('T-CHK-04', 'notIn source answered with a listed option hides the dependant', receipt({ [F.select]: { id: '10693' } }), { status: 201 });
  await expectCreate('T-CHK-04b', 'Other: notIn shows q3, which is missing', receipt({ [F.select]: { id: '10695' } }), { status: 400, message: 'Answer these questions: L-q3' });
  await expectCreate('T-CHK-05', 'cascading parent+child satisfies a parent condition: q6 shown and missing', receipt({ [F.select]: { id: '10693' }, [F.cascading]: { id: '10705', child: { id: '10708' } } }), { status: 400, message: 'L-q6' });
  await expectCreate('T-CHK-05b', 'cascading answered with q6 given', receipt({ [F.select]: { id: '10693' }, [F.cascading]: { id: '10705', child: { id: '10708' } }, [F.date]: '2026-12-31' }), { status: 201 });
  await expectCreate('T-CHK-06', 'multi-value any-of shows q8 (missing)', receipt({ [F.select]: { id: '10693' }, [F.checkboxes]: [{ id: '10699' }, { id: '10700' }] }), { status: 400, message: 'L-q8' });
  await expectCreate('T-CHK-07', 'chain: radio B (not A) keeps q4 hidden', receipt({ [F.select]: { id: '10695' }, [F.radio]: { id: '10703' } }), { status: 201 });
  await expectCreate('T-CHK-07b', 'chain: radio A shows q4 (missing)', receipt({ [F.select]: { id: '10695' }, [F.radio]: { id: '10702' } }), { status: 400, message: 'L-q4' });
  await expectCreate('T-CHK-08', 'skip relaxes a required field', receipt({}, { skip: [F.select] }), { status: 201 });
  await expectCreate('T-CHK-08b', 'receipt from buildReceipt passes', { [FORM]: buildReceipt(MAIN, { [F.select]: { id: '10694' }, [F.text]: 'why', [F.radio]: { id: '10703' } }) }, { status: 201 });
  await expectCreate('T-CHK-08c', 'not ours (ff 2)', { [FORM]: { ff: 2, answers: {} } }, { status: 400, message: 'could not be read' });

  await expectCreate('T-CHK-11', 'a visible text answer over 255 characters is refused', receipt({ [F.select]: { id: '10694' }, [F.text]: 'y'.repeat(256), [F.radio]: { id: '10703' } }), { status: 400, message: 'Shorten these answers to 255 characters or fewer: L-q2' });
  await expectCreate('T-CHK-11b', 'exactly 255 characters passes', receipt({ [F.select]: { id: '10694' }, [F.text]: 'y'.repeat(255), [F.radio]: { id: '10703' } }), { status: 201 });
  await expectCreate('T-CHK-11c', 'a long answer to a hidden question is not checked (the copy ignores it)', receipt({ [F.select]: { id: '10693' }, [F.text]: 'y'.repeat(300) }), { status: 201 });
  await expectCreate('T-CHK-12', 'a receipt over 32,768 bytes is refused by Jira', receipt({ [F.select]: { id: '10693' }, [F.paragraph]: 'z'.repeat(33000) }), { status: 400, message: 'Specify a valid value for Form' });

  // T-CHK-09: a work type without a form passes even with a receipt.
  await deleteForm(BUG);
  {
    const r = await createIssue(BUG, receipt({}));
    if (r.status === 201) created.push(r.json.key);
    const ok = r.status === 201 || (r.status === 400 && JSON.stringify(r.json).includes(FORM) && !JSON.stringify(r.json).includes('Answer'));
    if (ok) passed += 1;
    else failed += 1;
    console.log(`${ok ? 'PASS' : 'FAIL'} T-CHK-09 work type without a form (Bug) is not checked: ${r.status} ${r.status === 201 ? '' : JSON.stringify(r.json?.errors)}`);
  }

  // T-CHK-10: the largest form the property holds (32,768 bytes) still evaluates on create.
  const bigForm = (n) => {
    const qs = [{ id: 'q0', field: F.select, required: true }];
    for (let i = 1; i < n; i += 1) qs.push({ id: `q${i}`, field: `customfield_${30000 + i}`, required: true, showWhen: { field: F.select, op: 'in', values: ['10694'] } });
    return def(qs);
  };
  let largest = 200;
  while (Buffer.byteLength(JSON.stringify(bigForm(largest + 1))) <= 32768) largest += 1;
  for (const n of [200, largest]) {
    const big = bigForm(n);
    const answers = { [F.select]: { id: '10694' } };
    for (let i = 1; i < n - 1; i += 1) answers[`customfield_${30000 + i}`] = 'x';
    const size = Buffer.byteLength(JSON.stringify(big));
    await putForm(TASK, big);
    await expectCreate('T-CHK-10', `${n} questions (${size} chars): last missing is named`, receipt(answers), { status: 400, message: `customfield_${30000 + n - 1}` });
    answers[`customfield_${30000 + n - 1}`] = 'x';
    await expectCreate('T-CHK-10b', `${n} questions: all answered passes`, receipt(answers), { status: 201 });
  }
} finally {
  if (original) await putForm(TASK, original);
  else await deleteForm(TASK);
  for (const key of created) await deleteIssue(key);
}

console.log(`\n${passed} passed, ${failed} failed (created and deleted ${created.length} work items)`);
process.exit(failed ? 1 : 0);
