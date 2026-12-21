import test from 'node:test';
import assert from 'node:assert/strict';
import { doctorFor, canManageClinic, canViewRevenue, canReleaseLabReport, hasAppointmentConflict, buildPatientPortalView } from '../src/workspace.js';

test('each doctor and assigned assistant resolve to the same separate clinic scope', () => {
  const doctorA = { role: 'doctor', email: 'a@clinic.test' };
  const doctorB = { role: 'doctor', email: 'b@clinic.test' };
  const assistantA = { role: 'assistant', email: 'assistant@clinic.test', doctorId: 'a@clinic.test' };
  assert.equal(doctorFor(doctorA), 'a@clinic.test');
  assert.equal(doctorFor(assistantA), 'a@clinic.test');
  assert.notEqual(doctorFor(doctorA), doctorFor(doctorB));
  assert.equal(canManageClinic(assistantA), true);
  assert.equal(canManageClinic({ role: 'patient', doctorId: doctorA.email }), false);
});

test("missing doctor assignment does not fall back to the demo doctor records", () => {
  assert.equal(doctorFor({ role: 'assistant', email: 'unassigned@clinic.test' }), '');
  assert.equal(doctorFor({ role: 'patient', email: 'orphan@patient.test' }), '');
});

test('appointment conflict detection ignores cancelled and no-show bookings', () => {
  const appointments = [
    { date: '2026-12-22', time: '09:00', status: 'Upcoming' },
    { date: '2026-12-22', time: '10:00', status: 'Cancelled' },
    { date: '2026-12-22', time: '11:00', status: 'No-show' },
  ];
  assert.equal(hasAppointmentConflict(appointments, '2026-12-22', '09:00'), true);
  assert.equal(hasAppointmentConflict(appointments, '2026-12-22', '10:00'), false);
  assert.equal(hasAppointmentConflict(appointments, '2026-12-22', '11:00'), false);
});

test('patient portal includes only own approved and released clinical records', () => {
  const rows = [
    { type: 'patient', data: { id: 'P-1', name: 'One' } },
    { type: 'patient', data: { id: 'P-2', name: 'Two' } },
    { type: 'appointment', data: { id: 'A-1', patientId: 'P-1', reason: 'Review' } },
    { type: 'appointment', data: { id: 'A-2', patientId: 'P-2', reason: 'Other' } },
    { type: 'lab', data: { id: 'L-1', patientId: 'P-1', status: 'Report Ready', result: 'Released' } },
    { type: 'lab', data: { id: 'L-2', patientId: 'P-1', status: 'Processing', result: 'Private pending text' } },
    { type: 'note', data: { id: 'N-1', patientId: 'P-1', status: 'Doctor approved', content: 'Approved note' } },
    { type: 'note', data: { id: 'N-2', patientId: 'P-1', status: 'Draft', content: 'Unapproved note' } },
    { type: 'transaction', data: { id: 'T-1', patientId: 'P-1', amount: 500 } },
  ];
  const portal = buildPatientPortalView(rows, 'P-1');
  assert.equal(portal.patient.name, 'One');
  assert.deepEqual(portal.appointments.map(item => item.id), ['A-1']);
  assert.deepEqual(portal.reports.map(item => item.id), ['L-1']);
  assert.deepEqual(portal.notes.map(item => item.id), ['N-1']);
  assert.equal('transactions' in portal, false);
  assert.equal(JSON.stringify(portal).includes('Private pending text'), false);
  assert.equal(JSON.stringify(portal).includes('Unapproved note'), false);
});

test('only the doctor can view clinic revenue; assistants retain intake permissions', () => {
  assert.equal(canViewRevenue({ role: 'doctor' }), true);
  assert.equal(canViewRevenue({ role: 'assistant', doctorId: 'doctor@example.com' }), false);
  assert.equal(canViewRevenue({ role: 'patient' }), false);
  assert.equal(canManageClinic({ role: 'assistant', doctorId: 'doctor@example.com' }), true);
});

test('only the doctor can release a lab result to the patient portal', () => {
  assert.equal(canReleaseLabReport({ role: 'doctor' }, 'Report Ready'), true);
  assert.equal(canReleaseLabReport({ role: 'assistant', doctorId: 'doctor@example.com' }, 'Report Ready'), false);
  assert.equal(canReleaseLabReport({ role: 'assistant' }, 'In Progress'), true);
});
