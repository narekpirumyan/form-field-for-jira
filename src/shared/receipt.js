// Answers in the person's input shape → REST v3 shape → the receipt object the Form field submits.
// Contract: docs/form-definition.md "Receipt". The Form field is an object field.
import { kindOf } from './types.js';
import { isEmpty, visibleQuestions } from './evaluate.js';

const pad = (n) => String(Math.abs(Math.trunc(n))).padStart(2, '0');

/** "+0100" / "-0530" from minutes east of UTC. */
export function formatOffset(minutes) {
  const sign = minutes < 0 ? '-' : '+';
  const m = Math.abs(minutes);
  return `${sign}${pad(Math.floor(m / 60))}${pad(m % 60)}`;
}

/** Plain text → ADF document: one paragraph per line, empty lines kept as empty paragraphs. */
export function textToAdf(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
  return {
    type: 'doc',
    version: 1,
    content: lines.map((line) => (line === '' ? { type: 'paragraph', content: [] } : { type: 'paragraph', content: [{ type: 'text', text: line }] })),
  };
}

/** ADF document → plain text, one line per block. */
export function adfToText(doc) {
  const inline = (n) => (n?.text != null ? n.text : n?.type === 'hardBreak' ? '\n' : (n?.content || []).map(inline).join(''));
  return (doc?.content || []).map(inline).join('\n');
}

/** Labels from "a b  c" or ["a", "b"]: split on spaces, no empties, no duplicates. */
export function toLabels(raw) {
  const parts = Array.isArray(raw) ? raw.flatMap((x) => String(x ?? '').split(/\s+/)) : String(raw ?? '').split(/\s+/);
  return [...new Set(parts.filter((p) => p !== ''))];
}

/**
 * One answer from the input shape to REST v3. Returns undefined when empty.
 * Input shapes: string (text, url, paragraph, date "YYYY-MM-DD", number), { date, time } (date time, "HH:mm"),
 * option id (single), [option ids] (multi), accountId / [accountIds] (users), { parent, child } (cascading),
 * string or [strings] (labels).
 * @param {{ offsetMinutes?: number }} [opts] the person's UTC offset for date times, in minutes east of UTC
 */
export function toRest(type, raw, opts = {}) {
  const kind = kindOf(type);
  if (raw == null) return undefined;
  let out;
  switch (kind) {
    case 'string':
      out = String(raw).trim() === '' ? undefined : String(raw);
      break;
    case 'adf':
      out = String(raw).trim() === '' ? undefined : textToAdf(raw);
      break;
    case 'number': {
      if (String(raw).trim() === '') return undefined;
      const n = Number(String(raw).replace(',', '.'));
      out = Number.isFinite(n) ? n : undefined;
      break;
    }
    case 'date':
      out = /^\d{4}-\d{2}-\d{2}$/.test(String(raw)) ? String(raw) : undefined;
      break;
    case 'datetime': {
      const { date, time } = raw || {};
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !/^\d{2}:\d{2}$/.test(time || '')) return undefined;
      const offset = Number.isFinite(opts.offsetMinutes) ? opts.offsetMinutes : -new Date(`${date}T${time}:00`).getTimezoneOffset();
      out = `${date}T${time}:00.000${formatOffset(offset)}`;
      break;
    }
    case 'single':
      out = raw === '' ? undefined : { id: String(raw) };
      break;
    case 'multi':
      out = (Array.isArray(raw) ? raw : [raw]).filter((x) => x != null && x !== '').map((id) => ({ id: String(id) }));
      break;
    case 'user':
      out = raw === '' ? undefined : { accountId: String(raw) };
      break;
    case 'users':
      out = (Array.isArray(raw) ? raw : [raw]).filter((x) => x != null && x !== '').map((accountId) => ({ accountId: String(accountId) }));
      break;
    case 'cascade':
      if (!raw?.parent) return undefined;
      out = raw.child ? { id: String(raw.parent), child: { id: String(raw.child) } } : { id: String(raw.parent) };
      break;
    case 'labels':
      out = toLabels(raw);
      break;
    default:
      return undefined;
  }
  return isEmpty(out) ? undefined : out;
}

/**
 * REST answers for every question the dialog can show, and the fields it cannot (`skip`: not on the Create
 * screen, or a type v1 does not support).
 * @param {object} def form definition
 * @param {object} raw input-shape answers keyed by field id
 * @param {Map} meta indexMeta() of the work type's create metadata
 */
export function toRestAnswers(def, raw = {}, meta = new Map(), opts = {}) {
  const answers = {};
  const skip = [];
  for (const q of def?.questions || []) {
    const m = meta.get(q.field);
    if (!m || !m.type) {
      skip.push(q.field);
      continue;
    }
    const v = toRest(m.type, raw[q.field], opts);
    if (v !== undefined) answers[q.field] = v;
  }
  return { answers, skip };
}

/**
 * The receipt: { ff: 1, form: <version>, answers: {...}, skip: [...] }. Hidden and empty answers are left out;
 * `skip` only when not empty.
 */
export function buildReceipt(def, answers = {}, { skip = [] } = {}) {
  const visible = visibleQuestions(def, answers, { skip });
  const kept = {};
  for (const q of def?.questions || []) {
    if (!visible.has(q.id) || skip.includes(q.field)) continue;
    if (!isEmpty(answers[q.field])) kept[q.field] = answers[q.field];
  }
  const receipt = { ff: 1, form: def?.version ?? 0, answers: kept };
  if (skip.length) receipt.skip = [...skip];
  return receipt;
}

/** Read a Form field value (an object; a JSON string is accepted too). ok:false when it is not ours or unreadable. */
export function parseReceipt(value) {
  if (value == null || (typeof value === 'string' && value.trim() === '')) return { ok: false, reason: 'empty' };
  let r = value;
  if (typeof value === 'string') {
    try {
      r = JSON.parse(value);
    } catch {
      return { ok: false, reason: 'not-json' };
    }
  }
  if (!r || typeof r !== 'object' || Array.isArray(r) || r.ff !== 1) return { ok: false, reason: 'not-ours' };
  const answers = r.answers && typeof r.answers === 'object' && !Array.isArray(r.answers) ? r.answers : {};
  const skip = Array.isArray(r.skip) ? r.skip.map(String) : [];
  return { ok: true, receipt: { ff: 1, form: r.form, answers, skip } };
}

/** The Form field stores at most 32,768 bytes (measured on the site, slice 2); larger values are refused. */
export const MAX_RECEIPT_BYTES = 32768;

/** UTF-8 length of a string, without TextEncoder (UI Kit sandbox). */
export function utf8Length(s) {
  let n = 0;
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

export const receiptBytes = (receipt) => utf8Length(JSON.stringify(receipt));
