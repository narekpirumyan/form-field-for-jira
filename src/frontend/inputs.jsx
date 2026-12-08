// One question of a form, with the control Jira uses for the same type.
// Used by the Create-dialog field and by the builder's preview. Values are REST v3 shapes (form-definition.md).
import React, { useState } from 'react';
import {
  Box, CheckboxGroup, DatePicker, ErrorMessage, Inline, Label, RadioGroup, Select, Stack, Text, TextArea, Textfield, TimePicker, UserPicker,
} from '@forge/react';
import { adfToText, toRest } from '../shared/receipt.js';
import { kindOf } from '../shared/types.js';
import { selectedOptionIds } from '../shared/evaluate.js';

const valueOf = (x) => (Array.isArray(x) ? x : x?.target?.value ?? x?.value ?? x);

/** Label with Jira's red asterisk for required questions (UI Kit's Label has no required marker). */
export function QuestionLabel({ id, text, required }) {
  return (
    <Inline space="space.025" alignBlock="center">
      <Label labelFor={id}>{text}</Label>
      {required ? <Text color="color.text.danger">*</Text> : null}
    </Inline>
  );
}

function DateTimeInput({ id, value, onChange, onBlur }) {
  const initial = typeof value === 'string' && value.includes('T') ? value : '';
  const [date, setDate] = useState(initial ? initial.slice(0, 10) : '');
  const [time, setTime] = useState(initial ? initial.slice(11, 16) : '');
  const emit = (d, t) => onChange(toRest('datetime', { date: d, time: t }));
  return (
    <Inline space="space.100">
      <DatePicker id={id} placeholder="Date" value={date || undefined} onBlur={onBlur}
        onChange={(d) => { const t = time || '09:00'; setDate(d || ''); if (!time && d) setTime(t); emit(d || '', d ? t : time); }} />
      <TimePicker id={`${id}-time`} placeholder="Time" value={time || undefined} onBlur={onBlur}
        onChange={(t) => { setTime(t || ''); emit(date, t || ''); }} />
    </Inline>
  );
}

/**
 * @param {{ q: object, field: object, name: string, value: any, onChange: (rest: any) => void, error?: string, onBlur?: () => void }} props
 *   field: the indexMeta() entry (type, options); value and onChange use REST v3 shapes.
 */
export function Question({ q, field, name, value, onChange, error, onBlur }) {
  const id = `ff-${q.id}`;
  const type = field.type;
  const kind = kindOf(type);
  const options = field.options.map((o) => ({ label: o.label, value: o.id }));
  const set = (raw) => onChange(toRest(type, raw));

  if (kind === 'user' || kind === 'users') {
    const multi = kind === 'users';
    return (
      <Stack space="space.050">
        <UserPicker label={name} name={id} isMulti={multi} isRequired={Boolean(q.required)}
          defaultValue={multi ? (value || []).map((u) => u.accountId) : value?.accountId}
          onChange={(u) => set(multi ? (u || []).map((x) => x?.id).filter(Boolean) : u?.id ?? '')} />
        {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      </Stack>
    );
  }

  let control = null;
  switch (type) {
    case 'text':
      control = <Textfield id={id} defaultValue={value ?? ''} onBlur={onBlur} onChange={(e) => set(e.target.value)} />;
      break;
    case 'url':
      control = <Textfield id={id} type="url" placeholder="https://" defaultValue={value ?? ''} onBlur={onBlur} onChange={(e) => set(e.target.value)} />;
      break;
    case 'number':
      control = <Textfield id={id} type="number" defaultValue={value ?? ''} onBlur={onBlur} onChange={(e) => set(e.target.value)} />;
      break;
    case 'labels':
      control = <Textfield id={id} defaultValue={(value || []).join(' ')} onBlur={onBlur} onChange={(e) => set(e.target.value)} />;
      break;
    case 'paragraph':
      control = <TextArea id={id} defaultValue={value ? adfToText(value) : ''} onBlur={onBlur} onChange={(e) => set(e.target.value)} />;
      break;
    case 'date':
      control = <DatePicker id={id} placeholder="Select a date" value={value || undefined} onBlur={onBlur} onChange={(v) => set(v || '')} />;
      break;
    case 'datetime':
      control = <DateTimeInput id={id} value={value} onChange={onChange} onBlur={onBlur} />;
      break;
    case 'select':
    case 'priority':
      control = (
        <Select inputId={id} options={options} isClearable onBlur={onBlur}
          value={options.find((o) => o.value === value?.id) || null} onChange={(o) => set(o?.value ?? '')} />
      );
      break;
    case 'radio':
      // The group has no accessible name: UI Kit prefixes Label ids but not aria-labelledby.
      control = <RadioGroup name={id} options={options} value={value?.id} onChange={(e) => set(valueOf(e) ?? '')} />;
      break;
    case 'multiselect':
    case 'components':
    case 'fixVersions':
      control = (
        <Select inputId={id} options={options} isMulti onBlur={onBlur}
          value={options.filter((o) => selectedOptionIds(value).includes(o.value))} onChange={(v) => set((v || []).map((o) => o.value))} />
      );
      break;
    case 'checkboxes':
      control = <CheckboxGroup name={id} options={options} value={selectedOptionIds(value)} onChange={(v) => set(valueOf(v) || [])} />;
      break;
    case 'cascading': {
      const parent = field.options.find((o) => o.id === value?.id);
      const children = (parent?.children || []).map((o) => ({ label: o.label, value: o.id }));
      control = (
        <Inline space="space.100">
          <Box xcss={{ flexGrow: 1 }}>
            <Select inputId={id} options={options} isClearable onBlur={onBlur}
              value={options.find((o) => o.value === value?.id) || null} onChange={(o) => set({ parent: o?.value ?? '' })} />
          </Box>
          <Box xcss={{ flexGrow: 1 }}>
            <Select inputId={`${id}-child`} options={children} isClearable isDisabled={!parent} onBlur={onBlur}
              value={children.find((o) => o.value === value?.child?.id) || null}
              onChange={(o) => set({ parent: value?.id, child: o?.value ?? '' })} />
          </Box>
        </Inline>
      );
      break;
    }
    default:
      return null;
  }
  return (
    <Stack space="space.050">
      <QuestionLabel id={id} text={name} required={q.required} />
      {control}
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
    </Stack>
  );
}
