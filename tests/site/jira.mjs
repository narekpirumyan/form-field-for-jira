// Minimal Jira REST client for site tests on a development site.
// Credentials: the environment variables JIRA_SITE, JIRA_EMAIL and JIRA_API_TOKEN, or else the file
// ~/.jira-admin/<JIRA_PROFILE>.env (default profile "default") with the same names. They are read at run
// time, never printed and never committed.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const KEYS = ['JIRA_SITE', 'JIRA_EMAIL', 'JIRA_API_TOKEN'];

function loadProfile() {
  const env = {};
  const profile = process.env.JIRA_PROFILE || 'default';
  const file = join(homedir(), '.jira-admin', `${profile}.env`);
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  for (const k of KEYS) if (process.env[k]) env[k] = process.env[k];
  if (KEYS.some((k) => !env[k])) throw new Error('Set JIRA_SITE, JIRA_EMAIL and JIRA_API_TOKEN (environment or ~/.jira-admin/<profile>.env)');
  return env;
}

const env = loadProfile();
const base = `https://${env.JIRA_SITE.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
const auth = `Basic ${Buffer.from(`${env.JIRA_EMAIL}:${env.JIRA_API_TOKEN}`).toString('base64')}`;

export async function jira(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json, text };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
