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
  assert.ok(result.suggestions[0].possibleInvestigations.some(item => /CBC/i.test(item)));
  assert.equal(result.symptoms.length, 1);
  assert.equal(result.symptoms[0].symptom, 'Fever');
  assert.equal(result.completionCandidates.length, 1);
  assert.match(result.completionCandidates[0].message, /Confirm/);
});

test('Urdu script and Roman Urdu symptoms are extracted', () => {
  const result = analyzeConsultation([
    { speaker: 'Patient / other', text: 'Mujhe bukhar hai aur pait mein dard hai.' },
    { speaker: 'Patient / other', text: 'پیٹ میں درد اور بخار ہے۔' },
  ]);
  const symptoms = result.symptoms.map(item => item.symptom);
  assert.ok(symptoms.includes('Fever'));
  assert.ok(symptoms.includes('Abdominal / tummy pain'));
  assert.ok(result.suggestions.some(item => item.key === 'measure-temperature'));
  assert.ok(result.suggestions.some(item => item.key === 'assess-abdominal-pain'));
});

test('tummy aches and short uncertain Urdu utterances remain visible for review', () => {
  const result = analyzeConsultation([
    { speaker: 'Uncertain', text: 'I have tummy aches.' },
    { speaker: 'Uncertain', text: 'بخار ہے' },
  ]);
  assert.equal(result.symptoms.length, 2);
  assert.ok(result.symptoms.every(item => item.needsSpeakerReview));
  assert.ok(result.suggestions.length >= 2);
  assert.ok(result.suggestions.every(item => item.needsSpeakerReview));
});

test('measurements are extracted and every value requires doctor confirmation', () => {
  const result = analyzeConsultation([
    { speaker: 'Doctor', text: 'Temperature is 38.5 C, BP 120/80 mmHg, pulse 85 bpm, SpO2 98%.' },
    { speaker: 'Patient / other', text: 'My pulse feels fast.' },
  ]);
  assert.equal(result.measurements.length, 4);
  assert.deepEqual(result.measurements.map(item => item.type), ['Blood pressure', 'Temperature', 'Pulse', 'Oxygen saturation']);
  assert.equal(result.measurements[1].value, '38.5');
  assert.match(result.measurements[1].sourceText, /38.5/);
  assert.equal(result.measurements[1].needsReview, true);
});

test('Urdu doctor measurement phrases and Urdu numerals are extracted', () => {
  const result = analyzeConsultation([
    { speaker: 'Doctor', text: 'درجہ حرارت ۳۸.۵ ہے، بلڈ پریشر ۱۲۰/۸۰، نبض ۸۵ ہے۔' },
  ]);
  const byType = Object.fromEntries(result.measurements.map(item => [item.type, item]));
  assert.equal(byType.Temperature?.value, '38.5');
  assert.equal(byType['Blood pressure']?.value, '120/80');
  assert.equal(byType.Pulse?.value, '85');
  assert.ok(result.measurements.every(item => item.needsReview));
});

test('uncertain speaker measurements are extracted but explicitly flagged', () => {
  const result = analyzeConsultation([
    { speaker: 'Uncertain', text: 'Temperature is 39 C.' },
  ]);
  assert.equal(result.measurements.length, 1);
  assert.equal(result.measurements[0].speaker, 'Uncertain');
  assert.equal(result.measurements[0].speakerNeedsReview, true);
  assert.equal(result.measurements[0].needsReview, true);
});

test('AI suggestions must be grounded in patient text and cannot prescribe', () => {
  const merged = mergeAISuggestions([], [
    { action: 'Review symptom duration', trigger: 'fever since yesterday' },
    { action: 'Prescribe medication', trigger: 'fever since yesterday' },
    { action: 'Order CBC test', trigger: 'fever since yesterday' },
    { action: 'Order a test', trigger: 'not stated' },
  ], [{ text: 'I have fever since yesterday.' }]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].action, 'Review symptom duration');
});

test('patient-spoken values are not misreported as doctor-checked measurements', () => {
  const result = analyzeConsultation([
    { speaker: 'Patient / other', text: 'My temperature is 38.5 C and my pulse is 110 bpm.' },
    { speaker: 'Doctor', text: 'Blood pressure 120/80 mmHg.' },
  ]);
  assert.equal(result.measurements.length, 1);
  assert.equal(result.measurements[0].type, 'Blood pressure');
  assert.equal(result.measurements[0].speaker, 'Doctor');
});
