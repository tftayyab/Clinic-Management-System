const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();

const INVESTIGATION_RULES = [
  {
    key: 'fever',
    pattern: /\b(fever|febrile|high temperature|bukhar|bukhaar|bukhar hai)\b|بخار/iu,
    title: 'Fever assessment',
    tests: [
      'Consider a complete blood count (CBC) if fever is persistent or the examination/history supports it.',
      'Consider locally relevant infection testing only when exposure, duration and clinical findings justify it.',
    ],
    rationale: 'The consultation text mentions fever. First establish duration, measured temperature, associated symptoms and red flags.',
  },
  {
    key: 'cough',
    pattern: /\b(cough|khansi|khaansi|khansi ho rahi)\b|کھانسی/iu,
    title: 'Cough / respiratory assessment',
    tests: [
      'Check oxygen saturation; consider chest imaging only if examination, hypoxia or red flags indicate it.',
    ],
    rationale: 'The text mentions cough. Duration, breathing difficulty, oxygen saturation and chest examination should guide testing.',
  },
  {
    key: 'breathing',
    pattern: /\b(shortness of breath|difficulty breathing|breathless|saans mein mushkil|saans phool)\b|سانس\s*(?:لینے\s*میں\s*)?(?:دشواری|مشکل)|سانس\s*پھول/iu,
    title: 'Breathing difficulty',
    tests: [
      'Check oxygen saturation and respiratory observations promptly.',
      'Consider ECG, chest imaging or blood gas testing only according to examination and urgency protocols.',
    ],
    rationale: 'Breathing difficulty is mentioned. Assess severity and vital signs before selecting investigations.',
  },
  {
    key: 'abdominal',
    pattern: /\b(abdominal pain|stomach pain|tummy pain|tummy aches|stomach aches|pait mein dard|pet mein dard|pait dard|pet dard)\b|پیٹ\s*میں\s*(?:درد|تکلیف)|پیٹ\s*درد/iu,
    title: 'Abdominal pain',
    tests: [
      'Consider urinalysis if urinary symptoms or the history supports it.',
      'Consider pregnancy testing when clinically relevant and with consent.',
      'Consider abdominal ultrasound or blood tests only when the examination and differential support them.',
    ],
    rationale: 'The text mentions abdominal/tummy pain. Clarify site, onset, severity, bowel/urinary symptoms and pregnancy possibility where relevant.',
  },
  {
    key: 'headache',
    pattern: /\b(headache|head hurts|migraine|sar dard|sir dard)\b|سر\s*درد/iu,
    title: 'Headache assessment',
    tests: [
      'Perform a focused neurological assessment; neuroimaging is not routine and should be considered only for red flags or examination findings.',
    ],
    rationale: 'The text mentions headache. Establish onset, severity, associated symptoms and red flags before deciding on testing.',
  },
  {
    key: 'vomiting-diarrhea',
    pattern: /\b(vomit|vomiting|nausea|diarrh?ea|loose motions?|ulti|matli|dast)\b|الٹی|قے|متلی|دست|اسہال/iu,
    title: 'Vomiting / diarrhoea',
    tests: [
      'Consider electrolytes and renal function if dehydration, persistent vomiting or significant fluid loss is suspected.',
      'Consider stool testing only for persistent, severe, bloody or epidemiologically concerning illness.',
    ],
    rationale: 'The text mentions gastrointestinal symptoms. Assess hydration, duration, frequency, blood and systemic features.',
  },
  {
    key: 'chest-pain',
    pattern: /\b(chest pain|pain in (?:my )?chest|seene mein dard|seenay mein dard)\b|سینے\s*میں\s*درد/iu,
    title: 'Chest pain',
    tests: [
      'Follow the clinic chest-pain pathway; ECG and urgent assessment may be indicated based on symptoms and risk.',
      'Cardiac biomarkers should follow the applicable clinical protocol and timing.',
    ],
    rationale: 'Chest pain is mentioned. This may require urgent clinical assessment; do not delay escalation for an AI suggestion.',
  },
  {
    key: 'hypertension',
    pattern: /\b(high blood pressure|hypertension|bp high|blood pressure high|pressure zyada)\b|بلڈ پریشر|فشارِ خون/iu,
    title: 'Blood pressure review',
    tests: [
      'Repeat blood pressure with correct cuff/position and review symptoms.',
      'Consider renal function and electrolytes if clinically indicated or as part of the doctor’s hypertension plan.',
    ],
    rationale: 'High blood pressure is mentioned. Confirm repeat readings, symptoms and existing treatment/history.',
  },
];

