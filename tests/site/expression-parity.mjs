// T-EXP: the validation expression (src/expression/check.jexp) gives the same verdict as the JS rules
// (src/shared/evaluate.js) for a table of forms and receipts. Runs the expression through Jira's
// POST /rest/api/3/expression/evaluate with `form` and `value` replaced by literals, so it needs no app
// and writes nothing. Usage: node tests/site/expression-parity.mjs
import { readFileSync } from 'node:fs';
import { missingRequired, tooLongAnswers } from '../../src/shared/evaluate.js';
import { buildReceipt, parseReceipt } from '../../src/shared/receipt.js';
import { jira } from './jira.mjs';

const SRC = readFileSync(new URL('../../src/expression/check.jexp', import.meta.url), 'utf8');
// Jira expressions return null for JSON.parse of a double-quoted literal with \" escapes; single quotes work.
const lit = (s) => {
  if (String(s).includes("'")) throw new Error('test data must not contain single quotes');
  return `'${s}'`;
};

function withLiterals(form, value) {
  const lines = SRC.replace(/\r\n/g, '\n').trimEnd().split('\n');
  const out = lines.map((l) => {
    if (l.startsWith('let typeId')) return 'let typeId = "10002";';
    if (l.startsWith('let form')) return `let form = ${form == null ? 'null' : `JSON.parse(${lit(JSON.stringify(form))})`};`;
    if (l.startsWith('let sub')) return `let sub = ${value == null ? 'null' : typeof value === 'object' ? `JSON.parse(${lit(JSON.stringify(value))})` : typeof value === 'string' ? lit(value) : JSON.stringify(value)};`;
    return l;
  });
  return out.join('\n');
}

const S = 'customfield_10871'; // select
const R = 'customfield_10879'; // radio
const C = 'customfield_10882'; // cascading
const M = 'customfield_10878'; // checkboxes
const T = 'customfield_10870'; // text
const U = 'customfield_10881'; // url
const P = 'customfield_10875'; // paragraph
const q = (id, field, more = {}) => ({ id, field, label: `L-${id}`, required: true, ...more });
const on = (field, op, values) => ({ showWhen: { field, op, values } });
const form = (questions) => ({ schema: 1, issueTypeId: '10002', version: 1, questions });

const F1 = form([q('q1', S), q('q2', T, on(S, 'in', ['10601'])), q('q3', R, on(S, 'notIn', ['10600'])), q('q4', U, on(R, 'in', ['10702']))]);
const F2 = form([q('q1', C, { required: false }), q('q2', T, on(C, 'in', ['10705'])), q('q3', U, on(C, 'in', ['10708']))]);
const F3 = form([q('q1', M, { required: false }), q('q2', T, on(M, 'in', ['10700'])), q('q3', U, on(M, 'notIn', ['10700']))]);
const F4 = form([q('q1', P), q('q2', 'labels'), q('q3', 'customfield_10880', { required: false }), q('q4', T, { required: false })]);

const cases = [
  ['no value passes', F1, null],
  ['no form passes', null, { answers: {} }],
  ['a string value is not ours', F1, 'nope'],
  ['a number value is not ours', F1, 7],
  ['a list value is not ours', F1, [{ ff: 1 }]],
  ['not ours', F1, { raw: { ff: 2 } }],
  ['answers that are not a map count as none', F1, { raw: { ff: 1, form: 1, answers: ['x'] } }],
  ['empty answers: only unconditioned required missing', F1, { answers: {} }],
  ['select Exception: q2, q3 shown and missing', F1, { answers: { [S]: { id: '10601' } } }],
  ['select Standard: q3 hidden (notIn hit), q2 hidden', F1, { answers: { [S]: { id: '10600' } } }],
  ['chain: radio A shows q4', F1, { answers: { [S]: { id: '10602' }, [R]: { id: '10702' } } }],
  ['chain complete', F1, { answers: { [S]: { id: '10602' }, [R]: { id: '10702' }, [U]: 'https://x.test' } }],
  ['blank text counts as empty', F1, { answers: { [S]: { id: '10601' }, [T]: '   ', [R]: { id: '10703' } } }],
  ['skip relaxes required and the source', F1, { answers: {}, skip: [S] }],
  ['cascading parent only: q2 shown, q3 hidden', F2, { answers: { [C]: { id: '10705' } } }],
  ['cascading parent+child: q2 and q3 shown', F2, { answers: { [C]: { id: '10705', child: { id: '10708' } } } }],
  ['cascading other parent: none shown', F2, { answers: { [C]: { id: '10706', child: { id: '10709' } } } }],
  ['checkboxes any-of', F3, { answers: { [M]: [{ id: '10699' }, { id: '10700' }] } }],
  ['checkboxes none-of', F3, { answers: { [M]: [{ id: '10699' }] } }],
  ['checkboxes empty list: dependants hidden', F3, { answers: { [M]: [] } }],
  ['ADF, labels answered', F4, { answers: { [P]: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }, labels: ['a'] } }],
  ['text of 255 characters passes', F4, { answers: { [P]: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }, labels: ['a'], [T]: 'y'.repeat(255) } }],
  ['text of 256 characters is too long', F4, { answers: { [P]: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }, labels: ['a'], [T]: 'y'.repeat(256) } }],
  ['a label of 256 characters is too long', F4, { answers: { [P]: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }, labels: ['a', 'z'.repeat(256)] } }],
  ['missing comes before too long', F4, { answers: { [T]: 'y'.repeat(300) } }],
  ['empty labels list is missing', F4, { answers: { [P]: { type: 'doc', version: 1, content: [] }, labels: [] } }],
];

function expected(def, value) {
  if (value == null) return true;
  if (def == null) return true;
  const r = parseReceipt(typeof value === 'string' ? JSON.stringify(value) : value);
  if (!r.ok) return 'The form answers could not be read. Open the form again and fill it in.';
  const miss = missingRequired(def, r.receipt.answers, { skip: r.receipt.skip });
  if (miss.length) return `Answer these questions: ${miss.map((x) => x.label ?? x.field).join(', ')}`;
  const long = tooLongAnswers(def, r.receipt.answers);
  return long.length ? `Shorten these answers to 255 characters or fewer: ${long.map((x) => x.label ?? x.field).join(', ')}` : true;
}

let failed = 0;
for (const [name, def, v] of cases) {
  const value = v == null || typeof v !== 'object' || Array.isArray(v) ? v : v.raw ?? { ff: 1, form: 1, ...v };
  const want = expected(def, value);
  const res = await jira('POST', '/rest/api/3/expression/evaluate', { expression: withLiterals(def, value) });
  const got = res.status === 200 ? res.json.value : `HTTP ${res.status}: ${res.text.slice(0, 200)}`;
  const ok = got === want;
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} T-EXP ${name}${ok ? '' : `\n  want: ${JSON.stringify(want)}\n  got:  ${JSON.stringify(got)}`}`);
}

// The receipt our dialog builds always passes when every visible required question is answered.
const built = buildReceipt(F1, { [S]: { id: '10601' }, [T]: 'why', [R]: { id: '10703' } });
const res = await jira('POST', '/rest/api/3/expression/evaluate', { expression: withLiterals(F1, built) });
const ok = res.json?.value === true;
if (!ok) failed += 1;
console.log(`${ok ? 'PASS' : 'FAIL'} T-EXP receipt built by buildReceipt passes${ok ? '' : `: ${res.text.slice(0, 200)}`}`);

// Size (T-CHK-10) is tested with real creates in tests/site/check.mjs: this endpoint caps expressions at
// 10,000 characters, so a large form cannot be inlined here.
console.log(`\n${cases.length + 1 - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
