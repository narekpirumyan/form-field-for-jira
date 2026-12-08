// The form definition: rules, import, save. Contract: docs/form-definition.md.
import { TYPES, isOptionType, optionIds } from './types.js';
import { utf8Length } from './receipt.js';

export const SCHEMA = 1;
export const MAX_CHARS = 32768;
export const MAX_LABEL = 255;
export const PROPERTY_PREFIX = 'form-field.form.';
export const OPERATORS = [
  { value: 'in', label: 'is any of' },
  { value: 'notIn', label: 'is none of' },
];

export const propertyKey = (issueTypeId) => `${PROPERTY_PREFIX}${issueTypeId}`;

export function emptyForm(issueTypeId) {
  return { schema: SCHEMA, issueTypeId: String(issueTypeId), version: 0, updated: null, updatedBy: null, questions: [] };
}

export function nextQuestionId(questions = []) {
  const used = new Set(questions.map((q) => q.id));
  let n = questions.length + 1;
  while (used.has(`q${n}`)) n += 1;
  return `q${n}`;
}

/** The question's label, else Jira's field name, else the field id. */
export function questionName(q, meta = new Map()) {
  if (q?.label) return q.label;
  const m = q?.field ? meta.get(q.field) : null;
  return m?.name || q?.field || 'New question';
}

export const serialize = (def) => JSON.stringify(def);

/**
 * Rules of the contract plus the checks that need create metadata.
 * @param {object} def form definition
 * @param {Map} meta indexMeta() of the work type's create metadata
 * @returns {{questionId: string|null, code: string, message: string, severity: 'error'|'warning'}[]}
 */
export function validate(def, meta = new Map()) {
  const out = [];
  const add = (q, code, message, severity = 'error') => out.push({ questionId: q ? q.id : null, code, message, severity });
  const questions = def?.questions || [];
  const seenIds = new Set();
  const earlier = new Map(); // field id → question, for questions before the current one

  if (!questions.length) add(null, 'empty', 'Add at least one question.');

  questions.forEach((q) => {
    const name = questionName(q, meta);
    if (!q.id || seenIds.has(q.id)) add(q, 'id-duplicate', `${name}: the id ${q.id || '(empty)'} is used twice.`);
    seenIds.add(q.id);

    const m = q.field ? meta.get(q.field) : null;
    if (!q.field) add(q, 'field-missing', `${name}: choose a Jira field.`);
    else if (earlier.has(q.field)) add(q, 'field-duplicate', `${name}: ${m?.name || q.field} is already used by an earlier question.`);
    else if (!m) add(q, 'field-unavailable', `${name}: ${q.field} is not on the Create screen of this work type. The question is skipped in the Create dialog.`, 'warning');
    else if (!m.type) add(q, 'field-type', `${name}: ${m.name} has a type the form does not support.`);
    else if (m.required && !m.hasDefaultValue) {
      add(q, 'required-no-default', `${m.name} is required by Jira without a default value. Make it optional in the field configuration; the form makes it required.`);
    }

    if (q.label != null && String(q.label).length > MAX_LABEL) add(q, 'label-long', `${name}: the label is longer than ${MAX_LABEL} characters.`);

    const c = q.showWhen;
    if (c) {
      const src = earlier.get(c.field);
      if (!c.field || !src) {
        const later = questions.some((x) => x !== q && x.field === c.field);
        add(q, later ? 'cond-order' : 'cond-missing', later ? `${name}: the condition must use an earlier question.` : `${name}: the condition uses a question that is not in the form.`);
      } else {
        const srcName = questionName(src, meta);
        const sm = meta.get(src.field);
        if (sm && sm.type && !isOptionType(sm.type)) add(q, 'cond-type', `${name}: ${srcName} cannot be used in a condition.`);
        else {
          if (!OPERATORS.some((o) => o.value === c.op)) add(q, 'cond-op', `${name}: the condition operator is not supported.`);
          if (!Array.isArray(c.values) || c.values.length === 0) add(q, 'cond-values', `${name}: choose at least one value for the condition.`);
          else if (sm && sm.type) {
            const ids = optionIds(sm);
            const bad = c.values.map(String).filter((v) => !ids.includes(v));
            if (bad.length) add(q, 'cond-option', `${name}: ${bad.join(', ')} ${bad.length > 1 ? 'are not options' : 'is not an option'} of ${srcName}.`);
          }
        }
      }
    }
    if (q.field && !earlier.has(q.field)) earlier.set(q.field, q);
  });

  const size = utf8Length(serialize(def)); // Jira's property limit is in bytes
  if (size > MAX_CHARS) add(null, 'size', `The form is ${size.toLocaleString('en')} bytes, more than the ${MAX_CHARS.toLocaleString('en')} Jira allows.`);
  return out;
}

export const errorsOf = (list) => list.filter((e) => e.severity === 'error');
export const warningsOf = (list) => list.filter((e) => e.severity === 'warning');