export function buildInvestigationSuggestions(sourceText = '') {
  const text = clean(sourceText).slice(0, 12000);
  if (!text) return [];
  const output = [];
  for (const rule of INVESTIGATION_RULES) {
    const match = text.match(rule.pattern);
    if (!match) continue;
    output.push({
      key: `investigation-${rule.key}`,
      title: rule.title,
      tests: rule.tests,
      rationale: rule.rationale,
      trigger: match[0],
      status: 'Suggested — doctor review',
      isOrder: false,
    });
  }
  return output;
}

export function buildPatientHistorySummary(patient = {}, records = []) {
  const list = Array.isArray(records) ? records : [];
  const patientName = clean(patient.name || 'Patient');
  const lines = [
    `Patient: ${patientName}${patient.id ? ` (${patient.id})` : ''}`,
    `Age / gender: ${patient.age ?? 'Not stated'} / ${clean(patient.gender || 'Not stated')}`,
    `Allergies: ${clean(patient.allergies || 'Not stated')}`,
    `Known history: ${clean(patient.history || 'Not recorded')}`,
    `Current medications: ${clean(patient.currentMedications || 'Not recorded')}`,
  ];
  const appointments = list.filter(row => row.type === 'appointment').slice(0, 8);
  const labs = list.filter(row => row.type === 'lab').slice(0, 8);
  const notes = list.filter(row => row.type === 'note').slice(0, 5);
  const documents = list.filter(row => row.type === 'documentReview').slice(0, 5);
  lines.push('', 'Recent appointments:');
  lines.push(...(appointments.length ? appointments.map(row => `- ${row.data.date || 'Date not recorded'} ${row.data.time || ''}: ${clean(row.data.reason || 'Visit')} (${clean(row.data.status || 'Status not recorded')})`) : ['- No previous appointments recorded.']));
  lines.push('', 'Laboratory / investigation records:');
  lines.push(...(labs.length ? labs.map(row => `- ${clean(row.data.test || 'Investigation')}: ${clean(row.data.status || 'Status not recorded')}${row.data.result ? ` — ${clean(row.data.result)}` : ''}`) : ['- No laboratory records available.']));
  lines.push('', 'Previous doctor-approved notes:');
  lines.push(...(notes.length ? notes.map(row => `- ${clean(row.data.content || '').slice(0, 550)}`) : ['- No approved notes available.']));
  if (documents.length) {
    lines.push('', 'Uploaded document reviews (verify against originals):');
    lines.push(...documents.map(row => `- ${clean(row.data.documentType || 'Document')}: ${clean(row.data.status || 'Pending review')}; ${clean(row.data.summary || '').slice(0, 250)}`));
  }
  lines.push('', 'This summary contains only recorded information. Missing information is not assumed. Verify it with the patient.');
  return lines.join('\n');
}

export function formatInvestigationSuggestions(suggestions = []) {
  if (!suggestions.length) {
    return 'No specific investigation prompt was identified from the supplied text. This does not mean that tests are unnecessary. Review the history, examination and applicable clinical guidance.';
  }
  const lines = ['Possible investigations for clinician consideration', 'These are prompts only, not orders. Select tests only after clinical assessment.'];
  for (const item of suggestions) {
    lines.push('', `${item.title}`, `Reason: ${item.rationale}`, `Evidence: “${item.trigger}”`);
    for (const test of item.tests) lines.push(`• ${test}`);
  }
  return lines.join('\n');
}
