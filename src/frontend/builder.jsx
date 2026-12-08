// The form builder: project settings page.
// Reads and writes the form property as the person (Jira checks Administer Projects); the resolver keeps the
// UI modification that hides Jira's own copies in step.
import React, { useEffect, useMemo, useState } from 'react';
import ForgeReconciler, {
  Box, Button, ButtonGroup, Checkbox, CodeBlock, DynamicTable, EmptyState, ErrorMessage, Heading, Inline, Label, Lozenge,
  Modal, ModalBody, ModalFooter, ModalHeader, ModalTitle, ModalTransition, Pressable, SectionMessage, SectionMessageAction, Select, Spinner, Stack,
  Tab, TabList, TabPanel, Tabs, Text, TextArea, Textfield, useProductContext, xcss,
} from '@forge/react';
import { invoke, requestJira, showFlag } from '@forge/bridge';
import { getJson, loadCreateMeta } from './jira.js';
import { Question } from './inputs.jsx';
import {
  OPERATORS, PROPERTY_PREFIX, conditionText, dependantsOf, emptyForm, errorsOf, isConflict, moveQuestion, needsAttention,
  nextQuestionId, parseImport, prepareSave, questionName, removeQuestion, toExport, validate, warningsOf,
} from '../shared/definition.js';
import { TYPES, conditionOptions, isOptionType } from '../shared/types.js';
import { visibleQuestions } from '../shared/evaluate.js';

const panel = xcss({
  borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'border.radius',
  padding: 'space.200', width: '360px', flexShrink: 0,
});
// The questions table keeps at least 480px; below that the side panel wraps under it instead of overlapping,
// and the table scrolls inside its box rather than spilling under the panel.
const grow = xcss({ flexGrow: 1, width: '480px', minWidth: '480px', overflowX: 'auto' }); // width is the flex basis (xcss drops flexBasis)
// Tab panels size to their content; the editor fills the page so the side panel keeps its place.
const full = xcss({ width: '100%' });
const previewBox = xcss({ maxWidth: '600px' });
// UI Kit's Button has no link appearance: names that open something look like links, as in Jira's own lists.
const linkStyle = xcss({ color: 'color.link', backgroundColor: 'color.background.neutral.subtle', padding: 'space.0', textAlign: 'start', ':hover': { textDecoration: 'underline' } });
const NameLink = ({ onClick, children }) => <Pressable xcss={linkStyle} onClick={onClick}>{children}</Pressable>;

const dateText = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(d);
};

