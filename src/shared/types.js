// The 17 field types a question can use in v1, read from Jira's create metadata.
// Pure module: shared by the Create form, the builder, the copy trigger and the tests.

const CUSTOM = 'com.atlassian.jira.plugin.system.customfieldtypes:';

/**
 * kind: how the answer is shaped in REST v3 (see form-definition.md "Receipt").
 * option: true when the question can drive a condition.
 */
export const TYPES = {
  text: { label: 'Short text', kind: 'string', option: false },
  paragraph: { label: 'Paragraph', kind: 'adf', option: false },
  number: { label: 'Number', kind: 'number', option: false },
  date: { label: 'Date', kind: 'date', option: false },
  datetime: { label: 'Date time', kind: 'datetime', option: false },
  select: { label: 'Select', kind: 'single', option: true },
  multiselect: { label: 'Multi select', kind: 'multi', option: true },
  checkboxes: { label: 'Checkboxes', kind: 'multi', option: true },
  radio: { label: 'Radio buttons', kind: 'single', option: true },
  user: { label: 'User', kind: 'user', option: false },
  multiuser: { label: 'Multi user', kind: 'users', option: false },
  url: { label: 'URL', kind: 'string', option: false },
  cascading: { label: 'Cascading select', kind: 'cascade', option: true },
  priority: { label: 'Priority', kind: 'single', option: true },
  labels: { label: 'Labels', kind: 'labels', option: false },
  components: { label: 'Components', kind: 'multi', option: true },
  fixVersions: { label: 'Fix versions', kind: 'multi', option: true },
};

const BY_CUSTOM = {
  textfield: 'text',
  textarea: 'paragraph',
  float: 'number',
  datepicker: 'date',
  datetime: 'datetime',
  select: 'select',
  multiselect: 'multiselect',
  multicheckboxes: 'checkboxes',
  radiobuttons: 'radio',
  userpicker: 'user',
  multiuserpicker: 'multiuser',
  url: 'url',
  cascadingselect: 'cascading',
};

const BY_SYSTEM = { priority: 'priority', labels: 'labels', components: 'components', fixVersions: 'fixVersions' };

/** The v1 type of a create-metadata field, or null when v1 does not support it. */
export function typeOfMeta(f) {
  const s = f?.schema || {};
  if (s.custom) {
    if (!s.custom.startsWith(CUSTOM)) return null;
    return BY_CUSTOM[s.custom.slice(CUSTOM.length)] ?? null;
  }
  if (s.system) return BY_SYSTEM[s.system] ?? null;
  return null;
}

export const isOptionType = (type) => Boolean(TYPES[type]?.option);
export const kindOf = (type) => TYPES[type]?.kind ?? null;

const optionLabel = (o) => o?.value ?? o?.name ?? String(o?.id ?? '');

/**
 * Index the fields of `GET /rest/api/3/issue/createmeta/{project}/issuetypes/{type}` by field id.
 * Fields of unsupported types are kept with type null, so the builder can tell "unsupported" from "unavailable".
 */
export function indexMeta(fields) {
  const map = new Map();
  for (const f of fields || []) {
    const id = f.fieldId ?? f.key;
    if (!id) continue;
    map.set(id, {
      id,
      name: f.name ?? id,
      type: typeOfMeta(f),
      required: Boolean(f.required),
      hasDefaultValue: Boolean(f.hasDefaultValue),
      options: (f.allowedValues || []).map((o) => ({
        id: String(o.id),
        label: optionLabel(o),
        children: (o.children || []).map((c) => ({ id: String(c.id), label: optionLabel(c) })),
      })),
    });
  }
  return map;
}

/** Option ids a condition on this field may list: for cascading, parents and children. */
export function optionIds(metaField) {
  const out = [];
  for (const o of metaField?.options || []) {
    out.push(o.id);
    for (const c of o.children || []) out.push(c.id);
  }
  return out;
}

/** Options for a condition's value picker: cascading children read "Parent › Child". */
export function conditionOptions(metaField) {
  const out = [];
  for (const o of metaField?.options || []) {
    out.push({ id: o.id, label: o.label });
    for (const c of o.children || []) out.push({ id: c.id, label: `${o.label} › ${c.label}` });
  }
  return out;
}
