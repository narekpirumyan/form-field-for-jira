# Form Field for Jira

A Forge app that adds a conditional form to Jira's Create dialog, much like Jira Service Management forms but in any Jira project. Questions appear, disappear and become required based on earlier answers. Each question is an existing Jira field, so the answers end up in ordinary Jira fields that search, reports and automation already understand.

<p align="center"><img src="docs/img/conditional-questions.gif" alt="Jira's Create dialog: choosing Exception reveals three follow-up questions, choosing Standard hides them again" width="680"></p>

## How it works

Project admins build one form per work type under Project settings > Form Field. Each question picks a Jira field from the work type's Create screen, can be required, and can be shown only when an earlier answer matches.

<p align="center"><img src="docs/img/forms-list.png" alt="The forms of a project, one per work type" width="760"></p>

<p align="center"><img src="docs/img/form-editor.png" alt="The form editor: the questions on the left, the selected question's field, label, required and condition on the right" width="800"></p>

When someone creates a work item:

- The Form field shows the questions for that project and work type, and Jira's own copies of the mapped fields are hidden so nobody fills in the same thing twice.
- The field's validation expression checks the answers on the server (required questions, conditions, length), so the rules also hold for REST creates that send the field.

- Right after create, the answers are copied into the Jira fields the questions map to, in one history entry.

<p align="center"><img src="docs/img/create-dialog.png" alt="The create is blocked until the required approver question is answered" width="640"></p>


Setting it up and building forms: [docs/admin-guide.md](docs/admin-guide.md). The stored form format: [docs/form-definition.md](docs/form-definition.md).

## Install it on your own site

You need Node.js 22 or 24 and the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/), logged in with `forge login`.

```
npm ci
forge register "Form Field for Jira"
npm run build:uim
forge deploy -e development
forge install -e development --site <your-site>.atlassian.net --product jira
```

Then put the Form field on the Create screens of your projects and build a form under Project settings > Form Field, as the [admin guide](docs/admin-guide.md) describes.

## Develop

```
npm test                 # unit tests (vitest)
npm run build:uim        # the UI modification bundle (static/uim/dist)
npm run sync-expression  # copy src/expression/check.jexp into the manifest's validation expression
npm run check-expression # fail when the two differ
forge lint
```

| Path | What |
|---|---|
| `manifest.yml` | Forge modules, scopes, the validation expression |
| `src/frontend/` | the Create dialog field and the form builder (UI Kit) |
| `src/backend/` | the builder resolver and the copy trigger |
| `src/shared/` | form rules, visibility, receipt and copy logic shared by both sides |
| `static/uim/` | the UI modification that hides the mapped fields |
| `tests/unit/` | unit tests |
| `tests/site/` | end-to-end tests against a development site; the project key and field ids in `tests/site/fixtures.mjs` must match your site, and credentials come from `JIRA_SITE`, `JIRA_EMAIL` and `JIRA_API_TOKEN` |

## License

[MIT](LICENSE)