async function putProperty(projectId, typeId, value) {
  const r = await requestJira(`/rest/api/3/project/${projectId}/properties/${PROPERTY_PREFIX}${typeId}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
  });
  return r.status;
}

async function deleteProperty(projectId, typeId) {
  const r = await requestJira(`/rest/api/3/project/${projectId}/properties/${PROPERTY_PREFIX}${typeId}`, { method: 'DELETE' });
  return r.status;
}

async function readForm(projectId, typeId) {
  const r = await getJson(`/rest/api/3/project/${projectId}/properties/${PROPERTY_PREFIX}${typeId}`);
  if (r.status === 404) return null;
  if (r.status !== 200) throw new Error(`property ${r.status}`);
  return r.body?.value ?? null;
}

async function syncUim(issueTypeId) {
  try {
    const r = await invoke('syncUim', { issueTypeId });
    return r?.ok === true;
  } catch {
    return false;
  }
}

const flag = (title, type = 'success') => showFlag({ id: `ff-${Date.now()}`, title, type, isAutoDismiss: type === 'success' });

/** A modal with a title, a body and two buttons. */
function Confirm({ title, children, confirm, appearance = 'danger', onConfirm, onCancel, isDisabled }) {
  return (
    <Modal onClose={onCancel}>
      <ModalHeader><ModalTitle>{title}</ModalTitle></ModalHeader>
      <ModalBody>{children}</ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onCancel}>Cancel</Button>
        <Button appearance={appearance} onClick={onConfirm} isDisabled={isDisabled}>{confirm}</Button>
      </ModalFooter>
    </Modal>
  );
}

function MessageList({ appearance, title, messages }) {
  if (!messages.length) return null;
  return (
    <SectionMessage appearance={appearance} title={title}>
      <Stack space="space.050">{messages.map((m, i) => <Text key={i}>{m}</Text>)}</Stack>
    </SectionMessage>
  );
}

// ---------------------------------------------------------------- forms list

function FormsList({ types, forms, metas, onEdit, onCreate, onImport, onDelete }) {
  const [modal, setModal] = useState(null); // { kind: 'create' | 'import' | 'export' | 'delete', ... }
  const [pick, setPick] = useState(null);
  const [text, setText] = useState('');
  const [problems, setProblems] = useState([]);
  const [busy, setBusy] = useState(false);

  const withForm = types.filter((t) => forms.has(t.id));
  const without = types.filter((t) => !forms.has(t.id));
  const typeOptions = without.map((t) => ({ label: t.name, value: t.id }));
  const close = () => { setModal(null); setPick(null); setText(''); setProblems([]); setBusy(false); };

  const rows = withForm.map((t) => {
    const def = forms.get(t.id);
    const attention = metas.has(t.id) && needsAttention(def, metas.get(t.id));
    return {
      key: t.id,
      cells: [
        { key: 'type', content: (
          <Inline space="space.100" alignBlock="center">
            <NameLink onClick={() => onEdit(t.id)}>{t.name}</NameLink>
            {attention ? <Lozenge appearance="moved">Needs attention</Lozenge> : null}
          </Inline>
        ) },
        { key: 'questions', content: <Text>{String(def.questions?.length ?? 0)}</Text> },
        { key: 'updated', content: <Text>{dateText(def.updated)}</Text> },
        { key: 'actions', content: (
          <ButtonGroup label={`Actions for ${t.name}`}>
            <Button appearance="subtle" onClick={() => setModal({ kind: 'export', type: t })}>Export</Button>
            <Button appearance="subtle" onClick={() => setModal({ kind: 'delete', type: t })}>Delete</Button>
          </ButtonGroup>
        ) },
      ],
    };
  });

  const runImport = async () => {
    if (!pick) return setProblems(['Choose a work type.']);
    setBusy(true);
    const res = await onImport(pick.value, text);
    setBusy(false);
    if (res.ok) close();
    else setProblems(res.errors);
    return undefined;
  };

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="center">
        <Heading size="large">Forms</Heading>
        <ButtonGroup label="Form actions">
          <Button onClick={() => setModal({ kind: 'import' })} isDisabled={!without.length}>Import</Button>
          <Button appearance="primary" onClick={() => setModal({ kind: 'create' })} isDisabled={!without.length}>Create form</Button>
        </ButtonGroup>
      </Inline>
      {rows.length ? (
        <DynamicTable
          label="Forms"
          head={{ cells: [{ key: 'type', content: 'Work type' }, { key: 'questions', content: 'Questions' }, { key: 'updated', content: 'Last updated' }, { key: 'actions', content: '' }] }}
          rows={rows}
        />
      ) : <EmptyState header="No forms yet" />}

      <ModalTransition>
        {modal?.kind === 'create' ? (
          <Confirm title="Create form" confirm="Create" appearance="primary" onCancel={close}
            onConfirm={() => { if (pick) { onCreate(pick.value); close(); } else setProblems(['Choose a work type.']); }}>
            <Stack space="space.100">
              <Label labelFor="ff-create-type">Work type</Label>
              <Select inputId="ff-create-type" options={typeOptions} value={pick} onChange={setPick} />
              {problems.length ? <ErrorMessage>{problems[0]}</ErrorMessage> : null}
            </Stack>
          </Confirm>
        ) : null}
        {modal?.kind === 'import' ? (
          <Confirm title="Import form" confirm="Import" appearance="primary" onCancel={close} onConfirm={runImport} isDisabled={busy}>
            <Stack space="space.150">
              <Stack space="space.050">
                <Label labelFor="ff-import-type">Work type</Label>
                <Select inputId="ff-import-type" options={typeOptions} value={pick} onChange={setPick} />
              </Stack>
              <Stack space="space.050">
                <Label labelFor="ff-import-json">JSON</Label>
                <TextArea id="ff-import-json" minimumRows={8} isMonospaced value={text} onChange={(e) => setText(e.target.value)} />
              </Stack>
              <MessageList appearance="error" title="The form cannot be imported" messages={problems} />
            </Stack>
          </Confirm>
        ) : null}
        {modal?.kind === 'export' ? (
          <Modal onClose={close} width="large">
            <ModalHeader><ModalTitle>{`Export ${modal.type.name} form`}</ModalTitle></ModalHeader>
            <ModalBody><CodeBlock language="json" text={toExport(forms.get(modal.type.id))} /></ModalBody>
            <ModalFooter><Button appearance="primary" onClick={close}>Close</Button></ModalFooter>
          </Modal>
        ) : null}
        {modal?.kind === 'delete' ? (
          <Confirm title={`Delete the form for ${modal.type.name}?`} confirm="Delete" onCancel={close} isDisabled={busy}
            onConfirm={async () => { setBusy(true); await onDelete(modal.type.id); close(); }}>
            <Text>Jira's own fields show again in the Create dialog. Work items keep their values.</Text>
          </Confirm>
        ) : null}
      </ModalTransition>
    </Stack>
  );
}

// ---------------------------------------------------------------- editor

function fieldOptions(meta) {
  return [...meta.values()]
    .filter((m) => m.type)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((m) => ({ label: `${m.name} (${TYPES[m.type].label})`, value: m.id }));
}

function QuestionPanel({ def, q, meta, problems, onChange, onRemove }) {
  const index = def.questions.findIndex((x) => x.id === q.id);
  const options = useMemo(() => fieldOptions(meta), [meta]);
  const sources = def.questions.slice(0, index).filter((x) => x.field && isOptionType(meta.get(x.field)?.type));
  const sourceOptions = sources.map((x) => ({ label: questionName(x, meta), value: x.field }));
  const cond = q.showWhen;
  const valueOptions = cond?.field ? conditionOptions(meta.get(cond.field)).map((o) => ({ label: o.label, value: o.id })) : [];
  const m = meta.get(q.field);
  const set = (patch) => onChange({ ...q, ...patch });
  const setCond = (patch) => {
    const next = { field: cond?.field ?? null, op: cond?.op ?? 'in', values: cond?.values ?? [], ...patch };
    if (!next.field) {
      const { showWhen, ...rest } = q; // eslint-disable-line no-unused-vars
      onChange(rest);
    } else onChange({ ...q, showWhen: next });
  };
  const fieldProblem = problems.find((p) => ['field-missing', 'field-duplicate', 'field-type', 'required-no-default', 'field-unavailable'].includes(p.code));
  const condProblem = problems.find((p) => p.code.startsWith('cond-'));
  const labelProblem = problems.find((p) => p.code === 'label-long');

  return (
    <Box xcss={panel}>
      <Stack space="space.200">
        <Heading size="small">{questionName(q, meta)}</Heading>
        <Stack space="space.050">
          <Label labelFor={`ff-field-${q.id}`}>Jira field</Label>
          <Select inputId={`ff-field-${q.id}`} options={options} isInvalid={Boolean(fieldProblem && fieldProblem.severity === 'error')}
            value={options.find((o) => o.value === q.field) || (q.field ? { label: q.field, value: q.field } : null)}
            onChange={(o) => set({ field: o?.value ?? '' })} />
          {fieldProblem ? <ErrorMessage>{fieldProblem.message}</ErrorMessage> : null}
        </Stack>
        <Stack space="space.050">
          <Label labelFor={`ff-label-${q.id}`}>Label</Label>
          <Textfield id={`ff-label-${q.id}`} value={q.label ?? ''} placeholder={m?.name ?? ''}
            onChange={(e) => { const v = e.target.value; if (v) set({ label: v }); else { const { label, ...rest } = q; onChange(rest); } }} // eslint-disable-line no-unused-vars
          />
          {labelProblem ? <ErrorMessage>{labelProblem.message}</ErrorMessage> : null}
        </Stack>
        <Checkbox label="Required" isChecked={q.required === true} onChange={(e) => set({ required: e.target.checked })} />
        <Stack space="space.100">
          <Heading size="xsmall">Show when</Heading>
          <Stack space="space.050">
            <Label labelFor={`ff-src-${q.id}`}>Question</Label>
            <Select inputId={`ff-src-${q.id}`} isClearable placeholder="Always shown" options={sourceOptions}
              value={sourceOptions.find((o) => o.value === cond?.field) || (cond?.field ? { label: cond.field, value: cond.field } : null)}
              onChange={(o) => setCond({ field: o?.value ?? null, values: [] })} />
          </Stack>
          {cond?.field ? (
            <>
              <Stack space="space.050">
                <Label labelFor={`ff-op-${q.id}`}>Operator</Label>
                <Select inputId={`ff-op-${q.id}`} options={OPERATORS} value={OPERATORS.find((o) => o.value === cond.op) || null}
                  onChange={(o) => setCond({ op: o?.value ?? 'in' })} />
              </Stack>
              <Stack space="space.050">
                <Label labelFor={`ff-values-${q.id}`}>Values</Label>
                <Select inputId={`ff-values-${q.id}`} isMulti options={valueOptions}
                  value={valueOptions.filter((o) => (cond.values || []).map(String).includes(o.value))}
                  onChange={(v) => setCond({ values: (v || []).map((o) => o.value) })} />
              </Stack>
            </>
          ) : null}
          {condProblem ? <ErrorMessage>{condProblem.message}</ErrorMessage> : null}
        </Stack>
        <Inline>
          <Button appearance="danger" onClick={onRemove}>Delete question</Button>
        </Inline>
      </Stack>
    </Box>
  );
}

function Preview({ def, meta }) {
  const [answers, setAnswers] = useState({});
  const skip = def.questions.filter((q) => !meta.get(q.field)?.type).map((q) => q.field);
  const visible = visibleQuestions(def, answers, { skip });
  const shown = def.questions.filter((q) => visible.has(q.id) && !skip.includes(q.field));
  if (!shown.length) return <EmptyState header="No questions to show" />;
  return (
    <Box xcss={previewBox}>
      <Stack space="space.200">
        {shown.map((q) => (
          <Question key={q.id} q={q} field={meta.get(q.field)} name={questionName(q, meta)} value={answers[q.field]}
            onChange={(v) => setAnswers((a) => { const n = { ...a }; if (v === undefined) delete n[q.field]; else n[q.field] = v; return n; })} />
        ))}
      </Stack>
    </Box>
  );
}

function Editor({ projectId, accountId, type, initial, loadedVersion: loaded, meta, onSaved, onBack }) {
  const [def, setDef] = useState(initial);
  const [loadedVersion, setLoadedVersion] = useState(loaded);
  const [dirty, setDirty] = useState(initial.version === 0 && initial.questions.length > 0);
  const [selected, setSelected] = useState(initial.questions[0]?.id ?? null);
  const [tab, setTab] = useState(0);
  const [showErrors, setShowErrors] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [conflict, setConflict] = useState(null); // { stored }: someone else saved or deleted the form
  const [saving, setSaving] = useState(false);
  const [modal, setModal] = useState(null);
  const [jsonText, setJsonText] = useState('');
  const [jsonProblems, setJsonProblems] = useState([]);

  const found = useMemo(() => validate(def, meta), [def, meta]);
  const errors = errorsOf(found);
  const warnings = warningsOf(found);
  const byQuestion = (id) => found.filter((p) => p.questionId === id);
  const update = (next) => { setDef(next); setDirty(true); setSaveError(null); };
  // Their version replaces the edits; keeping mine makes the next save overwrite theirs (Jira's own editors
  // offer the same two ways out).
  const takeTheirs = () => {
    const stored = conflict.stored;
    const next = stored?.questions ? stored : { ...def, questions: [], version: 0 };
    setDef(next);
    setLoadedVersion(stored?.version ?? 0);
    setDirty(false);
    setSelected(next.questions[0]?.id ?? null);
    setConflict(null);
    if (stored?.questions) onSaved(type.id, stored);
  };
  const keepMine = () => { setLoadedVersion(conflict.stored?.version ?? 0); setConflict(null); };
  const q = def.questions.find((x) => x.id === selected) || null;

  const addQuestion = () => {
    const id = nextQuestionId(def.questions);
    update({ ...def, questions: [...def.questions, { id, field: '', required: false }] });
    setSelected(id);
    setTab(0);
  };

  const remove = (id) => {
    const { def: next, cleared } = removeQuestion(def, id);
    update(next);
    setSelected(next.questions[0]?.id ?? null);
    setModal(null);
    if (cleared.length) flag(`${cleared.length} ${cleared.length === 1 ? 'question is' : 'questions are'} now always shown`, 'info');
  };

  const save = async () => {
    setShowErrors(true);
    if (errors.length) return;
    setSaving(true);
    setSaveError(null);
    try {
      const stored = await readForm(projectId, type.id);
      if (isConflict(loadedVersion, stored)) {
        setConflict({ stored });
        return;
      }
      const value = prepareSave(def, { storedVersion: stored?.version ?? 0, accountId, meta });
      const status = await putProperty(projectId, type.id, value);
      if (status === 403 || status === 401) {
        setSaveError('You need the Administer projects permission to change forms.');
        return;
      }
      if (status >= 300) {
        setSaveError(`The form could not be saved (Jira answered ${status}).`);
        return;
      }
      setDef(value);
      setLoadedVersion(value.version);
      setDirty(false);
      setShowErrors(false);
      onSaved(type.id, value);
      if (await syncUim(type.id)) flag('Form saved');
      else flag("The form was saved, but Jira's own fields could not be hidden. Open this page again to retry.", 'error');
    } catch {
      setSaveError('The form could not be saved. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const replaceFromJson = () => {
    const res = parseImport(jsonText, type.id, meta);
    if (!res.ok) { setJsonProblems(res.errors); setModal(null); return; }
    update({ ...res.def, version: def.version, updated: def.updated, updatedBy: def.updatedBy });
    setSelected(res.def.questions[0]?.id ?? null);
    setJsonProblems([]);
    setJsonText('');
    setModal(null);
    setTab(0);
    flag('Form replaced. Save to publish it.', 'info');
  };

  const rows = def.questions.map((x, i) => {
    const m = meta.get(x.field);
    const qp = byQuestion(x.id);
    const hasError = qp.some((p) => p.severity === 'error');
    return {
      key: x.id,
      cells: [
        { key: 'name', content: (
          <Inline space="space.100" alignBlock="center">
            <NameLink onClick={() => setSelected(x.id)}>{questionName(x, meta)}</NameLink>
            {x.required ? <Text color="color.text.danger">*</Text> : null}
          </Inline>
        ) },
        { key: 'type', content: (
          <Inline space="space.050">
            {m?.type ? <Lozenge>{TYPES[m.type].label}</Lozenge> : null}
            {x.field && !m ? <Lozenge appearance="moved">Unavailable</Lozenge> : null}
            {showErrors && hasError ? <Lozenge appearance="removed">Error</Lozenge> : null}
          </Inline>
        ) },
        { key: 'condition', content: <Text maxLines={1}>{conditionText(x, def, meta)}</Text> },
        { key: 'move', content: (
          <ButtonGroup label={`Move ${questionName(x, meta)}`}>
            <Button appearance="subtle" isDisabled={i === 0} onClick={() => update(moveQuestion(def, i, i - 1))}>Move up</Button>
            <Button appearance="subtle" isDisabled={i === def.questions.length - 1} onClick={() => update(moveQuestion(def, i, i + 1))}>Move down</Button>
          </ButtonGroup>
        ) },
      ],
    };
  });

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="center">
        <Stack space="space.050">
          <Inline>
            <Button appearance="subtle" onClick={() => (dirty ? setModal({ kind: 'discard' }) : onBack())}>Back to forms</Button>
          </Inline>
          <Heading size="large">{`${type.name} form`}</Heading>
        </Stack>
        <Button appearance="primary" onClick={save} isDisabled={saving || (!dirty && def.version > 0)}>Save</Button>
      </Inline>

      {saveError ? <SectionMessage appearance="error"><Text>{saveError}</Text></SectionMessage> : null}
      {conflict ? (
        <SectionMessage appearance="warning" actions={[
          <SectionMessageAction key="theirs" onClick={takeTheirs}>Load their version</SectionMessageAction>,
          <SectionMessageAction key="mine" onClick={keepMine}>Keep mine</SectionMessageAction>,
        ]}>
          <Text>{conflict.stored ? `${conflict.stored.updatedBy === accountId ? 'This form was saved in another tab' : 'Someone else saved this form'} after you opened it.` : 'Someone else deleted this form after you opened it.'}</Text>
        </SectionMessage>
      ) : null}
      {showErrors ? <MessageList appearance="error" title="Fix these before saving" messages={errors.map((e) => e.message)} /> : null}
      <MessageList appearance="warning" title="Some questions are skipped in the Create dialog" messages={warnings.map((w) => w.message)} />

      <Tabs id="ff-editor-tabs" selected={tab} onChange={setTab}>
        <TabList>
          <Tab>Build</Tab>
          <Tab>Preview</Tab>
          <Tab>JSON</Tab>
        </TabList>
        <TabPanel>
          <Box paddingBlockStart="space.200" xcss={full}>
            <Inline space="space.300" alignBlock="start" grow="fill" shouldWrap>
              <Box xcss={grow}>
                <Stack space="space.200">
                  {rows.length ? (
                    <DynamicTable label="Questions" isRankable rows={rows}
                      head={{ cells: [{ key: 'name', content: 'Question' }, { key: 'type', content: 'Type' }, { key: 'condition', content: 'Condition' }, { key: 'move', content: '' }] }}
                      onRankEnd={(r) => { if (r?.destination && r.destination.index !== r.sourceIndex) update(moveQuestion(def, r.sourceIndex, r.destination.index)); }} />
                  ) : <EmptyState header="No questions yet" />}
                  <Inline>
                    <Button onClick={addQuestion}>Add question</Button>
                  </Inline>
                </Stack>
              </Box>
              {q ? (
                <QuestionPanel key={q.id} def={def} q={q} meta={meta} problems={byQuestion(q.id)}
                  onChange={(nq) => update({ ...def, questions: def.questions.map((x) => (x.id === nq.id ? nq : x)) })}
                  onRemove={() => {
                    const deps = dependantsOf(def, q.id);
                    setModal({ kind: 'remove', id: q.id, name: questionName(q, meta), deps: deps.map((d) => questionName(d, meta)) });
                  }} />
              ) : null}
            </Inline>
          </Box>
        </TabPanel>
        <TabPanel>
          <Box paddingBlockStart="space.200"><Preview key={JSON.stringify(def.questions)} def={def} meta={meta} /></Box>
        </TabPanel>
        <TabPanel>
          <Box paddingBlockStart="space.200">
            <Stack space="space.200">
              <CodeBlock language="json" text={toExport(def)} />
              <Stack space="space.050">
                <Label labelFor="ff-replace-json">Replace with JSON</Label>
                <TextArea id="ff-replace-json" minimumRows={8} isMonospaced value={jsonText} onChange={(e) => setJsonText(e.target.value)} />
              </Stack>
              <MessageList appearance="error" title="The form cannot be imported" messages={jsonProblems} />
              <Inline>
                <Button isDisabled={!jsonText.trim()} onClick={() => setModal({ kind: 'replace' })}>Replace form</Button>
              </Inline>
            </Stack>
          </Box>
        </TabPanel>
      </Tabs>

      <ModalTransition>
        {modal?.kind === 'remove' ? (
          <Confirm title={`Delete ${modal.name}?`} confirm="Delete" onCancel={() => setModal(null)} onConfirm={() => remove(modal.id)}>
            {modal.deps.length ? <Text>{`The condition of ${modal.deps.join(', ')} will be removed.`}</Text> : <Text>The question is removed from the form.</Text>}
          </Confirm>
        ) : null}
        {modal?.kind === 'discard' ? (
          <Confirm title="Discard your changes?" confirm="Discard" onCancel={() => setModal(null)} onConfirm={onBack}>
            <Text>The form keeps its last saved version.</Text>
          </Confirm>
        ) : null}
        {modal?.kind === 'replace' ? (
          <Confirm title="Replace this form?" confirm="Replace" onCancel={() => setModal(null)} onConfirm={replaceFromJson}>
            <Text>The questions are replaced by the JSON. Nothing is published until you save.</Text>
          </Confirm>
        ) : null}
      </ModalTransition>
    </Stack>
  );
}

// ---------------------------------------------------------------- page

function Builder() {
  const ctx = useProductContext();
  const projectId = ctx?.extension?.project?.id ?? null;
  const accountId = ctx?.accountId ?? null;
  const [state, setState] = useState({ phase: 'loading' });
  const [forms, setForms] = useState(new Map());
  const [metas, setMetas] = useState(new Map());
  const [editing, setEditing] = useState(null); // { typeId, def, loadedVersion }

  const metaOf = async (typeId) => {
    if (metas.has(typeId)) return metas.get(typeId);
    const m = await loadCreateMeta(projectId, typeId);
    setMetas((prev) => new Map(prev).set(typeId, m));
    return m;
  };

  useEffect(() => {
    if (!projectId) return undefined;
    let alive = true;
    // Repairs the UIMs of forms saved outside the builder or after a failed sync. Nothing to show: the
    // resolver logs what it changed, and a save syncs again.
    invoke('syncProject').catch(() => undefined);
    (async () => {
      try {
        const [typesRes, keysRes] = await Promise.all([
          getJson(`/rest/api/3/issue/createmeta/${projectId}/issuetypes?maxResults=200`),
          getJson(`/rest/api/3/project/${projectId}/properties`),
        ]);
        if (typesRes.status !== 200 || keysRes.status !== 200) throw new Error('load');
        const types = (typesRes.body?.issueTypes || typesRes.body?.values || []).map((t) => ({ id: String(t.id), name: t.name }));
        const typeIds = new Set(types.map((t) => t.id));
        const keys = (keysRes.body?.keys || []).map((k) => k.key).filter((k) => k.startsWith(PROPERTY_PREFIX));
        const loaded = new Map();
        await Promise.all(keys.map(async (k) => {
          const typeId = k.slice(PROPERTY_PREFIX.length);
          if (!typeIds.has(typeId)) return;
          const def = await readForm(projectId, typeId);
          if (def?.questions) loaded.set(typeId, def);
        }));
        const metaEntries = await Promise.all([...loaded.keys()].map(async (id) => [id, await loadCreateMeta(projectId, id)]));
        if (!alive) return;
        setForms(loaded);
        setMetas(new Map(metaEntries));
        setState({ phase: 'ready', types });
      } catch {
        if (alive) setState({ phase: 'error' });
      }
    })();
    return () => { alive = false; };
  }, [projectId]);

  if (state.phase === 'loading') return <Spinner label="Loading forms" />;
  if (state.phase === 'error') return <SectionMessage appearance="error"><Text>The forms could not be loaded.</Text></SectionMessage>;

  const typeOf = (id) => state.types.find((t) => t.id === id);

  const open = async (typeId, def, loadedVersion) => {
    try {
      await metaOf(typeId);
      setEditing({ typeId, def, loadedVersion });
    } catch {
      flag('The fields of this work type could not be loaded.', 'error');
    }
  };

  if (editing && metas.has(editing.typeId)) {
    return (
      <Editor key={`${editing.typeId}:${editing.loadedVersion}`} projectId={projectId} accountId={accountId} type={typeOf(editing.typeId)}
        initial={editing.def} loadedVersion={editing.loadedVersion} meta={metas.get(editing.typeId)}
        onSaved={(typeId, value) => setForms((prev) => new Map(prev).set(typeId, value))}
        onBack={() => setEditing(null)} />
    );
  }

  return (
    <FormsList types={state.types} forms={forms} metas={metas}
      onEdit={async (typeId) => {
        // The list may be old: another admin or tab may have saved since it loaded.
        let def = forms.get(typeId);
        try {
          const fresh = await readForm(projectId, typeId);
          if (fresh?.questions) { def = fresh; setForms((prev) => new Map(prev).set(typeId, fresh)); }
        } catch { /* open what the list has; saving still checks the version */ }
        open(typeId, def, def.version ?? 0);
      }}
      onCreate={(typeId) => open(typeId, emptyForm(typeId), 0)}
      onImport={async (typeId, text) => {
        let meta;
        try {
          meta = await metaOf(typeId);
        } catch {
          return { ok: false, errors: ['The fields of this work type could not be loaded.'] };
        }
        const res = parseImport(text, typeId, meta);
        if (!res.ok) return res;
        setEditing({ typeId, def: res.def, loadedVersion: 0 });
        return res;
      }}
      onDelete={async (typeId) => {
        const status = await deleteProperty(projectId, typeId);
        if (status >= 300 && status !== 404) { flag('The form could not be deleted.', 'error'); return; }
        setForms((prev) => { const n = new Map(prev); n.delete(typeId); return n; });
        if (await syncUim(typeId)) flag('Form deleted');
        else flag("The form was deleted, but Jira's own fields could not be shown again. Open this page again to retry.", 'error');
      }} />
  );
}

ForgeReconciler.render(<React.StrictMode><Builder /></React.StrictMode>);
