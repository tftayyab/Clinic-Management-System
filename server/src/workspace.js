/** Pure workspace-scope helpers shared by clinic routes and tests. */
export function doctorFor(user) {
  if (user?.role === 'doctor') return String(user.email || '').toLowerCase();
  return String(user?.doctorId || '').toLowerCase();
}

export function canManageClinic(user) {
  return ['doctor', 'assistant'].includes(user?.role);
}

export function hasAppointmentConflict(appointments, date, time) {
  return appointments.some(appointment =>
    appointment?.date === date &&
    appointment?.time === time &&
    !['cancelled', 'no-show'].includes(String(appointment?.status || '').toLowerCase())
  );
}

export function buildPatientPortalView(rows, patientId) {
  const ownRows = rows.filter(row =>
    row?.type === 'patient'
      ? row.data?.id === patientId
      : row.data?.patientId === patientId
  );
  const patient = ownRows.find(row => row.type === 'patient')?.data || null;
  return {
    patient,
    appointments: ownRows
      .filter(row => row.type === 'appointment')
      .map(row => ({ id: row.data.id, date: row.data.date, time: row.data.time, reason: row.data.reason, status: row.data.status })),
    reports: ownRows
      .filter(row => row.type === 'lab' && row.data.status === 'Report Ready')
      .map(row => ({ id: row.data.id, test: row.data.test, status: row.data.status, result: row.data.result, date: row.data.date })),
    notes: ownRows
      .filter(row => row.type === 'note' && row.data.status === 'Doctor approved')
      .map(row => ({ id: row.data.id, patient: row.data.patient, content: row.data.content, approvedAt: row.data.approvedAt })),
    followups: ownRows
      .filter(row => row.type === 'followup')
      .map(row => ({ id: row.data.id, due: row.data.due, status: row.data.status, channel: row.data.channel })),
    documents: ownRows
      .filter(row => row.type === 'documentReview')
      .map(row => ({ id: row.data.id, documentType: row.data.documentType, sourceName: row.data.sourceName, summary: row.data.summary, status: row.data.status, createdAt: row.data.createdAt })),
    payments: ownRows
      .filter(row => row.type === 'paymentProof')
      .map(row => ({ id: row.data.id, amount: row.data.amount, method: row.data.method, reference: row.data.reference, status: row.data.status, createdAt: row.data.createdAt, fileName: row.data.fileName })),
  };
}

export function canViewRevenue(user) {
  return user?.role === 'doctor';
}

export function canReleaseLabReport(user, nextStatus) {
  return nextStatus !== 'Report Ready' || user?.role === 'doctor';
}
