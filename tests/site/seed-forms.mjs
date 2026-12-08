// Demo forms (v1 shape) on project FFS for the Create dialog checks (T-DLG). Development site only.
// Task: every supported type with chained conditions. Story: a short form, to check switching work type.
// Usage: node tests/site/seed-forms.mjs            write both forms (validated first)
//        node tests/site/seed-forms.mjs --clear    delete both forms
import { jira } from './jira.mjs';
import { F, TASK, STORY, deleteForm, putForm, projectId } from './fixtures.mjs';
import { errorsOf, validate } from '../../src/shared/definition.js';
import { indexMeta } from '../../src/shared/types.js';

const q = (id, field, label, required, showWhen) => ({ id, field, label, required, ...(showWhen ? { showWhen } : {}) });
const when = (field, op, values) => ({ field, op, values });
const form = (issueTypeId, questions) => ({ schema: 1, issueTypeId, version: 1, updated: new Date().toISOString(), updatedBy: null, questions });

export const TASK_FORM = form(TASK, [
  q('q1', F.select, 'Request kind', true),
  q('q2', F.paragraph, 'Why is this an exception?', true, when(F.select, 'in', ['10694'])),
  q('q3', F.radio, 'Impact', true, when(F.select, 'notIn', ['10693'])),
  q('q4', F.url, 'Link to the evidence', false, when(F.radio, 'in', ['10702'])),
  q('q5', F.cascading, 'Area', false),
  q('q6', F.date, 'Needed by', true, when(F.cascading, 'in', ['10705'])),
  q('q7', F.checkboxes, 'Checks done', false),
  q('q8', F.number, 'Estimate in hours', true, when(F.checkboxes, 'in', ['10700'])),
  q('q9', F.text, 'Short reference', false),
  q('q10', F.multi, 'Colours', false),
  q('q11', F.user, 'Reviewer', true, when(F.multi, 'in', ['10696'])),
  q('q12', F.datetime, 'Start at', false),
  q('q13', F.multiuser, 'People to inform', false),
]);

export const STORY_FORM = form(STORY, [
  q('q1', F.radio, 'Size', true),
  q('q2', F.text, 'Why so big?', true, when(F.radio, 'in', ['10704'])),
]);

async function meta(typeId) {
  const r = await jira('GET', `/rest/api/3/issue/createmeta/${await projectId()}/issuetypes/${typeId}?maxResults=200`);
  return indexMeta(r.json.fields || r.json.values || []);
}

if (process.argv.includes('--clear')) {
  await deleteForm(TASK);
  await deleteForm(STORY);
  console.log('Deleted the FFS Task and Story forms.');
} else {
  for (const def of [TASK_FORM, STORY_FORM]) {
    const errors = errorsOf(validate(def, await meta(def.issueTypeId)));
    if (errors.length) throw new Error(`Form for ${def.issueTypeId} is not valid: ${JSON.stringify(errors)}`);
    await putForm(def.issueTypeId, def);
    console.log(`Wrote the form for work type ${def.issueTypeId}: ${def.questions.length} questions.`);
  }
}
