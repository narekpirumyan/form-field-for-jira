// Evaluation rules of form-definition.md, on answers in REST v3 shape keyed by field id.
// The Create form, the builder preview and the copy trigger use these; src/expression/check.jexp
// applies the same rules on the server.

/** Option ids an answer selects. Cascading gives parent and child. */
export function selectedOptionIds(answer) {
  if (answer == null) return [];
  if (Array.isArray(answer)) return answer.map((x) => (x && typeof x === 'object' ? x.id : x)).filter((x) => x != null).map(String);
  if (typeof answer === 'object') {
    if (answer.id == null) return [];
    return answer.child?.id != null ? [String(answer.id), String(answer.child.id)] : [String(answer.id)];
  }
  return [];
}

// Same rule as check.jexp (Jira expressions allow no recursion and five nested calls): a document has
// text when one of its top blocks has an inline node with non-empty text. Our dialog only writes
// paragraphs of text nodes, and never a blank document (toRest drops blank text).
const adfHasText = (doc) => (doc.content || []).some((b) => (b?.content || []).some((n) => typeof n?.text === 'string' && n.text.length > 0));

/** Empty: absent, null, blank text, empty list, cascading without parent, ADF without text. */
export function isEmpty(answer) {
  if (answer == null) return true;
  if (typeof answer === 'string') return answer.trim() === '';
  if (typeof answer === 'number') return Number.isNaN(answer);
  if (Array.isArray(answer)) return answer.length === 0;
  if (typeof answer === 'object') {
    if (answer.type === 'doc') return !adfHasText(answer);
    if ('accountId' in answer) return !answer.accountId;
    if ('id' in answer || 'child' in answer) return answer.id == null || answer.id === '';
    return Object.keys(answer).length === 0;
  }
  return false;
}

/**
 * Ids of the visible questions. In order: no condition → visible; with a condition → visible only when the
 * source question is earlier, visible, not skipped and answered, and `in` hits / `notIn` misses.
 * @param {object} def form definition
 * @param {object} answers REST v3 answers keyed by field id
 * @param {{ skip?: string[] }} [opts] fields the dialog could not show (unavailable)
 */
export function visibleQuestions(def, answers = {}, { skip = [] } = {}) {
  const visible = new Set();
  const visibleFields = new Set();
  const seenFields = new Set();
  const skipped = new Set(skip);
  for (const q of def?.questions || []) {
    const c = q.showWhen;
    let show = true;
    if (c) {
      const values = (c.values || []).map(String);
      const given = selectedOptionIds(answers[c.field]);
      if (!seenFields.has(c.field) || !visibleFields.has(c.field) || skipped.has(c.field) || given.length === 0) show = false;
      else {
        const hit = given.some((g) => values.includes(g));
        show = c.op === 'in' ? hit : c.op === 'notIn' ? !hit : false;
      }
    }
    if (q.field) seenFields.add(q.field);
    if (show) {
      visible.add(q.id);
      if (q.field) visibleFields.add(q.field);
    }
  }
  return visible;
}

/** Visible required questions whose answer is empty (skipped fields are never required). */
export function missingRequired(def, answers = {}, opts = {}) {
  const visible = visibleQuestions(def, answers, opts);
  const skipped = new Set(opts.skip || []);
  return (def?.questions || []).filter((q) => q.required && visible.has(q.id) && !skipped.has(q.field) && isEmpty(answers[q.field]));
}

/** Jira's limit for single-line text, URL and each label (characters). Paragraphs are bounded by the receipt size. */
export const TEXT_LIMIT = 255;

const longText = (a) => (typeof a === 'string' && a.length > TEXT_LIMIT) || (Array.isArray(a) && a.some((x) => typeof x === 'string' && x.length > TEXT_LIMIT));

/**
 * Questions whose answer Jira would refuse at copy time for its length: a string, or a list item, longer than
 * TEXT_LIMIT. Same rule as the server check (check.jexp `long`), which does not look at visibility.
 */
export function tooLongAnswers(def, answers = {}) {
  return (def?.questions || []).filter((q) => longText(answers[q.field]));
}
