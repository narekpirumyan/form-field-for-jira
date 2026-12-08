# Form Field for Jira

A Forge app that adds one custom field to Jira's Create dialog. The field shows a small form whose questions appear, disappear and become required based on earlier answers, much like Jira Service Management forms, but in any Jira project. Each question is an existing Jira field, so the answers end up in ordinary Jira fields that search, reports and automation already understand.

Status: v1, Create dialog only. Not on the Atlassian Marketplace yet.

## How it works

- A `jira:customField` of type object with a UI Kit edit view in the Create dialog. It shows only in projects that have a form.
- Project admins build one form per work type on a project settings page (Project settings > Form Field). The form is stored as a project property.
- In the dialog, questions show and hide as people answer. A UI modification hides Jira's own copies of the mapped fields.
- The field's validation expression checks the answers on the server (required questions, conditions, length), so the rules also hold for REST creates that send the field.
- Right after create, a trigger copies the answers into the Jira fields the questions map to, in one history entry.

Setting it up and building forms: [docs/admin-guide.md](docs/admin-guide.md). The stored form format: [docs/form-definition.md](docs/form-definition.md).

## Install it on your own site

You need Node.js 22 or 24 and the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/), logged in with `forge login`.

```
npm ci
forge register "Form Field for Jira"   # gives the app your own app id
npm run build:uim
forge deploy -e development
forge install -e development --site <your-site>.atlassian.net --product jira
```

Then follow the [admin guide](docs/admin-guide.md): put the Form field on the Create screens, and build a form under Project settings > Form Field.

## Develop

```
npm test                 # unit tests (vitest)
npm run build:uim        # the UI modification bundle (static/uim/dist)
npm run sync-expression  # copy src/expression/check.jexp into the manifest's validation expression
npm run check-expression # fail when the two differ
forge lint
```

The validation expression lives in `src/expression/check.jexp`; edit it there and sync it into `manifest.yml`.

`tests/site/` holds end-to-end tests that create real work items on a development site through REST. They expect a project with key `FFS` and a set of test custom fields whose ids are listed in `tests/site/fixtures.mjs`, so adapt those ids to your site before running them. Credentials come from the environment variables `JIRA_SITE`, `JIRA_EMAIL` and `JIRA_API_TOKEN` (see `tests/site/jira.mjs`). Never commit them.

| Path | What |
|---|---|
| `manifest.yml` | Forge modules, scopes, the validation expression |
| `src/frontend/` | the Create dialog field and the form builder (UI Kit) |
| `src/backend/` | the builder resolver and the copy trigger |
| `src/shared/` | form rules, visibility, receipt and copy logic shared by both sides |
| `static/uim/` | the UI modification that hides the mapped fields |
| `tests/unit/`, `tests/site/` | unit and site tests |

## Contributing

Issues and pull requests are welcome. Run `npm test`, `npm run check-expression` and `forge lint` before opening a pull request.

## License

[MIT](LICENSE)
