// Shared fixtures for site tests on the development site: project FFS and its test fields.
import { readFileSync } from 'node:fs';
import { jira } from './jira.mjs';

export const PROJECT = 'FFS';
export const TASK = '10002';
export const STORY = '10022';
export const BUG = '10005';
export const SCREEN = '10605'; // FFS: Kanban Default Screen (Task, Story, Sub-task)

export const F = {
  text: 'customfield_10870', select: 'customfield_10871', multi: 'customfield_10872', user: 'customfield_10873',
  date: 'customfield_10874', paragraph: 'customfield_10875', number: 'customfield_10876', datetime: 'customfield_10877',
  checkboxes: 'customfield_10878', radio: 'customfield_10879', multiuser: 'customfield_10880', url: 'customfield_10881',
  cascading: 'customfield_10882',
};

export const APP_FIELD_KEY = 'form'; // the object field

/** The app's uuid, read from manifest.yml so the tests follow whichever app is registered. */
const APP_UUID = readFileSync(new URL('../../manifest.yml', import.meta.url), 'utf8')
  .match(/id:\s*ari:cloud:ecosystem::app\/([0-9a-f-]{36})/)[1];

/** Our Form field's id: the Forge custom field of this app whose key ends with our module key. */
export async function formFieldId() {
  const r = await jira('GET', '/rest/api/3/field');
  const ours = (r.json || []).filter((f) => f.custom && String(f.schema?.custom || '').endsWith(`/static/${APP_FIELD_KEY}`) && String(f.schema?.custom || '').startsWith(`ari:cloud:ecosystem::extension/${APP_UUID}/`));
  if (ours.length !== 1) throw new Error(`Expected one Form field of this app, found ${ours.length}`);
  return ours[0].id;
}

export async function projectId() {
  const r = await jira('GET', `/rest/api/3/project/${PROJECT}`);
  return r.json.id;
}

export const formKey = (typeId) => `form-field.form.${typeId}`;

export async function getForm(typeId) {
  const r = await jira('GET', `/rest/api/3/project/${PROJECT}/properties/${formKey(typeId)}`);
  return r.status === 200 ? r.json.value : null;
}

export async function putForm(typeId, def) {
  const r = await jira('PUT', `/rest/api/3/project/${PROJECT}/properties/${formKey(typeId)}`, def);
  if (r.status >= 300) throw new Error(`PUT form ${typeId}: ${r.status} ${r.text.slice(0, 200)}`);
}

export async function deleteForm(typeId) {
  await jira('DELETE', `/rest/api/3/project/${PROJECT}/properties/${formKey(typeId)}`);
}

export async function createIssue(typeId, fields) {
  return jira('POST', '/rest/api/3/issue', { fields: { project: { key: PROJECT }, issuetype: { id: typeId }, summary: `site test ${new Date().toISOString()}`, ...fields } });
}

export async function deleteIssue(key) {
  return jira('DELETE', `/rest/api/3/issue/${key}`);
}
