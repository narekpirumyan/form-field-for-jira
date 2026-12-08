# Admin guide

For Jira admins and project admins who set up Form Field for Jira. v1 works in Jira's Create dialog only.

## What people see

When someone creates a work item, the Create dialog shows a **Form** field with the questions of that project and work type. Questions appear and disappear as they answer earlier ones, and the required ones must be answered before Jira creates the work item. A few seconds after create, the answers are in the Jira fields the questions map to, with one history entry, "Form Field copied the form answers".

Jira's own copies of the mapped fields are hidden in the Create dialog, so nobody fills in the same thing twice. They stay visible everywhere else: the work item view, edit, search, reports and automation all see ordinary Jira fields.

## Set up once per site (Jira admin)

1. Install the app.
2. Put the **Form** field on the Create screens of the projects that use forms (Jira settings → Work items → Screens, or the project's screen scheme). Jira adds a new custom field to no screen by default.
3. Optional: change the field's description. Jira shows it under the form in the Create dialog. The app ships "Questions for this work type."; you can change it in Jira settings → Work items → Fields.

The field only shows in projects that have at least one form, so placing it on a shared screen is safe.

## Build a form (project admin)

Project settings → **Form Field**.

1. **Create form**, choose the work type. One form per work type.
2. **Add question**, then pick the Jira field. Only fields on that work type's Create screen are offered. Supported types: short text, paragraph, number, date, date and time, URL, select, multi-select, radio buttons, checkboxes, cascading select, user, multi-user, and the system fields Priority, Labels, Components and Fix versions.
3. Optional per question:
   - **Label**: what people see. Empty means the Jira field's name.
   - **Required**: must be answered when the question is shown.
   - **Show when**: show the question only when an earlier option question's answer is (or is none of) some values. A condition can only point to a question above it.
4. **Preview** shows the form as people will see it. **JSON** shows what is stored.
5. **Save**. Errors block the save and are listed at the top. Warnings, such as a field that is no longer on the Create screen, do not block it.

The form takes effect for the next Create dialog that opens.

### Things to know

- Text answers are limited to 255 characters: Jira's Create dialog does not accept more in this field. People see the limit under the question.
- A form holds about 250 questions at most (Jira limits a project property to 32 KB).
- A field that Jira requires and that has no default cannot be on a form: Jira would refuse the create before the form's answers are copied.
- If two admins edit the same form, the second save is refused with a choice: load the other version, or keep yours and save over it.
- Removing a question that other questions depend on removes their conditions; the delete dialog names them first.
- A question whose field left the Create screen, or whose option was deleted, is marked **Needs attention** in the list. Fix it in the editor.

## Move forms between projects or sites

**Export** on a form shows its JSON. Copy it, then **Import** in the other project, choose the work type and paste. The import opens in the editor; nothing is saved until you save. Field ids and option ids must exist in the target: the import lists what does not match.

## Delete a form

**Delete** in the list. Jira's own fields show again in the Create dialog. Work items keep their values: they are ordinary Jira fields.

## Where things are stored

| What | Where |
|---|---|
| The form | Project property `form-field.form.<work type id>`, readable over REST by anyone who can see the project |
| The answers | The Jira fields the questions map to |
| The submitted form | The Form field of the work item (the answers as sent; not shown on the work item view) |
| Hiding Jira's fields | One UI modification per project and work type, named `form-field:<project id>:<work type id>`, managed by the app |

Opening the Form Field page repairs the UI modifications of the project, for example after a form was imported over REST.

## Limits of v1

- Create dialog only. Transitions, edit and the JSM portal do not show the form. The hiding of Jira's own fields applies to the Create dialog, not to the full-page create.
- REST and automation creates are checked against the form when they send the Form field, and are not blocked when they leave it out.
- Mapped fields can flash for a moment as the Create dialog opens, before Jira applies the hiding.
- Screen readers do not get a group name for radio-button and checkbox questions (a UI Kit limit); each option is still announced.
