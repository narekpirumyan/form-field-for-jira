// The UI modification of a form: in the Create dialog of its project and work type, hide Jira's own
// copy of every field the form maps. The fields come from the UIM's data, written by the builder on save
// ({ "v": 1, "hide": [fieldId, ...] }), so nothing is read here.
import { uiModificationsApi } from '@forge/jira-bridge';
import { hideList } from '../../../src/shared/uim-data.js';

uiModificationsApi.onInit(({ api, uiModifications }) => {
  for (const id of hideList(uiModifications)) api.getFieldById(id)?.setVisible(false);
}, ({ uiModifications }) => hideList(uiModifications));

uiModificationsApi.onError(({ errors }) => {
  console.log('[form-field uim]', JSON.stringify(errors).slice(0, 500));
});
