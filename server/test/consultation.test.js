import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeConsultation, mergeAISuggestions } from '../src/consultation.js';

test('patient statements create deduplicated clinical action suggestions', () => {
  const result = analyzeConsultation([
    { speaker: 'Patient / other', text: 'I have had fever since yesterday.' },
    { speaker: 'Patient / other', text: 'I still have a fever.' },
    { speaker: 'Doctor', text: 'I checked the temperature.' },
  ]);
  assert.equal(result.suggestions.length, 1);
  assert.equal(result.suggestions[0].key, 'measure-temperature');
  assert.equal(result.completionCandidates.length, 1);
  assert.match(result.completionCandidates[0].message, /Confirm/);
});

test('measurements are extracted from doctor speech and retain source text', () => {
  const result = analyzeConsultation([
    { speaker: 'Doctor', text: 'Temperature is 38.5 C, BP 120/80 mmHg, pulse 85 bpm, SpO2 98%.' },
    { speaker: 'Patient / other', text: 'My pulse feels fast.' },
  ]);
  assert.equal(result.measurements.length, 4);
  assert.deepEqual(result.measurements.map(item => item.type), ['Blood pressure', 'Temperature', 'Pulse', 'Oxygen saturation']);
  assert.equal(result.measurements[1].value, '38.5');
  assert.match(result.measurements[1].sourceText, /38.5/);
  assert.equal(result.measurements[1].needsReview, false);
});

test('missing units and implausible measurements are flagged for review', () => {
  const result = analyzeConsultation([
    { speaker: 'Doctor', text: 'Temperature 38.5 and pulse 300.' },
  ]);
  assert.equal(result.measurements.length, 2);
  assert.equal(result.measurements[0].needsReview, true);
  assert.equal(result.measurements[0].unit, '');
  assert.equal(result.measurements[0].unitMissing, true);
  assert.equal(result.measurements[1].needsReview, true);
  assert.equal(result.measurements[1].unit, '');
});

test('uncertain speaker segments do not trigger patient actions or doctor measurements', () => {
  const result = analyzeConsultation([
    { speaker: 'Uncertain', text: 'I have fever, temperature 39 C.' },
  ]);
  assert.equal(result.suggestions.length, 0);
  assert.equal(result.measurements.length, 0);
});

test('AI suggestions must be grounded in patient text and cannot prescribe', () => {
  const merged = mergeAISuggestions([], [
    { action: 'Review symptom duration', trigger: 'fever since yesterday' },
    { action: 'Prescribe medication', trigger: 'fever since yesterday' },
    { action: 'Order a test', trigger: 'not stated' },
  ], [{ text: 'I have fever since yesterday.' }]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].action, 'Review symptom duration');
});
