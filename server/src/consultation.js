const normalizeText = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const normalizeDigits = value => String(value ?? '').replace(/[۰-۹٠-٩]/g, digit => {
  const code = digit.charCodeAt(0);
  if (code >= 0x06F0 && code <= 0x06F9) return String(code - 0x06F0);
  if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
  return digit;
});
const normalizeSpeaker = value => {
  const speaker = String(value || '').toLowerCase();
  if (speaker === 'doctor') return 'Doctor';
  if (speaker === 'patient' || speaker === 'patient / other' || speaker === 'other') return 'Patient / other';
  return 'Uncertain';
};

// Rules intentionally cover English, common Roman Urdu spellings, and Urdu script.
// These are review prompts, not diagnostic rules.
const ACTION_RULES = [
  {
    key: 'measure-temperature', symptom: 'Fever', action: 'Measure body temperature', possibleInvestigations: ['Consider CBC or another fever work-up only when supported by the history and examination.'],
    pattern: /\b(fever|febrile|feeling hot|high temperature|temperature is high|bukhar|bukhaar|bukhar hai|tabiyat garam hai)\b|بخار/iu,
  },
  {
    key: 'assess-respiratory-status', symptom: 'Breathing difficulty', action: 'Assess respiratory status', possibleInvestigations: ['Consider oxygen saturation and targeted respiratory investigations if clinically indicated.'],
    pattern: /\b(difficulty breathing|shortness of breath|breathless|trouble breathing|cannot breathe|can't breathe|saans(?:\s+lenay|\s+lene)?\s+(?:mein\s+)?mushkil|saans phoolna|saans nahi aa rahi)\b|سانس\s*(?:لینے\s*میں\s*)?(?:دشواری|مشکل)|سانس\s*پھول/iu,
  },
  {
    key: 'assess-headache', symptom: 'Headache', action: 'Assess headache severity and relevant clinical history', possibleInvestigations: ['Consider neurological examination; further investigations depend on red flags and clinical assessment.'],
    pattern: /\b(headaches?|migraine|head hurts|sar dard|sir dard|sar mein dard|sir mein dard)\b|سر\s*درد/iu,
  },
  {
    key: 'assess-chest-pain', symptom: 'Chest pain', action: 'Assess chest pain characteristics and relevant history', possibleInvestigations: ['Consider ECG and urgent assessment when indicated by the clinical presentation.'],
    pattern: /\b(chest pain|pain in (?:my )?chest|tightness in (?:my )?chest|seene mein dard|seenay mein dard)\b|سینے\s*میں\s*درد/iu,
  },
  {
    key: 'assess-cough', symptom: 'Cough', action: 'Assess cough and associated respiratory symptoms', possibleInvestigations: ['Consider oxygen saturation or targeted respiratory tests if history and examination support them.'],
    pattern: /\b(cough(?:ing)?|khansi|khaansi|khansi ho rahi)\b|کھانسی/iu,
  },
  {
    key: 'assess-dizziness', symptom: 'Dizziness', action: 'Assess dizziness, onset, and associated symptoms',
    pattern: /\b(dizz(?:y|iness)|lightheaded|fainted|fainting|chakkar)\b|چکر/iu,
  },
  {
    key: 'assess-vomiting', symptom: 'Nausea or vomiting', action: 'Assess nausea, vomiting frequency, and hydration history', possibleInvestigations: ['Consider hydration/electrolyte assessment when clinically indicated.'],
    pattern: /\b(vomit(?:ing)?|throwing up|nausea|ulti|ultee|matli)\b|الٹی|قے|متلی/iu,
  },
  {
    key: 'assess-abdominal-pain', symptom: 'Abdominal / tummy pain', action: 'Assess abdominal pain location and characteristics', possibleInvestigations: ['Consider urinalysis or targeted blood tests only when supported by examination and history.'],
    pattern: /\b(abdominal pain|stomach aches?|stomach pain|tummy aches?|tummy pain|tummy hurts|belly pain|pait mein dard|pet mein dard|pait dard|pet dard|pait mein takleef|pet mein takleef|pait dukh(?:ta|ti)?|pet dukh(?:ta|ti)?|pait mein dard ho raha|pet mein dard ho raha)\b|پیٹ\s*میں\s*(?:درد|تکلیف)|پیٹ\s*درد/iu,
  },
  {
    key: 'assess-diarrhea', symptom: 'Diarrhoea', action: 'Assess stool frequency, hydration, and associated symptoms', possibleInvestigations: ['Consider electrolyte or stool assessment depending on duration, severity and clinical findings.'],
    pattern: /\b(diarrh?ea|loose motions?|dast)\b|دست|اسہال/iu,
  },
  {
    key: 'assess-sore-throat', symptom: 'Sore throat', action: 'Assess throat pain and swallowing symptoms',
    pattern: /\b(sore throat|throat pain|gala dard|galay mein dard)\b|گلے\s*میں\s*درد|گلا\s*درد/iu,
  },
  {
    key: 'assess-weakness', symptom: 'Weakness / fatigue', action: 'Assess weakness, fatigue, and onset',
    pattern: /\b(weakness|fatigue|tiredness|kamzori|thakan)\b|کمزوری|تھکن/iu,
  },
  {
    key: 'verify-allergies', symptom: 'Allergy', action: 'Verify the reported allergy and reaction details',
    pattern: /\b(allerg(?:y|ies|ic)|allergic reaction)\b|الرجی/iu,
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
    const sourceText = normalizeText(segment.text);
    if (measurements.some(item => item.type === type && item.value === value && item.sourceText === sourceText)) return;
    const outOfRange = isOutOfExpectedRange(type, numbers);
    const speaker = normalizeSpeaker(segment.speaker);
    const speakerNeedsReview = speaker !== 'Doctor';
    measurements.push({
      id: `m-${index}-${type.toLowerCase().replace(/\s+/g, '-')}-${String(value).replace(/[^\d.]+/g, '-')}`,
      type,
      value,
      unit,
      originalSpokenValue: rawValues,
      sourceText,
      speaker,
      needsReview: true,
      reviewed: false,
      reviewReason: outOfRange
        ? 'The value is outside the expected input range. Verify it against the recording.'
        : speakerNeedsReview
          ? `This segment was labelled ${speaker}. Verify that the measurement was spoken by the doctor.`
          : !hasExplicitUnit
            ? 'The unit was not spoken explicitly. Please verify it.'
            : 'Confirm that this is the value the doctor stated.',
      unitMissing: !hasExplicitUnit,
      speakerNeedsReview,
    });
  };

  segments.forEach((rawSegment, index) => {
    const text = normalizeDigits(normalizeText(rawSegment?.text));
    if (!text) return;
    // Only a Doctor or Uncertain segment can be a candidate for a doctor-
    // reported measurement. Patient speech must not be presented as a
    // measurement the clinician checked. Uncertain candidates stay visible
    // but are explicitly flagged for speaker verification.
    if (normalizeSpeaker(rawSegment?.speaker) === 'Patient / other') return;
    const segment = { ...rawSegment, text };

    const bp = text.match(/(?:\b(?:blood\s*pressure|bp)\b|بلڈ\s*پریشر)\s*(?:is|of|at|:|hai|ہے)?\s*(\d{2,3})\s*(?:\/|over|by|بٹا)\s*(\d{2,3})\s*(mm\s*hg|millimet(?:er|re)s?\s+of\s+mercury)?/iu);
    if (bp) {
      const values = [Number(bp[1]), Number(bp[2])];
      add(segment, index, 'Blood pressure', `${bp[1]}/${bp[2]}`, bp[3] ? 'mmHg' : '', bp[0], Boolean(bp[3]), values);
    }

    const temp = text.match(/(?:\b(?:body\s*)?(?:temperature|temp)\b|\b(?:darja(?:h)?(?:\s+e)?\s+hararat|hararat)\b|درجہ\s*حرارت|حرارت)\s*(?:is|of|at|:|hai|hay|ہے|تھا|تھی)?\s*(\d{2}(?:\.\d{1,2})?)\s*(?:°\s*)?(celsius|centigrade|fahrenheit|degrees?\s*c|degrees?\s*f|°c|°f|c|f)?/iu)
      || text.match(/(\d{2}(?:\.\d{1,2})?)\s*(°\s*c|°\s*f|celsius|centigrade|fahrenheit|degrees?\s*c|degrees?\s*f)/iu);
    if (temp) {
      const number = Number(temp[1]);
      const rawUnit = String(temp[2] || '').toLowerCase();
      const explicit = Boolean(rawUnit);
      const unit = explicit ? (/f|fahrenheit/.test(rawUnit) ? '°F' : '°C') : '';
      add(segment, index, 'Temperature', String(temp[1]), unit, temp[0], explicit, [number]);
    }

    const pulse = text.match(/(?:\b(?:pulse|heart\s*rate|hr|nabz)\b|نبض)\s*(?:is|of|at|:|hai|ہے)?\s*(\d{2,3})\s*(bpm|beats?\s+per\s+minute)?/iu);
    if (pulse) {
      add(segment, index, 'Pulse', pulse[1], pulse[2] ? 'bpm' : '', pulse[0], Boolean(pulse[2]), [Number(pulse[1])]);
    }

    const oxygen = text.match(/(?:\b(?:oxygen\s*saturation|spo2|o2\s*sat(?:uration)?)\b|آکسیجن\s*سیچوریشن)\s*(?:is|of|at|:|hai|ہے)?\s*(\d{2,3})\s*(%|percent)?/iu);
    if (oxygen) {
      add(segment, index, 'Oxygen saturation', oxygen[1], oxygen[2] ? '%' : '', oxygen[0], Boolean(oxygen[2]), [Number(oxygen[1])]);
    }
  });
  return measurements;
}

export function analyzeConsultation(segments = []) {
  const safeSegments = Array.isArray(segments) ? segments.slice(0, 500).map(segment => ({
    text: normalizeText(segment?.text).slice(0, 3000),
    speaker: normalizeSpeaker(segment?.speaker),
    start: Number.isFinite(Number(segment?.start)) ? Number(segment.start) : null,
    end: Number.isFinite(Number(segment?.end)) ? Number(segment.end) : null,
  })).filter(segment => segment.text) : [];
  const patientSegments = safeSegments.filter(segment => segment.speaker === 'Patient / other');
  // Short utterances often cannot be speaker-matched reliably. Keep possible
  // symptoms from Uncertain segments visible, but explicitly require review.
  const symptomCandidates = safeSegments.filter(segment => segment.speaker !== 'Doctor');
  // A symptom phrase can be split at a five-second clip boundary. Also inspect
  // adjacent, nearly-contiguous non-doctor segments as one phrase.
  for (let index = 0; index < safeSegments.length - 1; index += 1) {
    const first = safeSegments[index];
    const second = safeSegments[index + 1];
    if (first.speaker === 'Doctor' || second.speaker === 'Doctor') continue;
    const gap = first.end != null && second.start != null ? second.start - first.end : 0;
    if (gap <= 2.0 && gap >= -0.5) {
      symptomCandidates.push({
        text: `${first.text} ${second.text}`.slice(0, 3000),
        speaker: first.speaker === second.speaker ? first.speaker : 'Uncertain',
        start: first.start,
        end: second.end,
      });
    }
  }
  const doctorSegments = safeSegments.filter(segment => segment.speaker === 'Doctor');
  const suggestions = [];
  const symptoms = [];
  const seenSymptoms = new Set();

  for (const rule of ACTION_RULES) {
    const matches = symptomCandidates.filter(segment => rule.pattern.test(segment.text));
    if (!matches.length) continue;
    const source = matches[0];
    const uncertainSpeaker = source.speaker === 'Uncertain';
    const symptomId = `${rule.key}-${symptoms.length}`;
    symptoms.push({
      id: symptomId,
      key: rule.key,
      symptom: rule.symptom,
      sourceText: source.text.slice(0, 300),
      speaker: source.speaker,
      needsSpeakerReview: uncertainSpeaker,
      status: 'Needs confirmation',
    });
    if (!seenSymptoms.has(rule.key)) {
      seenSymptoms.add(rule.key);
      suggestions.push({
        key: rule.key,
        symptom: rule.symptom,
        action: rule.action,
        possibleInvestigations: rule.possibleInvestigations || [],
        reason: `${source.speaker === 'Uncertain' ? 'Uncertain-speaker statement (verify speaker)' : 'Patient statement'}: “${source.text.slice(0, 260)}”`,
        trigger: source.text.slice(0, 260),
        status: 'Suggested',
        source: 'Multilingual clinical review prompt',
        needsSpeakerReview: uncertainSpeaker,
      });
    }
  }

  const completionPatterns = [
    { key: 'measure-temperature', pattern: /(?:\b(?:temperature|temp|darja\s+e?\s*hararat)\b|درجہ\s*حرارت).{0,70}(?:\b(?:checked|measured|recorded|taken|check|kar\s+li|liya)\b|چیک\s*کر\s*لی|ناپ\s*لی)|(?:\b(?:checked|measured|recorded|taken)\b|چیک\s*کر\s*لی).{0,70}(?:\b(?:temperature|temp)\b|درجہ\s*حرارت)/iu },
    { key: 'assess-respiratory-status', pattern: /(?:\b(?:respiratory|breathing|oxygen|spo2)\b|سانس|آکسیجن).{0,70}(?:\b(?:checked|assessed|examined|measured|recorded)\b|چیک\s*کیا|دیکھا)|(?:\b(?:checked|assessed|examined)\b).{0,70}(?:\b(?:respiratory|breathing)\b|سانس)/iu },
    { key: 'assess-abdominal-pain', pattern: /(?:\b(?:abdominal|stomach|tummy|pait|pet)\b|پیٹ).{0,70}(?:\b(?:assessed|checked|reviewed|asked|examined)\b|دیکھا|پوچھا)|(?:\b(?:assessed|checked|reviewed|asked)\b).{0,70}(?:\b(?:abdominal|stomach|tummy)\b|پیٹ)/iu },
    { key: 'assess-headache', pattern: /(?:\b(?:headache|pain|sar dard|sir dard)\b|سر\s*درد).{0,70}(?:\b(?:assessed|checked|reviewed|asked)\b|پوچھا|دیکھا)|(?:\b(?:assessed|checked|reviewed|asked)\b).{0,70}(?:\b(?:headache|pain)\b|سر\s*درد)/iu },
    { key: 'verify-allergies', pattern: /(?:\b(?:allerg(?:y|ies)|allergic reaction)\b|الرجی).{0,70}(?:\b(?:verified|checked|reviewed|confirmed)\b|چیک\s*کی|تصدیق)|(?:\b(?:verified|checked|reviewed|confirmed)\b).{0,70}(?:\b(?:allerg(?:y|ies))\b|الرجی)/iu },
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
    symptoms,
    suggestions,
    completionCandidates,
    // Keep measurements from Uncertain segments too, so a short doctor reading
    // is not silently lost. The UI flags every value for explicit verification.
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
    if (/\b(diagnos(?:e|is)|prescrib(?:e|ing)|medicat(?:ion|e)|drug order|place an order|treatment plan)\b/i.test(action) || /\b(?:order|request|submit)\s+(?:a\s+)?(?:test|lab|investigation|cbc)\b/i.test(action)) continue;
    if (seen.has(action.toLowerCase())) continue;
    seen.add(action.toLowerCase());
    merged.push({
      key: `ai-${action.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 42)}`,
      action,
      reason: `Patient statement: “${trigger}”`,
      trigger,
      status: 'Suggested',
      possibleInvestigations: [],
      source: 'AI suggestion — doctor review required',
    });
  }
  return merged;
}
