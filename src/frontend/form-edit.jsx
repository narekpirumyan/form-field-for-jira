// The Form field in Jira's Create dialog. Reads the form for the work type (project property)
// and the Create metadata, renders the visible questions, and submits the receipt object with
// view.submit on every change and every 4 s (C2). No Forge function call on this path (S6).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ForgeReconciler, { ErrorMessage, Stack, useProductContext } from '@forge/react';
import { CustomFieldEdit } from '@forge/react/jira';
import { view } from '@forge/bridge';
import { getJson, loadCreateMeta } from './jira.js';
import { Question } from './inputs.jsx';
import { PROPERTY_PREFIX, questionName } from '../shared/definition.js';
import { TEXT_LIMIT, isEmpty, tooLongAnswers, visibleQuestions } from '../shared/evaluate.js';
import { MAX_RECEIPT_BYTES, buildReceipt, receiptBytes } from '../shared/receipt.js';

const SUBMIT_EVERY_MS = 4000;

function Form({ def, meta }) {
  const [answers, setAnswers] = useState({});
  const [touched, setTouched] = useState({});
  const skip = useMemo(() => def.questions.filter((q) => !meta.get(q.field)?.type).map((q) => q.field), [def, meta]);
  const visible = useMemo(() => visibleQuestions(def, answers, { skip }), [def, answers, skip]);
  const receipt = useMemo(() => buildReceipt(def, answers, { skip }), [def, answers, skip]);
  const latest = useRef(receipt);
  latest.current = receipt;

  const submit = useCallback(() => view.submit(latest.current).catch(() => {}), []);
  useEffect(() => { submit(); }, [receipt, submit]);
  useEffect(() => {
    const t = setInterval(submit, SUBMIT_EVERY_MS);
    return () => clearInterval(t);
  }, [submit]);

  const shown = def.questions.filter((q) => visible.has(q.id) && !skip.includes(q.field));
  const long = new Set(tooLongAnswers(def, receipt.answers).map((q) => q.id));
  const tooBig = receiptBytes(receipt) > MAX_RECEIPT_BYTES;
  if (!shown.length) return null;
  return (
    // onSubmit is not called at Create (S2); it fires on Enter, so it only submits the current receipt.
    <CustomFieldEdit onSubmit={() => submit()} hideActionButtons disableSubmitOnEnter disableSubmitOnBlur>
      <Stack space="space.200">
        {shown.map((q) => {
          const field = meta.get(q.field);
          const name = questionName(q, meta);
          // Jira's own wording for its required and length errors.
          const error = q.required && touched[q.id] && isEmpty(answers[q.field]) ? `${name} is required.`
            : long.has(q.id) ? `${name} can't exceed ${TEXT_LIMIT} characters.` : undefined;
          return (
            <Question key={q.id} q={q} field={field} name={name} value={answers[q.field]} error={error}
              onBlur={() => setTouched((t) => (t[q.id] ? t : { ...t, [q.id]: true }))}
              onChange={(v) => {
                setTouched((t) => (t[q.id] ? t : { ...t, [q.id]: true }));
                setAnswers((a) => {
                  const next = { ...a };
                  if (v === undefined) delete next[q.field];
                  else next[q.field] = v;
                  return next;
                });
              }} />
          );
        })}
        {tooBig ? <ErrorMessage>The answers are too long. Shorten the longest answers.</ErrorMessage> : null}
      </Stack>
    </CustomFieldEdit>
  );
}

function Edit() {
  const ctx = useProductContext();
  const ext = ctx?.extension;
  const typeId = ext?.issue?.typeId ?? ext?.issueType?.id ?? null; // C3
  const projectId = ext?.project?.id ?? null;
  const [state, setState] = useState({ phase: 'loading' });

  useEffect(() => {
    if (!typeId || !projectId) return undefined;
    let alive = true;
    setState({ phase: 'loading' });
    (async () => {
      try {
        const [prop, meta] = await Promise.all([
          getJson(`/rest/api/3/project/${projectId}/properties/${PROPERTY_PREFIX}${typeId}`),
          loadCreateMeta(projectId, typeId),
        ]);
        if (!alive) return;
        if (prop.status === 404 || !prop.body?.value?.questions?.length) setState({ phase: 'none' });
        else if (prop.status !== 200) setState({ phase: 'error' });
        else setState({ phase: 'ready', def: prop.body.value, meta });
      } catch {
        if (alive) setState({ phase: 'error' });
      }
    })();
    return () => { alive = false; };
  }, [typeId, projectId]);

  if (state.phase === 'error') return <ErrorMessage>The form could not be loaded.</ErrorMessage>;
  if (state.phase !== 'ready') return null;
  return <Form key={`${projectId}:${typeId}:${state.def.version}`} def={state.def} meta={state.meta} />;
}

ForgeReconciler.render(<React.StrictMode><Edit /></React.StrictMode>);
