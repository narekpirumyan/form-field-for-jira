import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { indexMeta } from '../../src/shared/types.js';

const here = dirname(fileURLToPath(import.meta.url));
export const appRoot = join(here, '..', '..');
export const rawMeta = JSON.parse(readFileSync(join(here, '..', 'fixtures', 'createmeta-ffs-task.json'), 'utf8')).fields;
export const meta = indexMeta(rawMeta);

export const F = {
  text: 'customfield_10870',
  select: 'customfield_10871',
  multi: 'customfield_10872',
  user: 'customfield_10873',
  date: 'customfield_10874',
  paragraph: 'customfield_10875',
  number: 'customfield_10876',
  datetime: 'customfield_10877',
  checkboxes: 'customfield_10878',
  radio: 'customfield_10879',
  multiuser: 'customfield_10880',
  url: 'customfield_10881',
  cascading: 'customfield_10882',
  reqNoDefault: 'customfield_10900',
  unsupported: 'customfield_10902',
};

export const form = (questions, extra = {}) => ({ schema: 1, issueTypeId: '10002', version: 3, updated: null, updatedBy: null, questions, ...extra });
export const q = (id, field, more = {}) => ({ id, field, required: false, ...more });
