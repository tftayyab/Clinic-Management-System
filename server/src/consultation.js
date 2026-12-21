const normalizeText = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const normalizeSpeaker = value => {
  const speaker = String(value || '').toLowerCase();
  if (speaker === 'doctor') return 'Doctor';
  if (speaker === 'patient' || speaker === 'patient / other' || speaker === 'other') return 'Patient / other';
  return 'Uncertain';
};

const ACTION_RULES = [
  {
    key: 'measure-temperature',
    action: 'Measure body temperature',
    pattern: /\b(fever|febrile|feeling hot|high temperature|temperature is high)\b/i,
  },
  {
    key: 'assess-respiratory-status',
    action: 'Assess respiratory status',
    pattern: /\b(difficulty breathing|shortness of breath|breathless|trouble breathing|cannot breathe|can't breathe)\b/i,
  },
  {
    key: 'assess-headache',
    action: 'Assess headache severity and relevant clinical history',
    pattern: /\b(headache|migraine|head hurts)\b/i,
  },
  {
    key: 'assess-chest-pain',
    action: 'Assess chest pain characteristics and relevant history',
    pattern: /\b(chest pain|pain in (?:my )?chest|tightness in (?:my )?chest)\b/i,
  },
  {
    key: 'assess-cough',
    action: 'Assess cough and associated respiratory symptoms',
    pattern: /\b(cough|coughing)\b/i,
  },
  {
    key: 'assess-dizziness',
    action: 'Assess dizziness, onset, and associated symptoms',
    pattern: /\b(dizz(?:y|iness)|lightheaded|fainted|fainting)\b/i,
  },
  {
    key: 'assess-vomiting',
    action: 'Assess vomiting frequency and hydration history',
    pattern: /\b(vomit(?:ing)?|throwing up|nausea)\b/i,
  },
  {
    key: 'assess-abdominal-pain',
    action: 'Assess abdominal pain location and characteristics',
    pattern: /\b(abdominal pain|stomach ache|stomach pain|tummy pain)\b/i,
  },
  {
    key: 'verify-allergies',
    action: 'Verify the reported allergy and reaction details',
    pattern: /\b(allerg(?:y|ies|ic)|allergic reaction)\b/i,
  },
];

const isOutOfExpectedRange = (type, values) => {
  if (type === 'Temperature') return values[0] < 30 || values[0] > 45;
  if (type === 'Blood pressure') return values[0] < 50 || values[0] > 300 || values[1] < 20 || values[1] > 200;
  if (type === 'Pulse') return values[0] < 20 || values[0] > 250;
  if (type === 'Oxygen saturation') return values[0] < 50 || values[0] > 100;
  return false;
};

export function extractDoctorMeasurements(segments = []) {
  const measurements = [];
  const add = (segment, index, type, value, unit, rawValues, hasExplicitUnit, numbers) => {
    if (measurements.some(item => item.type === type && item.value === value && item.sourceText === segment.text)) return;
    const outOfRange = isOutOfExpectedRange(type, numbers);
    measurements.push({
      id: `m-${index}-${type.toLowerCase().replace(/\s+/g, '-')}-${String(value).replace(/[^\d.]+/g, '-')}`,
      type,
      value,
      unit,
      originalSpokenValue: rawValues,
      sourceText: segment.text,
      speaker: 'Doctor',
      needsReview: !hasExplicitUnit || outOfRange,
      reviewReason: outOfRange ? 'The value is outside the expected input range. Verify it.' : (!hasExplicitUnit ? 'The unit was not spoken explicitly. Please verify it.' : ''),
      unitMissing: !hasExplicitUnit,
    });
  };

  segments.forEach((rawSegment, index) => {
    const segment = { ...rawSegment, text: normalizeText(rawSegment?.text) };
    if (!segment.text || normalizeSpeaker(segment.speaker) !== 'Doctor') return;
    const text = segment.text;

    const bp = text.match(/\b(?:blood\s*pressure|bp)\s*(?:is|of|at|:)?\s*(\d{2,3})\s*(?:\/|over)\s*(\d{2,3})\s*(mm\s*hg|millimet(?:er|re)s?\s+of\s+mercury)?\b/i);
    if (bp) {
      const values = [Number(bp[1]), Number(bp[2])];
      add(segment, index, 'Blood pressure', `${bp[1]}/${bp[2]}`, bp[3] ? 'mmHg' : '', bp[0], Boolean(bp[3]), values);
    }

    const temp = text.match(/\b(?:temperature|temp)\s*(?:is|of|at|:)?\s*(\d{2}(?:\.\d{1,2})?)\s*(?:°\s*)?(celsius|fahrenheit|degrees?\s*c|degrees?\s*f|°c|°f|c|f)?\b/i)
      || text.match(/\b(\d{2}(?:\.\d{1,2})?)\s*(°\s*c|°\s*f|celsius|fahrenheit)\b/i);
    if (temp) {
      const number = Number(temp[1]);
      const rawUnit = String(temp[2] || '').toLowerCase();
      const explicit = Boolean(rawUnit);
      const unit = explicit ? (/f|fahrenheit/.test(rawUnit) ? '°F' : '°C') : '';
      add(segment, index, 'Temperature', String(temp[1]), unit, temp[0], explicit, [number]);
    }

    const pulse = text.match(/\b(?:pulse|heart\s*rate|hr)\s*(?:is|of|at|:)?\s*(\d{2,3})\s*(bpm|beats?\s+per\s+minute)?\b/i);
    if (pulse) {
      const number = Number(pulse[1]);
      add(segment, index, 'Pulse', pulse[1], pulse[2] ? 'bpm' : '', pulse[0], Boolean(pulse[2]), [number]);
    }

    const oxygen = text.match(/\b(?:oxygen\s*saturation|spo2|o2\s*sat(?:uration)?)\s*(?:is|of|at|:)?\s*(\d{2,3})\s*(%|percent)?\b/i);
    if (oxygen) {
      const number = Number(oxygen[1]);
      add(segment, index, 'Oxygen saturation', oxygen[1], oxygen[2] ? '%' : '', oxygen[0], Boolean(oxygen[2]), [number]);
    }
  });
  return measurements;
}

export function analyzeConsultation(segments = []) {
  const safeSegments = Array.isArray(segments) ? segments.slice(0, 500).map(segment => ({
    text: normalizeText(segment?.text).slice(0, 3000),
    speaker: normalizeSpeaker(segment?.speaker),
  })).filter(segment => segment.text) : [];
  const patientSegments = safeSegments.filter(segment => segment.speaker === 'Patient / other');
  const doctorSegments = safeSegments.filter(segment => segment.speaker === 'Doctor');
  const suggestions = [];

  for (const rule of ACTION_RULES) {
    const source = patientSegments.find(segment => rule.pattern.test(segment.text));
    if (source) {
      suggestions.push({
        key: rule.key,
        action: rule.action,
        reason: `Patient statement: “${source.text.slice(0, 260)}”`,
        trigger: source.text.slice(0, 260),
        status: 'Suggested',
        source: 'Clinical review prompt',
      });
    }
  }

  const completionPatterns = [
    { key: 'measure-temperature', pattern: /\b(?:temperature|temp)\b.{0,45}\b(?:checked|measured|recorded|taken)\b|\b(?:checked|measured|recorded|taken)\b.{0,45}\b(?:temperature|temp)\b/i },
    { key: 'assess-respiratory-status', pattern: /\b(?:respiratory|breathing|oxygen|spo2)\b.{0,60}\b(?:checked|assessed|examined|measured|recorded)\b|\b(?:checked|assessed|examined)\b.{0,60}\b(?:respiratory|breathing)\b/i },
    { key: 'assess-headache', pattern: /\b(?:headache|pain)\b.{0,60}\b(?:assessed|checked|reviewed|asked)\b|\b(?:assessed|checked|reviewed|asked)\b.{0,60}\b(?:headache|pain)\b/i },
    { key: 'assess-chest-pain', pattern: /\b(?:chest pain|chest)\b.{0,60}\b(?:assessed|checked|reviewed)\b|\b(?:assessed|checked|reviewed)\b.{0,60}\b(?:chest pain|chest)\b/i },
    { key: 'assess-cough', pattern: /\b(?:cough|respiratory symptoms)\b.{0,60}\b(?:assessed|checked|reviewed)\b|\b(?:assessed|checked|reviewed)\b.{0,60}\b(?:cough|respiratory symptoms)\b/i },
    { key: 'assess-dizziness', pattern: /\b(?:dizziness|lightheadedness)\b.{0,60}\b(?:assessed|checked|reviewed)\b|\b(?:assessed|checked|reviewed)\b.{0,60}\b(?:dizziness|lightheadedness)\b/i },
    { key: 'assess-vomiting', pattern: /\b(?:vomiting|nausea|hydration)\b.{0,60}\b(?:assessed|checked|reviewed)\b|\b(?:assessed|checked|reviewed)\b.{0,60}\b(?:vomiting|nausea|hydration)\b/i },
    { key: 'assess-abdominal-pain', pattern: /\b(?:abdominal|stomach)\b.{0,60}\b(?:pain|assessed|checked|reviewed)\b|\b(?:assessed|checked|reviewed)\b.{0,60}\b(?:abdominal|stomach)\b/i },
    { key: 'verify-allergies', pattern: /\b(?:allerg(?:y|ies)|allergic reaction)\b.{0,60}\b(?:verified|checked|reviewed|confirmed)\b|\b(?:verified|checked|reviewed|confirmed)\b.{0,60}\b(?:allerg(?:y|ies)|allergic reaction)\b/i },
  ];
  const completionCandidates = [];
  for (const doctorSegment of doctorSegments) {
    for (const rule of completionPatterns) {
      if (rule.pattern.test(doctorSegment.text) && !completionCandidates.some(item => item.key === rule.key)) {
        const matchingSuggestion = suggestions.find(item => item.key === rule.key);
        if (matchingSuggestion) {
          completionCandidates.push({
            key: rule.key,
            action: matchingSuggestion.action,
            evidence: doctorSegment.text.slice(0, 260),
            message: 'The doctor may have completed this action. Confirm before marking it complete.',
          });
        }
      }
    }
  }

  return {
    suggestions,
    completionCandidates,
    measurements: extractDoctorMeasurements(safeSegments),
    speakerRecognitionNote: 'Speaker labels are voice-match estimates. Review and correct them before approving clinical notes.',
  };
}

export function mergeAISuggestions(baseSuggestions, aiSuggestions, patientSegments) {
  const statements = patientSegments.map(segment => normalizeText(segment.text).toLowerCase());
  const merged = [...baseSuggestions];
  const seen = new Set(merged.map(item => item.action.toLowerCase()));
  for (const item of Array.isArray(aiSuggestions) ? aiSuggestions.slice(0, 8) : []) {
    const action = normalizeText(item?.action).slice(0, 160);
    const trigger = normalizeText(item?.trigger).slice(0, 260);
    if (!action || !trigger || !statements.some(statement => statement.includes(trigger.toLowerCase()))) continue;
    if (/\b(diagnos(?:e|is)|prescrib(?:e|ing)|medicat(?:ion|e)|drug order|place an order|treatment plan)\b/i.test(action)) continue;
    if (seen.has(action.toLowerCase())) continue;
    seen.add(action.toLowerCase());
    merged.push({
      key: `ai-${action.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 42)}`,
      action,
      reason: `Patient statement: “${trigger}”`,
      trigger,
      status: 'Suggested',
      source: 'AI suggestion — doctor review required',
    });
  }
  return merged;
}
