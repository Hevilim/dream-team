#!/usr/bin/env node
/**
 * Fails (exit 1) when the translation key sets of the languages differ.
 *
 * - every language must have the same namespaces (files) as the reference language (en)
 * - every key must exist in every language
 * - plural keys (`key_one`, `key_few`, …) are compared by base key, and each language must
 *   provide exactly the plural forms its own grammar needs (Intl.PluralRules), e.g.
 *   en: one/other, ru: one/few/many/other, kk: one/other
 * - interpolation variables ({{name}}) must match the reference
 * - empty strings are reported
 * - no value may contain an em dash or an en dash (interface rule: these characters are never
 *   shown to users; rephrase the sentence, or use a plain hyphen for ranges and placeholders)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/i18n/locales');
const REFERENCE = 'en';
const PLURAL_RE = /_(zero|one|two|few|many|other)$/;
// Em dash, en dash and their rarer relatives (figure dash, horizontal bar), as escapes.
const DASH_RE = /[\u2012\u2013\u2014\u2015]/;

const languages = fs
  .readdirSync(root)
  .filter((d) => fs.statSync(path.join(root, d)).isDirectory())
  .sort();

function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

function load(lang) {
  const dir = path.join(root, lang);
  const result = {};
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const ns = file.slice(0, -5);
    try {
      result[ns] = flatten(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')));
    } catch (e) {
      errors.push(`${lang}/${file}: invalid JSON: ${e.message}`);
      result[ns] = {};
    }
  }
  return result;
}

const errors = [];
const pluralForms = (lang) => new Intl.PluralRules(lang).resolvedOptions().pluralCategories;
const vars = (s) => [...String(s).matchAll(/\{\{\s*([\w.]+)/g)].map((m) => m[1]).sort().join(',');

/** → Map(baseKey → { plural: boolean, forms: Set, sample: string }) */
function index(flat) {
  const map = new Map();
  for (const [key, value] of Object.entries(flat)) {
    const m = PLURAL_RE.exec(key);
    const base = m ? key.replace(PLURAL_RE, '') : key;
    const entry = map.get(base) ?? { plural: false, forms: new Set(), sample: value };
    if (m) {
      entry.plural = true;
      entry.forms.add(m[1]);
    }
    map.set(base, entry);
  }
  return map;
}

if (!languages.includes(REFERENCE)) {
  console.error(`Reference language "${REFERENCE}" not found in ${root}`);
  process.exit(1);
}

const data = Object.fromEntries(languages.map((l) => [l, load(l)]));
const refNamespaces = Object.keys(data[REFERENCE]);
let keyCount = 0;

for (const lang of languages) {
  for (const ns of Object.keys(data[lang])) {
    if (!refNamespaces.includes(ns)) errors.push(`${lang}/${ns}.json: namespace does not exist in ${REFERENCE}`);
  }
}

for (const ns of refNamespaces) {
  const ref = index(data[REFERENCE][ns]);
  keyCount += ref.size;
  for (const lang of languages) {
    const flat = data[lang][ns];
    if (!flat) {
      errors.push(`${lang}/${ns}.json: file is missing`);
      continue;
    }
    const cur = index(flat);
    for (const [base, refEntry] of ref) {
      const entry = cur.get(base);
      if (!entry) {
        errors.push(`${lang}/${ns}: missing key "${base}"`);
        continue;
      }
      if (entry.plural !== refEntry.plural) {
        errors.push(`${lang}/${ns}: "${base}" is ${entry.plural ? '' : 'not '}plural, unlike ${REFERENCE}`);
        continue;
      }
      if (entry.plural) {
        const need = pluralForms(lang);
        for (const form of need) {
          if (!entry.forms.has(form)) errors.push(`${lang}/${ns}: "${base}" lacks plural form "_${form}"`);
        }
        for (const form of entry.forms) {
          if (!need.includes(form)) errors.push(`${lang}/${ns}: "${base}_${form}" is not a plural form of "${lang}"`);
        }
      }
    }
    for (const base of cur.keys()) {
      if (!ref.has(base)) errors.push(`${lang}/${ns}: extra key "${base}" (not in ${REFERENCE})`);
    }
    for (const [key, value] of Object.entries(flat)) {
      if (typeof value !== 'string') errors.push(`${lang}/${ns}: "${key}" is not a string`);
      else if (!value.trim()) errors.push(`${lang}/${ns}: "${key}" is empty`);
      else if (DASH_RE.test(value)) {
        errors.push(`${lang}/${ns}: "${key}" contains an em or en dash; rephrase it or use "-"`);
      }
      if (lang !== REFERENCE && typeof value === 'string') {
        const base = key.replace(PLURAL_RE, '');
        const refKey = Object.keys(data[REFERENCE][ns]).find((k) => k.replace(PLURAL_RE, '') === base);
        // Plural forms may legitimately drop {{count}}; compare the other variables.
        const strip = (s) => s.split(',').filter((v) => v && v !== 'count').join(',');
        if (refKey && strip(vars(data[REFERENCE][ns][refKey])) !== strip(vars(value))) {
          errors.push(`${lang}/${ns}: "${key}" uses different {{variables}} than ${REFERENCE}`);
        }
      }
    }
  }
}

if (errors.length) {
  console.error(`i18n check failed: ${errors.length} problem(s):\n`);
  for (const e of errors) console.error('  ✗ ' + e);
  process.exit(1);
}
console.log(
  `i18n check passed: ${languages.join(', ')}: ${refNamespaces.length} namespaces, ${keyCount} keys each.`,
);
