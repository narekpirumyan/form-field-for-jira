// Writes src/expression/check.jexp into manifest.yml (the Form field's edit.validation.expression).
// `--check` only compares and exits 1 when they differ. The manifest keeps a block scalar:
//   expression: |-
//     <lines indented by the key's indent + 2>
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = join(root, 'manifest.yml');
const SOURCE = join(root, 'src', 'expression', 'check.jexp');

export function readExpression() {
  return readFileSync(SOURCE, 'utf8').replace(/\r\n/g, '\n').trimEnd();
}

/** The expression block currently in the manifest (dedented), or null. */
export function manifestExpression(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const i = lines.findIndex((l) => /^\s*expression:\s*\|-?\s*$/.test(l) && lines.slice(0, lines.indexOf(l)).some((p) => /^\s*validation:\s*$/.test(p)));
  if (i < 0) return null;
  const keyIndent = lines[i].match(/^\s*/)[0].length;
  const body = [];
  for (let j = i + 1; j < lines.length; j += 1) {
    const l = lines[j];
    if (l.trim() !== '' && l.match(/^\s*/)[0].length <= keyIndent) break;
    body.push(l);
  }
  while (body.length && body[body.length - 1].trim() === '') body.pop();
  const indent = Math.min(...body.filter((l) => l.trim()).map((l) => l.match(/^\s*/)[0].length));
  return { start: i, end: i + body.length, keyIndent, text: body.map((l) => l.slice(indent)).join('\n') };
}

export function syncedManifest(text, expression) {
  const found = manifestExpression(text);
  if (!found) throw new Error('No validation expression block (expression: |-) found in manifest.yml');
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const pad = ' '.repeat(found.keyIndent + 2);
  const block = expression.split('\n').map((l) => (l === '' ? '' : pad + l));
  lines.splice(found.start + 1, found.end - found.start, ...block);
  return lines.join('\n');
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const manifest = readFileSync(MANIFEST, 'utf8');
  const expression = readExpression();
  if (process.argv.includes('--check')) {
    const now = manifestExpression(manifest);
    if (!now || now.text !== expression) {
      console.error('manifest.yml validation expression differs from src/expression/check.jexp. Run npm run sync-expression.');
      process.exit(1);
    }
    console.log('Expression in sync.');
  } else {
    writeFileSync(MANIFEST, syncedManifest(manifest, expression));
    console.log('manifest.yml updated from src/expression/check.jexp');
  }
}
