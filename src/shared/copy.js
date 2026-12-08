// What the copy trigger writes after create: only answers of the current form's questions
// that are visible under the evaluation rules and differ from the work item's current value.
import { adfToText } from './receipt.js';
import { isEmpty, visibleQuestions } from './evaluate.js';

const DATETIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d/;

/** Instant of a REST date time: "2026-12-20T10:30:00.000+0100" and "...+01:00" both parse. */
function instant(s) {
  const t = Date.parse(s.replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
  return Number.isNaN(t) ? s : t;
}

/** A comparable form of a REST v3 value: ids for options, users, components, versions; text for ADF. */
export function normalize(v) {
  if (isEmpty(v)) return null;
  if (Array.isArray(v)) {
    const items = v.map((x) => (x && typeof x === 'object' ? String(x.id ?? x.accountId ?? x.name ?? x.value) : String(x)));
    return JSON.stringify(items.sort());
  }
  if (typeof v === 'object') {
    if (v.type === 'doc') return JSON.stringify(['adf', adfToText(v).trim()]);
    if ('accountId' in v) return JSON.stringify(['user', v.accountId]);
    return JSON.stringify(['opt', String(v.id), v.child?.id != null ? String(v.child.id) : null]);
  }
  if (typeof v === 'number') return JSON.stringify(['num', v]);
  if (typeof v === 'string' && DATETIME.test(v)) return JSON.stringify(['dt', instant(v)]);
  return JSON.stringify(['str', String(v)]);
}

export const sameValue = (a, b) => normalize(a) === normalize(b);

/**
 * @param {object} def the current form of the work item's project and work type
 * @param {{ answers: object, skip?: string[] }} receipt parsed receipt
 * @param {object} current the work item's current fields (REST v3)
 * @returns {{ fields: object, ignored: string[], hidden: string[], same: string[] }}
 */
export function planCopy(def, receipt, current = {}) {
  const answers = receipt?.answers || {};
  const skip = receipt?.skip || [];
  const byField = new Map((def?.questions || []).map((q) => [q.field, q]));
  const visible = visibleQuestions(def, answers, { skip });
  const out = { fields: {}, ignored: [], hidden: [], same: [] };
  for (const [fieldId, answer] of Object.entries(answers)) {
    const q = byField.get(fieldId);
    if (!q) {
      out.ignored.push(fieldId);
      continue;
    }
    if (!visible.has(q.id) || skip.includes(fieldId)) {
      out.hidden.push(fieldId);
      continue;
    }
    if (isEmpty(answer)) continue;
    if (sameValue(current[fieldId], answer)) {
      out.same.push(fieldId);
      continue;
    }
    out.fields[fieldId] = answer;
  }
  return out;
}
