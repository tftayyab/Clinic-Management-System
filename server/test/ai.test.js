import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInvestigationSuggestions, buildPatientHistorySummary } from '../src/ai.js';

test('mixed Urdu-English / Roman Urdu fever triggers a temperature assessment', () => {
  const result = buildInvestigationSuggestions('Patient says: mujhe bukhar hai since yesterday');
  assert.ok(result.some(item => item.key === 'investigation-fever'));
});

test('Urdu-script abdominal pain triggers an advisory prompt', () => {
  const result = buildInvestigationSuggestions('مریض کہتا ہے پیٹ میں درد ہے');
  assert.ok(result.some(item => item.key === 'investigation-abdominal'));
});

test('English tummy ache triggers an advisory prompt', () => {
  const result = buildInvestigationSuggestions('Patient reports tummy aches after meals');
  assert.ok(result.some(item => item.key === 'investigation-abdominal'));
});

test('recommendation prompts are explicitly not medical orders', () => {
  const result = buildInvestigationSuggestions('fever and cough');
  assert.ok(result.every(item => item.isOrder === false));
  assert.ok(result.every(item => item.status.includes('doctor review')));
});

test('patient history summary uses only supplied records', () => {
  const summary = buildPatientHistorySummary(
    { id: 'P-TEST', name: 'Demo Patient', allergies: 'Penicillin', history: 'Migraine' },
    [{ type: 'lab', data: { test: 'CBC', status: 'Report Ready', result: 'Demo result' } }],
  );
  assert.match(summary, /Demo Patient/);
  assert.match(summary, /Penicillin/);
  assert.match(summary, /CBC/);
  assert.match(summary, /No previous appointments recorded/);
});
