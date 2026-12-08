// The data of a Form Field UI modification: { "v": 1, "hide": [fieldId, ...] }, written by the builder
// (src/backend/uim-core.js) and read in the Create dialog (static/uim). Never throws: bad data hides nothing.
export const hideList = (uiModifications) => [...new Set((uiModifications || []).flatMap((u) => {
  try {
    const d = JSON.parse(u?.data || '{}');
    return Array.isArray(d?.hide) ? d.hide.filter((f) => typeof f === 'string') : [];
  } catch {
    return [];
  }
}))];