/** Unavailable questions (field not on the Create screen): the builder shows "Needs attention". */
export const needsAttention = (def, meta) => (def?.questions || []).some((q) => q.field && !meta.get(q.field));

function cleanQuestion(q) {
  const out = { id: String(q?.id ?? ''), field: q?.field == null ? '' : String(q.field) };
  if (q?.label != null && String(q.label).trim() !== '') out.label = String(q.label);
  out.required = Boolean(q?.required);
  if (q?.showWhen) {
    out.showWhen = {
      field: q.showWhen.field == null ? '' : String(q.showWhen.field),
      op: q.showWhen.op,
      values: Array.isArray(q.showWhen.values) ? q.showWhen.values.map(String) : q.showWhen.values,
    };
  }
  return out;
}

/**
 * Parse an exported form for a work type. `issueTypeId` in the file is ignored;
 * version, updated, updatedBy are reset. Errors block, warnings (unavailable fields) do not.
 */
export function parseImport(text, issueTypeId, meta = new Map()) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { ok: false, errors: [`The text is not valid JSON: ${e.message}.`], warnings: [] };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['The JSON must be an object.'], warnings: [] };
  if (raw.schema !== SCHEMA) return { ok: false, errors: [`Schema ${String(raw.schema)} is not supported. Expected ${SCHEMA}.`], warnings: [] };
  if (!Array.isArray(raw.questions)) return { ok: false, errors: ['The JSON has no questions list.'], warnings: [] };
  const def = { ...emptyForm(issueTypeId), questions: raw.questions.map(cleanQuestion) };
  const found = validate(def, meta);
  const errors = errorsOf(found).map((e) => e.message);
  const warnings = warningsOf(found).map((e) => e.message);
  return errors.length ? { ok: false, errors, warnings, def } : { ok: true, errors: [], warnings, def };
}

/** Export: the stored definition as pretty JSON. */
export const toExport = (def) => JSON.stringify(def, null, 2);

/**
 * True when someone else saved since the editor loaded.
 * @param {number} loadedVersion version the editor started from (0 for a new form)
 * @param {object|null} stored the definition in the property now
 */
export const isConflict = (loadedVersion, stored) => (stored?.version ?? 0) !== (loadedVersion ?? 0);

/**
 * The definition to store: version = stored + 1, updated, updatedBy, labels defaulted to Jira's field name
 * (so server-check messages name the question), questions cleaned.
 */
export function prepareSave(def, { storedVersion = 0, accountId = null, now = new Date(), meta = new Map() } = {}) {
  return {
    schema: SCHEMA,
    issueTypeId: String(def.issueTypeId),
    version: (storedVersion ?? 0) + 1,
    updated: now.toISOString(),
    updatedBy: accountId,
    questions: (def.questions || []).map((q) => {
      const c = cleanQuestion(q);
      if (!c.label) {
        const m = meta.get(c.field);
        if (m?.name) c.label = m.name;
      }
      return c;
    }),
  };
}

/** Remove a question; questions whose condition used its field lose the condition. */
export function removeQuestion(def, id) {
  const gone = (def.questions || []).find((q) => q.id === id);
  const cleared = [];
  const questions = (def.questions || [])
    .filter((q) => q.id !== id)
    .map((q) => {
      if (gone?.field && q.showWhen?.field === gone.field) {
        cleared.push(q.id);
        const { showWhen, ...rest } = q; // eslint-disable-line no-unused-vars
        return rest;
      }
      return q;
    });
  return { def: { ...def, questions }, cleared };
}

/** Questions whose condition uses the given question (for the delete confirmation). */
export function dependantsOf(def, id) {
  const q = (def.questions || []).find((x) => x.id === id);
  if (!q?.field) return [];
  return (def.questions || []).filter((x) => x.showWhen?.field === q.field);
}

/** Move a question; out-of-range moves return the definition unchanged. */
export function moveQuestion(def, from, to) {
  const n = (def.questions || []).length;
  if (from === to || from < 0 || to < 0 || from >= n || to >= n) return def;
  const questions = def.questions.slice();
  const [m] = questions.splice(from, 1);
  questions.splice(to, 0, m);
  return { ...def, questions };
}

/** A one-line summary of a condition for the questions list. */
export function conditionText(q, def, meta = new Map()) {
  const c = q?.showWhen;
  if (!c) return '';
  const src = (def.questions || []).find((x) => x.field === c.field);
  const srcName = src ? questionName(src, meta) : c.field;
  const sm = meta.get(c.field);
  const labels = new Map();
  for (const o of sm?.options || []) {
    labels.set(o.id, o.label);
    for (const ch of o.children || []) labels.set(ch.id, `${o.label} › ${ch.label}`);
  }
  const op = OPERATORS.find((o) => o.value === c.op)?.label ?? c.op;
  return `Shown when ${srcName} ${op} ${(c.values || []).map((v) => labels.get(String(v)) ?? v).join(', ')}`;
}

export { TYPES };
