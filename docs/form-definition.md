# Form definition and receipt: v1 contract

Format version 1. Used by the Create form, the server check, the copy trigger and the builder. Exported forms use the same format.

## Where it is stored

One Jira **project property** per work type:

- key: `form-field.form.<issueTypeId>`
- value: the form definition below, at most 32,768 characters (serialized)
- written by project admins (Administer Projects) from the project settings page; read by anyone who can browse the project

## Form definition

```json
{
  "schema": 1,
  "issueTypeId": "10002",
  "version": 3,
  "updated": "2026-12-07T10:15:00Z",
  "updatedBy": "<accountId>",
  "questions": [
    { "id": "q1", "field": "customfield_10050", "label": "Request type", "required": true },
    {
      "id": "q2",
      "field": "customfield_10051",
      "label": "Exception reason",
      "required": true,
      "showWhen": { "field": "customfield_10050", "op": "in", "values": ["10100"] }
    }
  ]
}
```

| Property | Meaning |
|---|---|
| `schema` | Format version of this document: `1` |
| `issueTypeId` | Provenance only. Ignored on import; the property key decides the work type |
| `version` | Incremented on every save. Save is refused when the stored version changed since the editor loaded |
| `updated`, `updatedBy` | Set on save; reset on import |
| `questions[]` | In display order, at least one when saved |
| `id` | Stable within the form, `q<n>`; used by the builder only |
| `field` | The Jira field the answer is saved into: `customfield_<n>`, `priority`, `labels`, `components` or `fixVersions`. Type and options come from Jira's create metadata, never copied here. Unique in the form |
| `label` | Optional, at most 255 characters; Jira's field name when absent |
| `required` | Required when visible |
| `showWhen` | Optional, one condition: the answer of the **earlier** question whose `field` is named is `in` / `notIn` the option ids in `values` |

### Rules

Errors (block save and import):

1. Every question has a `field`; no field twice; ids unique.
2. `showWhen.field` is the field of an **earlier** question.
3. That question's field type can drive a condition (option-based types only).
4. `op` is `in` or `notIn`; `values` is a non-empty list of option ids of that field (either level for cascading).
5. Serialized size ≤ 32,768 characters.

Warnings (shown, do not block): the field is not on the work type's Create screen (`Unavailable`, skipped in the dialog and the check); a field required by Jira's field configuration sits behind a condition.

### Evaluation (shared by the dialog, the builder preview and the server check)

- Questions are evaluated in order. A question without `showWhen` is visible.
- A question with `showWhen` is visible only when its source question is visible **and answered**, and: `in` — at least one selected option id is in `values`; `notIn` — none is.
- Selected option ids: single option types give one id; multi option types give each id; cascading gives the parent id and, when chosen, the child id.
- A visible required question with an empty answer is missing. Empty: absent, `null`, blank text, empty list, cascading without a parent.

## Receipt (the Form field's value)

What the Create dialog submits with `view.submit`, as a JSON object (the Form field is an object field), on every change and every 4 s. At most 32,768 bytes serialized:

```json
{"ff":1,"form":3,"answers":{"customfield_10050":{"id":"10100"},"customfield_10051":"Budget freeze"}}
```

- `ff` marks our value; the trigger filter and the copy function check `ff == 1`. Any other value is refused at create with "The form answers could not be read."
- Short text, URL and label answers are at most 255 characters.
- `form` is the definition's `version` at fill time, for diagnosis only: the check uses the latest form.
- `answers` are keyed by Jira field id, **in the REST API v3 format** for that field. Hidden and empty questions are left out.
- `skip` (optional): field ids of questions the dialog could not show because the field is not on the Create screen (`Unavailable`). The server check does not require them and treats them as unanswered for conditions. Leaving fields out this way only relaxes required-ness, which leaving the whole value out already allows.

| Type | REST v3 answer |
|---|---|
| Short text, URL | `"text"` |
| Paragraph | ADF document `{ "type": "doc", "version": 1, "content": [...] }` |
| Number | `42.5` |
| Date | `"2026-12-20"` |
| Date-time | `"2026-12-20T10:30:00.000+0100"` (the person's offset) |
| Select, radio buttons, priority | `{ "id": "10100" }` |
| Multi select, checkboxes, components, fix versions | `[{ "id": "10100" }]` |
| User / multi user | `{ "accountId": "…" }` / `[{ "accountId": "…" }]` |
| Cascading select | `{ "id": "10705", "child": { "id": "10708" } }` or `{ "id": "10705" }` |
| Labels | `["a", "b"]` |
