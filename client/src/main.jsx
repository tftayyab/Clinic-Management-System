import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import {
  LayoutDashboard, Users, CalendarDays, Brain, Activity, Bell, FlaskConical,
  Menu, LogOut, Plus, Search, Mic, CheckCircle, TrendingUp, HeartPulse,
  ChevronRight, ShieldCheck, AlertCircle, ClipboardList, X, Check, UserRound,
  LoaderCircle, FileImage, UploadCloud, Sparkles, FileText,
} from 'lucide-react';
import './style.css';

const readStoredUser = () => {
  try { return JSON.parse(localStorage.getItem('user') || 'null'); }
  catch { return null; }
};

const api = axios.create({ baseURL: '/api', timeout: 30000 });
api.interceptors.request.use(config => {
  const saved = localStorage.getItem('token');
  config.headers = config.headers || {};
  if (saved) config.headers['X-CarePilot-Token'] = saved;
  else delete config.headers['X-CarePilot-Token'];
  return config;
});

async function speechRequest(url, options = {}) {
  const headers = new Headers(options.headers || {});
  const token = localStorage.getItem('token');
  if (token) headers.set('X-CarePilot-Token', token);
  const response = await fetch(url, { ...options, headers });
  const contentType = response.headers.get('content-type') || '';
  const body = contentType.includes('application/json')
    ? await response.json().catch(() => ({}))
    : { detail: await response.text().catch(() => '') };
  if (!response.ok) {
    throw new Error(body.detail || body.error || `Speech service returned ${response.status}`);
  }
  return body;
}

function mimeExtension(mimeType = '') {
  if (mimeType.includes('mp4')) return 'm4a';
  if (mimeType.includes('ogg')) return 'ogg';
  if (mimeType.includes('wav')) return 'wav';
  if (mimeType.includes('mpeg')) return 'mp3';
  return 'webm';
}

function createAudioRecorder(stream) {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
  const supported = candidates.find(type => window.MediaRecorder?.isTypeSupported?.(type));
  return new MediaRecorder(stream, supported ? { mimeType: supported } : undefined);
}

// Live waveform reads the real microphone MediaStream; it is not a decorative animation.
function LiveAudioWaveform({ stream, active }) {
  const canvasRef = useRef(null);
  const [signalDetected, setSignalDetected] = useState(false);
  const [visualizerError, setVisualizerError] = useState('');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const context2d = canvas.getContext('2d');
    if (!context2d) {
      setVisualizerError('Canvas waveform is unavailable in this browser.');
      return undefined;
    }
    let audioContext;
    let source;
    let analyser;
    let frame = 0;
    let lastSignalUpdate = 0;
    let disposed = false;

    const drawIdle = () => {
      const ratio = window.devicePixelRatio || 1;
      const width = Math.max(320, canvas.clientWidth || 320);
      const height = 76;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context2d.setTransform(ratio, 0, 0, ratio, 0, 0);
      context2d.clearRect(0, 0, width, height);
      context2d.strokeStyle = '#d7e5e2';
      context2d.lineWidth = 2;
      context2d.beginPath();
      context2d.moveTo(0, height / 2);
      context2d.lineTo(width, height / 2);
      context2d.stroke();
    };

    if (!active || !stream) {
      drawIdle();
      setSignalDetected(false);
      setVisualizerError('');
      return undefined;
    }

    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) {
      drawIdle();
      setVisualizerError('This browser does not support a live waveform; microphone recording can still work.');
      return undefined;
    }

    try {
      audioContext = new AudioContextCtor();
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.78;
      source = audioContext.createMediaStreamSource(stream);
      source.connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);

      const draw = timestamp => {
        if (disposed) return;
        const ratio = window.devicePixelRatio || 1;
        const width = Math.max(320, canvas.clientWidth || 320);
        const height = 76;
        if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
          canvas.width = Math.round(width * ratio);
          canvas.height = Math.round(height * ratio);
        }
        context2d.setTransform(ratio, 0, 0, ratio, 0, 0);
        context2d.clearRect(0, 0, width, height);
        analyser.getByteTimeDomainData(samples);
        let energy = 0;
        context2d.beginPath();
        for (let index = 0; index < samples.length; index += 1) {
          const value = (samples[index] - 128) / 128;
          energy += value * value;
          const x = (index / (samples.length - 1)) * width;
          const y = (height / 2) + value * (height * 0.40);
          if (index === 0) context2d.moveTo(x, y);
          else context2d.lineTo(x, y);
        }
        context2d.strokeStyle = '#159b80';
        context2d.lineWidth = 2;
        context2d.lineJoin = 'round';
        context2d.stroke();
        const rms = Math.sqrt(energy / samples.length);
        if (timestamp - lastSignalUpdate > 250) {
          setSignalDetected(rms > 0.012);
          lastSignalUpdate = timestamp;
        }
        frame = window.requestAnimationFrame(draw);
      };

      const startDrawing = () => {
        if (!disposed) frame = window.requestAnimationFrame(draw);
      };
      if (audioContext.state === 'suspended') {
        audioContext.resume().then(startDrawing).catch(() => {
          setVisualizerError('The browser paused the waveform analyser. Recording may still be active.');
        });
      } else {
        startDrawing();
      }
      setVisualizerError('');
    } catch (error) {
      drawIdle();
      setVisualizerError(`Waveform unavailable: ${error.message || 'audio analyser could not start'}`);
    }

    return () => {
      disposed = true;
      if (frame) window.cancelAnimationFrame(frame);
      try { source?.disconnect(); } catch { /* already disconnected */ }
      try { analyser?.disconnect(); } catch { /* not connected to output */ }
      if (audioContext && audioContext.state !== 'closed') audioContext.close().catch(() => {});
    };
  }, [stream, active]);

  return <div className={`live-waveform ${active ? 'is-active' : ''}`}>
    <div className="waveform-heading">
      <span className={`waveform-indicator ${active ? 'is-active' : ''}`} />
      <b>LIVE MICROPHONE SIGNAL</b>
      <span className={`waveform-signal ${signalDetected ? 'signal-on' : ''}`}>
        {active ? (signalDetected ? 'Audio signal detected' : 'Mic connected · waiting for speech') : 'Microphone off'}
      </span>
    </div>
    <canvas ref={canvasRef} className="waveform-canvas" aria-label="Live microphone waveform" />
    <div className="waveform-footer">
      <span>{visualizerError || (active ? 'This line shows the actual incoming microphone signal.' : 'Start recording to see live audio input.')}</span>
      <span>Text updates after each finalized 8-second clip</span>
    </div>
  </div>;
}


function App() {
  const [token, setToken] = useState(localStorage.getItem('token') || '');
  const [user, setUser] = useState(readStoredUser());
  const [data, setData] = useState({ patients: [], appointments: [], notes: [], labs: [], followups: [], transactions: [] });
  const [tab, setTab] = useState('Dashboard');
  const [mobile, setMobile] = useState(false);
  const [busy, setBusy] = useState(false);
  const [aiTask, setAiTask] = useState('');
  const [ai, setAi] = useState('');
  const [aiError, setAiError] = useState('');
  const [transcript, setTranscript] = useState('');
  const [segments, setSegments] = useState([]);
  const [selected, setSelected] = useState(null);
  const [login, setLogin] = useState({ email: 'doctor@carepilot.demo', password: 'CarePilot123!' });
  const [registeringDoctor, setRegisteringDoctor] = useState(false);
  const [doctorSignup, setDoctorSignup] = useState({ name: '', email: '', password: '', clinicName: '', hospitalName: '', specialty: '' });
  const [signupError, setSignupError] = useState('');
  const [query, setQuery] = useState('');

  const [recording, setRecording] = useState(false);
  const [microphoneStream, setMicrophoneStream] = useState(null);
  const [startingRecording, setStartingRecording] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [hasUnfinalizedAudio, setHasUnfinalizedAudio] = useState(false);
  const [speechStatus, setSpeechStatus] = useState('Ready to record');
  const [speechError, setSpeechError] = useState('');
  const [consultationStatus, setConsultationStatus] = useState('No active consultation');
  const [patientConsent, setPatientConsent] = useState(false);
  const [voiceConsent, setVoiceConsent] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [voiceAvailable, setVoiceAvailable] = useState(false);
  const [voiceEnrolled, setVoiceEnrolled] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('Checking speaker-recognition service…');
  const [actions, setActions] = useState([]);
  const [symptoms, setSymptoms] = useState([]);
  const [transcriptionLanguage, setTranscriptionLanguage] = useState('mixed');
  const [reviewReady, setReviewReady] = useState(false);
  const [clinicalReviewConfirmed, setClinicalReviewConfirmed] = useState(false);
  const [recordedConsultation, setRecordedConsultation] = useState(false);
  const [noSymptomsReviewed, setNoSymptomsReviewed] = useState(false);
  const [noMeasurementsReviewed, setNoMeasurementsReviewed] = useState(false);
  const [completionCandidates, setCompletionCandidates] = useState([]);
  const [measurements, setMeasurements] = useState([]);
  const [analysisSource, setAnalysisSource] = useState('');

  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const clipQueueRef = useRef(Promise.resolve());
  const clipSequenceRef = useRef(0);
  const sessionStartedAtRef = useRef(0);
  const stopRequestedRef = useRef(false);
  const discardAudioOnStopRef = useRef(false);
  const failedClipsRef = useRef([]);
  const sessionGenerationRef = useRef(0);
  const activeSessionTokenRef = useRef('');
  const latestAnalysisRef = useRef(null);
  const pendingFinalResultRef = useRef(null);
  const latestTranscriptRef = useRef('');
  const latestSegmentsRef = useRef([]);
  const transcriptEditedRef = useRef(false);
  const handledCompletionRef = useRef(new Set());
  const aiAnalysisInFlightRef = useRef(false);
  const enrollmentStreamRef = useRef(null);
  const enrollmentRecorderRef = useRef(null);
  const enrollmentTimerRef = useRef(null);

  function selectPatient(patient) {
    if (recording || startingRecording || finalizing || enrolling || hasUnfinalizedAudio || busy) {
      setSpeechError('Stop recording and wait for the consultation review to finish before changing patients.');
      return;
    }
    sessionGenerationRef.current += 1;
    activeSessionTokenRef.current = '';
    setSelected(patient);
    setPatientConsent(false);
    setTranscript('');
    setSegments([]);
    setActions([]);
    setSymptoms([]);
    setReviewReady(false);
    setClinicalReviewConfirmed(false);
    setRecordedConsultation(false);
    setNoSymptomsReviewed(false);
    setNoMeasurementsReviewed(false);
    pendingFinalResultRef.current = null;
    setCompletionCandidates([]);
    handledCompletionRef.current.clear();
    setMeasurements([]);
    setAnalysisSource('');
    setAi('');
    setAiError('');
    setSpeechError('');
    setSpeechStatus('Ready to record');
    setConsultationStatus('No active consultation');
    latestTranscriptRef.current = '';
    latestSegmentsRef.current = [];
    transcriptEditedRef.current = false;
    failedClipsRef.current = [];
    clipQueueRef.current = Promise.resolve();
    latestAnalysisRef.current = null;
    setHasUnfinalizedAudio(false);
  }

  async function load() {
    const requestToken = localStorage.getItem('token') || '';
    if (!requestToken) return;
    try {
      const response = await api.get('/bootstrap');
      if (localStorage.getItem('token') !== requestToken) return;
      setData(response.data);
      if (response.data.user) setUser(current => current || response.data.user);
    } catch (error) {
      if (localStorage.getItem('token') !== requestToken) return;
      if (error.response?.status === 401) logout();
      else console.error('Could not load clinic data. Check the API service and retry.', error.response?.status || error.message);
    }
  }

  async function loadVoiceStatus() {
    const requestToken = localStorage.getItem('token') || '';
    if (!requestToken) return;
    try {
      const result = await speechRequest('/api/speech/api/voice/status');
      if (localStorage.getItem('token') !== requestToken) return;
      setVoiceAvailable(Boolean(result.available));
      setVoiceEnrolled(Boolean(result.enrolled));
      setVoiceStatus(result.explanation || 'Speaker-recognition status received.');
    } catch (error) {
      if (localStorage.getItem('token') !== requestToken) return;
      setVoiceAvailable(false);
      setVoiceEnrolled(false);
      setVoiceStatus(error.message || 'Voice recognition status is unavailable.');
    }
  }

  useEffect(() => { load(); }, [token]);
  useEffect(() => { if (token && user?.role === 'doctor') loadVoiceStatus(); }, [token, user?.role]);

  async function signIn(event) {
    event.preventDefault();
    try {
      const response = await api.post('/auth/login', login);
      localStorage.setItem('token', response.data.token);
      localStorage.setItem('user', JSON.stringify(response.data.user));
      api.defaults.headers.common['X-CarePilot-Token'] = response.data.token;
      setToken(response.data.token);
      setUser(response.data.user);
    } catch (error) {
      alert(error.response?.data?.error || 'Login failed. Check the demo credentials.');
    }
  }

  async function registerDoctor(event) {
    event.preventDefault();
    setSignupError('');
    try {
      const response = await api.post('/auth/register-doctor', doctorSignup);
      localStorage.setItem('token', response.data.token);
      localStorage.setItem('user', JSON.stringify(response.data.user));
      api.defaults.headers.common['X-CarePilot-Token'] = response.data.token;
      setToken(response.data.token);
      setUser(response.data.user);
    } catch (error) {
      setSignupError(error.response?.data?.error || 'Could not create the doctor workspace.');
    }
  }

  function logout() {
    sessionGenerationRef.current += 1;
    activeSessionTokenRef.current = '';
    stopRequestedRef.current = true;
    discardAudioOnStopRef.current = true;
    clearTimeout(timerRef.current);
    timerRef.current = null;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
    clearTimeout(enrollmentTimerRef.current);
    enrollmentTimerRef.current = null;
    if (enrollmentRecorderRef.current && enrollmentRecorderRef.current.state !== 'inactive') enrollmentRecorderRef.current.stop();
    streamRef.current?.getTracks().forEach(track => track.stop());
    setMicrophoneStream(null);
    enrollmentStreamRef.current?.getTracks().forEach(track => track.stop());
    failedClipsRef.current = [];
    clipQueueRef.current = Promise.resolve();
    setHasUnfinalizedAudio(false);
    setData({ patients: [], appointments: [], notes: [], labs: [], followups: [], transactions: [] });
    setVoiceAvailable(false);
    setVoiceEnrolled(false);
    setVoiceStatus('Sign in to check doctor voice recognition.');
    setSelected(null);
    setPatientConsent(false);
    setVoiceConsent(false);
    setTranscript('');
    setSegments([]);
    setActions([]);
    setSymptoms([]);
    setReviewReady(false);
    setClinicalReviewConfirmed(false);
    setRecordedConsultation(false);
    setNoSymptomsReviewed(false);
    setNoMeasurementsReviewed(false);
    pendingFinalResultRef.current = null;
    setCompletionCandidates([]);
    setMeasurements([]);
    setAnalysisSource('');
    setAi('');
    setAiError('');
    latestTranscriptRef.current = '';
    latestSegmentsRef.current = [];
    latestAnalysisRef.current = null;
    setRecording(false);
    setStartingRecording(false);
    setFinalizing(false);
    setEnrolling(false);
    setBusy(false);
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    delete api.defaults.headers.common['X-CarePilot-Token'];
    setToken('');
    setUser(null);
  }

  async function runAI(task, text = transcript, patient = selected) {
    const expectedGeneration = sessionGenerationRef.current;
    const expectedToken = localStorage.getItem('token') || '';
    const patientSnapshot = patient ? { ...patient } : null;
    const taskLabels = {
      history: 'Reviewing the patient chart and previous visits…',
      recommend: 'Comparing the consultation with possible investigations…',
      scribe: 'Drafting the structured clinical note…',
      forecast: 'Analysing clinic activity and demand patterns…',
    };
    setBusy(true);
    setAiTask(taskLabels[task] || 'CarePilot AI is working…');
    setAi('');
    setAiError('');
    try {
      const response = await api.post(`/ai/${task}`, {
        text: String(text || ''),
        patient: patientSnapshot,
        patientId: patientSnapshot?.id || '',
      }, { timeout: 150000 });
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
      setAi(response.data.result || 'No response was returned.');
      if (response.data.fallback) setAiError('The local rules/records summary was used because the language model was unavailable. The result is still a draft for clinician review.');
    } catch (error) {
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
      setAiError(error.response?.data?.error || error.response?.data?.detail || error.message || 'AI request failed.');
    } finally {
      if (expectedGeneration === sessionGenerationRef.current) {
        setBusy(false);
        setAiTask('');
      }
    }
  }

  function mergeAnalysis(result) {
    if (!result) return;
    latestAnalysisRef.current = result;
    setAnalysisSource(result.source || '');
    setActions(previous => {
      const oldByKey = new Map(previous.map(item => [item.key, item]));
      return (result.suggestions || []).map(item => {
        const old = oldByKey.get(item.key);
        return { ...item, status: old?.status || item.status || 'Suggested' };
      });
    });
    setSymptoms(previous => {
      const oldById = new Map(previous.map(item => [item.id, item]));
      return (result.symptoms || []).map(item => {
        const old = oldById.get(item.id);
        return { ...item, status: old?.status || item.status || 'Needs confirmation' };
      });
    });
    setMeasurements(previous => {
      const oldById = new Map(previous.map(item => [item.id, item]));
      return (result.measurements || []).map(item => {
        const old = oldById.get(item.id);
        return old ? { ...item, value: old.value, unit: old.unit, needsReview: old.needsReview, reviewed: old.reviewed, reviewReason: old.reviewReason || item.reviewReason } : item;
      });
    });
    setCompletionCandidates((result.completionCandidates || []).filter(item => !handledCompletionRef.current.has(item.key)));
  }

  async function refreshConsultationAnalysis(sourceSegments, useAI = false, expectedGeneration = sessionGenerationRef.current, expectedToken = localStorage.getItem('token') || '') {
    if (!expectedToken || expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return null;
    if (!Array.isArray(sourceSegments) || sourceSegments.length === 0) return null;
    try {
      const response = await api.post('/consultation/analyze', { segments: sourceSegments, useAI });
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return null;
      mergeAnalysis(response.data);
      return response.data;
    } catch (error) {
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return null;
      setSpeechError(error.response?.data?.error || error.message || 'Could not update the clinical review suggestions.');
      return null;
    }
  }

  function openClinicalReview(finalResult, expectedGeneration, expectedToken) {
    if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
    pendingFinalResultRef.current = finalResult;
    setReviewReady(true);
    setClinicalReviewConfirmed(false);
    setNoSymptomsReviewed(false);
    setNoMeasurementsReviewed(false);
    setConsultationStatus('Recording stopped. Please confirm the symptoms and measurements CarePilot heard before generating the clinical note.');
    setSpeechStatus('Transcription complete · waiting for doctor confirmation');
    if (!String(finalResult?.text || '').trim()) {
      setSpeechError('No speech was transcribed. Check the transcript and microphone input before continuing.');
    }
  }

  function queueAudioClip(blob, offsetSeconds, clipId, expectedGeneration, expectedToken) {
    const processClip = async () => {
      if (expectedGeneration !== sessionGenerationRef.current || !expectedToken || localStorage.getItem('token') !== expectedToken) return { ok: false, cancelled: true };
      if (!blob || blob.size === 0) return { ok: true, empty: true };
      try {
        setSpeechStatus(`Uploading audio clip ${clipId + 1} (${Math.max(1, Math.round(blob.size / 1024))} KB)…`);
        const form = new FormData();
        const mimeType = blob.type || 'audio/webm';
        form.append('audio', blob, `carepilot-clip-${clipId}.${mimeExtension(mimeType)}`);
        form.append('final', 'true');
        form.append('language', transcriptionLanguage);
        setSpeechStatus(`Transcribing audio clip ${clipId + 1} in ${transcriptionLanguage === 'ur' ? 'Urdu only' : transcriptionLanguage === 'en' ? 'English only' : 'mixed Urdu + English recognition'} mode…`);
        const result = await speechRequest('/api/speech/api/transcribe', { method: 'POST', body: form });
        if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return { ok: false, cancelled: true };
        let clipSegments = (Array.isArray(result.segments) ? result.segments : []).map((segment, index) => ({
          ...segment,
          id: `clip-${clipId}-${segment.id || index}`,
          start: Number(offsetSeconds) + Number(segment.start || 0),
          end: Number(offsetSeconds) + Number(segment.end || 0),
        }));
        // Whisper may return Urdu script for Urdu clauses. Convert only those clauses
        // to Roman Urdu; preserve English words and keep the source recognition for review.
        if (transcriptionLanguage === 'mixed' && clipSegments.some(item => /[\u0600-\u06ff]/u.test(item.text || ''))) {
          try {
            setSpeechStatus(`Converting Urdu clauses to Roman Urdu for clip ${clipId + 1}…`);
            const sourceSegments = clipSegments.map(item => ({ id: item.id, text: item.text || '' }));
            const romanized = await api.post('/ai/romanize', { segments: sourceSegments }, { timeout: 90000 });
            if (romanized.data?.converted && Array.isArray(romanized.data.segments)) {
              const convertedById = new Map(romanized.data.segments.map(item => [String(item.id), String(item.text || '')]));
              clipSegments = clipSegments.map(item => {
                const convertedText = convertedById.get(String(item.id));
                return convertedText && convertedText !== item.text
                  ? { ...item, originalText: item.text, text: convertedText, transliteration: 'Roman Urdu' }
                  : item;
              });
            } else if (romanized.data?.note) {
              setSpeechError(romanized.data.note);
            }
          } catch (conversionError) {
            setSpeechError(`Urdu was transcribed but Roman Urdu conversion failed: ${conversionError.response?.data?.error || conversionError.message}. Original Urdu text is preserved below for editing.`);
          }
        }
        const combined = [...latestSegmentsRef.current, ...clipSegments]
          .sort((a, b) => Number(a.start || 0) - Number(b.start || 0));
        latestSegmentsRef.current = combined;
        latestTranscriptRef.current = combined.map(segment => segment.text).filter(Boolean).join(' ');
        transcriptEditedRef.current = false;
        setSegments(combined);
        setTranscript(latestTranscriptRef.current);
        if (failedClipsRef.current.length === 0) {
          setSpeechError('');
          setSpeechStatus(result.text ? `Transcript updated from clip ${clipId + 1} · ${Math.round(result.duration_seconds || 0)} sec processed` : `Clip ${clipId + 1} processed; no speech detected in this clip.`);
        } else {
          setSpeechStatus(`${failedClipsRef.current.length} audio clip(s) still need retry`);
        }
        if (!result.speaker_recognition_available) {
          setVoiceAvailable(false);
          setVoiceStatus(result.speaker_note || 'Voice recognition is unavailable; speakers will be Uncertain.');
        }
        if (combined.length) {
          // Fast, deterministic clinical prompts update after every finalized clip.
          await refreshConsultationAnalysis(combined, false, expectedGeneration, expectedToken);
          // Run the language-model enhancement less frequently, and only when
          // the diarizer has identified patient speech. This avoids sending
          // every eight-second clip to Ollama and keeps the capture queue moving.
          const hasPatientSpeech = combined.some(segment => segment.speaker === 'Patient / other');
          if (hasPatientSpeech && (clipId + 1) % 3 === 0 && !aiAnalysisInFlightRef.current) {
            aiAnalysisInFlightRef.current = true;
            setAiTask('AI is reviewing the latest symptoms and possible clinical actions…');
            refreshConsultationAnalysis(combined, true, expectedGeneration, expectedToken)
              .finally(() => { aiAnalysisInFlightRef.current = false; setAiTask(''); });
          }
        }
        return { ok: true, result };
      } catch (error) {
        if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return { ok: false, cancelled: true };
        failedClipsRef.current.push({ blob, offsetSeconds, clipId, expectedGeneration, expectedToken });
        setHasUnfinalizedAudio(true);
        setSpeechError(error.message || 'An audio segment could not be transcribed. It has been retained in memory for retry.');
        setSpeechStatus(`Transcription failed for audio clip ${clipId + 1} · retry required`);
        return { ok: false };
      }
    };

    const task = clipQueueRef.current.then(processClip, processClip);
    clipQueueRef.current = task;
    return task;
  }

  function finishConsultationAfterAudio(expectedGeneration, expectedToken) {
    setFinalizing(true);
    setRecording(false);
    setPatientConsent(false);
    setSpeechStatus('Finalizing the last audio clip and completing transcription…');
    setConsultationStatus('The final audio clip and all earlier clips are being processed.');
    (async () => {
      await clipQueueRef.current;
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
      if (failedClipsRef.current.length > 0) {
        setHasUnfinalizedAudio(true);
        setSpeechStatus('Some audio clips need retry');
        setConsultationStatus(`${failedClipsRef.current.length} audio clip(s) could not be transcribed. Retry them before generating clinical notes.`);
        return;
      }
      setHasUnfinalizedAudio(false);
      const finalSegments = latestSegmentsRef.current;
      const finalAnalysis = finalSegments.length
        ? await refreshConsultationAnalysis(finalSegments, true, expectedGeneration, expectedToken)
        : null;
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
      openClinicalReview({
        text: latestTranscriptRef.current,
        segments: finalSegments,
        analysis: finalAnalysis || latestAnalysisRef.current,
      }, expectedGeneration, expectedToken);
    })().finally(() => { if (expectedGeneration === sessionGenerationRef.current) setFinalizing(false); });
  }

  function startRecorderSegment(stream) {
    const recorder = createAudioRecorder(stream);
    const clipChunks = [];
    const clipStartedAt = Date.now();
    const clipId = clipSequenceRef.current++;
    const expectedGeneration = sessionGenerationRef.current;
    const expectedToken = activeSessionTokenRef.current;
    recorderRef.current = recorder;
    recorder.ondataavailable = event => {
      if (event.data?.size) clipChunks.push(event.data);
    };
    recorder.onerror = event => {
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
      setSpeechError(event.error?.message || 'Microphone recording failed. The current audio clip will be finalized where possible.');
      setSpeechStatus('Recording error · finalizing current audio');
      stopRequestedRef.current = true;
      if (recorder.state !== 'inactive') {
        try { recorder.stop(); } catch { /* onstop or the browser error event will finish this clip */ }
      }
    };
    recorder.onstop = () => {
      if (recorderRef.current === recorder) recorderRef.current = null;
      if (discardAudioOnStopRef.current || !expectedToken || expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
      clearTimeout(timerRef.current);
      timerRef.current = null;
      const mimeType = recorder.mimeType || clipChunks.find(chunk => chunk.type)?.type || 'audio/webm';
      const blob = new Blob(clipChunks, { type: mimeType });
      const offsetSeconds = Math.max(0, (clipStartedAt - sessionStartedAtRef.current) / 1000);
      if (blob.size > 0) queueAudioClip(blob, offsetSeconds, clipId, expectedGeneration, expectedToken);
      if (stopRequestedRef.current) {
        const streamToStop = streamRef.current;
        streamToStop?.getTracks().forEach(track => track.stop());
        streamRef.current = null;
        setMicrophoneStream(null);
        finishConsultationAfterAudio(expectedGeneration, expectedToken);
        stopRequestedRef.current = false;
      } else {
        // Each short clip is finalized by MediaRecorder before upload. This avoids
        // sending an unfinished WebM/MP4 container while the microphone is active.
        try {
          startRecorderSegment(stream);
        } catch (error) {
          setSpeechError(error.message || 'Could not restart the microphone recorder. Stop and retry the consultation.');
          stopRequestedRef.current = true;
          stream.getTracks().forEach(track => track.stop());
          streamRef.current = null;
          setMicrophoneStream(null);
          finishConsultationAfterAudio(expectedGeneration, expectedToken);
        }
      }
    };
    recorder.start(1000);
    timerRef.current = setTimeout(() => {
      if (!stopRequestedRef.current && recorder.state === 'recording') {
        setSpeechStatus('Finalizing an audio clip for near-live transcription…');
        recorder.stop();
      }
    }, 8000);
  }

  async function retryFailedAudio() {
    if (finalizing || recording || failedClipsRef.current.length === 0) return;
    setFinalizing(true);
    setSpeechError('');
    setSpeechStatus('Retrying audio clips…');
    setConsultationStatus('Retrying clips that were not transcribed successfully.');
    const retry = failedClipsRef.current.slice();
    failedClipsRef.current = [];
    const expectedGeneration = sessionGenerationRef.current;
    const expectedToken = localStorage.getItem('token') || '';
    try {
      for (const clip of retry) {
        await queueAudioClip(clip.blob, clip.offsetSeconds, clip.clipId, expectedGeneration, expectedToken);
        if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
      }
      await clipQueueRef.current;
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
      if (failedClipsRef.current.length > 0) {
        setHasUnfinalizedAudio(true);
        setSpeechStatus('Some audio clips still need retry');
        setConsultationStatus(`${failedClipsRef.current.length} audio clip(s) remain unresolved. Retry again or review the error before proceeding.`);
        return;
      }
      setHasUnfinalizedAudio(false);
      const finalSegments = latestSegmentsRef.current;
      const finalAnalysis = finalSegments.length
        ? await refreshConsultationAnalysis(finalSegments, true, expectedGeneration, expectedToken)
        : null;
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
      openClinicalReview({
        text: latestTranscriptRef.current,
        segments: finalSegments,
        analysis: finalAnalysis || latestAnalysisRef.current,
      }, expectedGeneration, expectedToken);
    } finally {
      if (expectedGeneration === sessionGenerationRef.current) setFinalizing(false);
    }
  }

  function invalidateDraft(message = 'A reviewed clinical input changed. Regenerate the note before approving it.') {
    setAi('');
    setAiError('');
    setConsultationStatus(message);
  }

  function updateSegment(index, changes) {
    invalidateDraft('Transcript segment changed. Review the updated clinical details before generating the note.');
    setClinicalReviewConfirmed(false);
    const next = segments.map((segment, currentIndex) => currentIndex === index ? { ...segment, ...changes } : segment);
    latestSegmentsRef.current = next;
    setSegments(next);
    const combined = next.map(segment => segment.text).filter(Boolean).join(' ');
    latestTranscriptRef.current = combined;
    transcriptEditedRef.current = false;
    setTranscript(combined);
    if (recordedConsultation) {
      pendingFinalResultRef.current = { text: combined, segments: next, analysis: latestAnalysisRef.current };
      setReviewReady(true);
    }
    if (Object.prototype.hasOwnProperty.call(changes, 'speaker') || Object.prototype.hasOwnProperty.call(changes, 'text')) refreshConsultationAnalysis(next, false);
  }

  function formatTranscriptForNotes(sourceSegments) {
    if (transcriptEditedRef.current) {
      return `Doctor-edited transcript (speaker attribution should be verified separately):\n${latestTranscriptRef.current}`;
    }
    if (sourceSegments?.length) {
      return sourceSegments.map(segment => {
        const time = Number.isFinite(segment.start) ? `[${Math.floor(segment.start / 60).toString().padStart(2, '0')}:${Math.floor(segment.start % 60).toString().padStart(2, '0')}] ` : '';
        return `${time}${segment.speaker || 'Uncertain'}: ${segment.text}`;
      }).join('\n');
    }
    return latestTranscriptRef.current || transcript;
  }

  function consultationContext(sourceSegments, analysis) {
    const measurementRows = measurements.map(item =>
      `- ${item.type}: ${item.value} ${item.unit}; original phrase: “${item.sourceText}”; speaker: ${item.speaker || 'Uncertain'}; ${item.needsReview ? 'still needs doctor verification' : 'confirmed by doctor'}`
    );
    const actionRows = actions.filter(item => item.status !== 'Dismissed by doctor').map(item =>
      `- ${item.action} [${item.status || 'Suggested'}] — ${item.reason}`
    );
    const confirmedSymptoms = symptoms.filter(item => item.status === 'Confirmed by doctor').map(item =>
      `- ${item.symptom}; source phrase: “${item.sourceText}”; speaker: ${item.speaker}`
    );
    const patientRecord = selected ? { id: selected.id, name: selected.name, age: selected.age, gender: selected.gender, allergies: selected.allergies, medicalHistory: selected.history } : null;
    return [
      'PATIENT RECORD CONTEXT (use only supplied details; do not infer missing facts):',
      patientRecord ? JSON.stringify(patientRecord) : 'No patient selected.',
      'CONSULTATION TRANSCRIPT WITH SPEAKER LABELS:',
      formatTranscriptForNotes(sourceSegments),
      'PATIENT SYMPTOMS CONFIRMED BY THE DOCTOR (do not add unconfirmed or dismissed symptom matches):',
      confirmedSymptoms.length ? confirmedSymptoms.join('\n') : 'No symptom matches were confirmed by the doctor.',
      'DOCTOR-SPOKEN MEASUREMENTS (preserve only the values listed; do not add missing values):',
      measurementRows.length ? measurementRows.join('\n') : 'No measurements extracted.',
      'CLINICAL ACTION SUGGESTIONS (not orders; doctor review required):',
      actionRows.length ? actionRows.join('\n') : 'No action suggestions were generated.',
    ].join('\n\n');
  }

  async function generateNotesAfterStop(finalResult, expectedGeneration = sessionGenerationRef.current, expectedToken = localStorage.getItem('token') || '') {
    const finalText = finalResult?.text || latestTranscriptRef.current || transcript;
    const finalSegments = finalResult?.segments || latestSegmentsRef.current;
    if (!expectedToken || expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
    latestTranscriptRef.current = finalText;
    latestSegmentsRef.current = finalSegments;
    setTranscript(finalText);
    setSegments(finalSegments);

    if (!finalText.trim()) {
      setConsultationStatus('Recording stopped. No speech transcript is available to summarize.');
      setSpeechStatus('Recording stopped · no transcript');
      return;
    }

    setConsultationStatus('Preparing clinical review and draft notes…');
    setAiTask('Finalizing the transcript and drafting the consultation note…');
    setBusy(true);
    setAi('');
    setAiError('');
    try {
      const analysis = finalResult?.analysis || await refreshConsultationAnalysis(finalSegments, true, expectedGeneration, expectedToken);
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
      const response = await api.post('/ai/scribe', {
        text: consultationContext(finalSegments, analysis),
        patient: selected,
      });
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
      setAi(response.data.result || 'No note was returned.');
      setConsultationStatus('Draft notes ready · review transcript, measurements, actions, and note before approval.');
      setSpeechStatus('Consultation ready for doctor review');
    } catch (error) {
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
      setAiError(error.response?.data?.error || error.message || 'Could not generate the clinical note.');
      setConsultationStatus('Recording stopped. Review the transcript and retry note generation.');
    } finally {
      if (expectedGeneration === sessionGenerationRef.current) { setBusy(false); setAiTask(''); }
    }
  }

  function confirmSymptom(id) {
    setSymptoms(previous => previous.map(item => item.id === id ? { ...item, status: 'Confirmed by doctor' } : item));
    setClinicalReviewConfirmed(false);
  }

  function dismissSymptom(id) {
    const item = symptoms.find(symptom => symptom.id === id);
    setSymptoms(previous => previous.map(symptom => symptom.id === id ? { ...symptom, status: 'Not heard / dismissed by doctor' } : symptom));
    if (item?.key) {
      const stillConfirmed = symptoms.some(symptom => symptom.key === item.key && symptom.id !== id && symptom.status === 'Confirmed by doctor');
      if (!stillConfirmed) setActions(previous => previous.map(action => action.key === item.key ? { ...action, status: 'Dismissed by doctor' } : action));
    }
    setClinicalReviewConfirmed(false);
  }

  async function confirmConsultationReview() {
    if (!reviewReady || !pendingFinalResultRef.current) return;
    if (!String(pendingFinalResultRef.current.text || '').trim()) {
      setSpeechError('There is no transcript to review. Record the consultation again or enter the transcript first.');
      return;
    }
    const pendingSymptoms = symptoms.filter(item => !['Confirmed by doctor', 'Not heard / dismissed by doctor'].includes(item.status));
    if (pendingSymptoms.length) {
      setSpeechError('Please confirm or dismiss every possible symptom before generating the note.');
      return;
    }
    if (symptoms.length === 0 && !noSymptomsReviewed) {
      setSpeechError('Please confirm that you reviewed the transcript and no symptom phrase was detected.');
      return;
    }
    const unconfirmedMeasurements = measurements.filter(item => item.needsReview);
    if (unconfirmedMeasurements.length) {
      setSpeechError('Please verify every extracted doctor measurement before generating the note.');
      return;
    }
    if (measurements.length === 0 && !noMeasurementsReviewed) {
      setSpeechError('Please confirm that you reviewed the transcript and no doctor measurement was detected.');
      return;
    }
    const finalResult = pendingFinalResultRef.current;
    const expectedGeneration = sessionGenerationRef.current;
    const expectedToken = localStorage.getItem('token') || '';
    setSpeechError('');
    setReviewReady(false);
    setClinicalReviewConfirmed(true);
    await generateNotesAfterStop(finalResult, expectedGeneration, expectedToken);
  }

  async function startMic() {
    if (recording || startingRecording || finalizing || enrolling || hasUnfinalizedAudio) return;
    if (!selected) {
      setSpeechError('Select a patient before starting a consultation.');
      return;
    }
    if (!patientConsent) {
      setSpeechError('Confirm that the selected patient has consented before recording.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setSpeechError('This browser does not support microphone recording. Open the app in a modern browser over HTTPS.');
      return;
    }

    setSpeechError('');
    setAi('');
    setAiError('');
    setTranscript('');
    setSegments([]);
    setActions([]);
    setSymptoms([]);
    setReviewReady(false);
    setClinicalReviewConfirmed(false);
    setRecordedConsultation(true);
    setNoSymptomsReviewed(false);
    setNoMeasurementsReviewed(false);
    pendingFinalResultRef.current = null;
    setCompletionCandidates([]);
    handledCompletionRef.current.clear();
    setMeasurements([]);
    setAnalysisSource('');
    latestTranscriptRef.current = '';
    latestSegmentsRef.current = [];
    latestAnalysisRef.current = null;
    transcriptEditedRef.current = false;
    sessionGenerationRef.current += 1;
    activeSessionTokenRef.current = localStorage.getItem('token') || '';
    const expectedGeneration = sessionGenerationRef.current;
    const expectedToken = activeSessionTokenRef.current;
    clipQueueRef.current = Promise.resolve();
    clipSequenceRef.current = 0;
    failedClipsRef.current = [];
    stopRequestedRef.current = false;
    discardAudioOnStopRef.current = false;
    sessionStartedAtRef.current = Date.now();
    setHasUnfinalizedAudio(false);
    setSpeechStatus('Requesting microphone permission…');
    setConsultationStatus('Consultation recording is being prepared.');
    setStartingRecording(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken || !expectedToken) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      setMicrophoneStream(stream);
      startRecorderSegment(stream);
      setStartingRecording(false);
      setRecording(true);
      setSpeechStatus('Recording · finalized audio clips will be transcribed about every 5 seconds');
      setConsultationStatus(`Recording consultation for ${selected.name}.`);
      if (!voiceAvailable || !voiceEnrolled) {
        setVoiceStatus('Voice matching is not fully enrolled. Speech transcription can continue, but unmatched speakers will be labelled Uncertain.');
      }
    } catch (error) {
      stopRequestedRef.current = true;
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      setMicrophoneStream(null);
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken || !expectedToken) return;
      setStartingRecording(false);
      setRecording(false);
      setFinalizing(false);
      setSpeechStatus('Microphone unavailable');
      setSpeechError(error.name === 'NotAllowedError'
        ? 'Microphone permission was denied. Allow microphone access in your browser and try again.'
        : error.message || 'Could not start microphone.');
    }
  }

  function stopMic() {
    stopRequestedRef.current = true;
    clearTimeout(timerRef.current);
    timerRef.current = null;
    const currentRecorder = recorderRef.current;
    if (currentRecorder) {
      setSpeechStatus('Stopping microphone and finalizing the last audio clip…');
      // MediaRecorder dispatches its final `stop` event asynchronously. If the
      // 8-second timer has already stopped this clip, let that pending event
      // finish it rather than starting a new recorder on a stopped stream.
      if (currentRecorder.state !== 'inactive') currentRecorder.stop();
      return;
    }
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    setMicrophoneStream(null);
    finishConsultationAfterAudio(sessionGenerationRef.current, activeSessionTokenRef.current);
    stopRequestedRef.current = false;
  }

  async function enrollDoctorVoice() {
    if (enrolling || recording || startingRecording || finalizing) return;
    if (!voiceConsent) {
      setSpeechError('Confirm your consent to create and store a private voice embedding before enrollment.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setSpeechError('This browser does not support microphone recording.');
      return;
    }

    setSpeechError('');
    setEnrolling(true);
    setVoiceStatus('Recording a 10-second doctor voice sample. Speak naturally in a quiet room.');
    const enrollmentToken = localStorage.getItem('token') || '';
    const enrollmentGeneration = sessionGenerationRef.current;
    let stream;
    let recorder;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!enrollmentToken || localStorage.getItem('token') !== enrollmentToken || enrollmentGeneration !== sessionGenerationRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      enrollmentStreamRef.current = stream;
      recorder = createAudioRecorder(stream);
      enrollmentRecorderRef.current = recorder;
      const chunks = [];
      const stopped = new Promise(resolve => {
        recorder.ondataavailable = event => { if (event.data?.size) chunks.push(event.data); };
        recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
      });
      recorder.start(500);
      enrollmentTimerRef.current = setTimeout(() => {
        if (recorder.state !== 'inactive') recorder.stop();
      }, 10000);
      const blob = await stopped;
      clearTimeout(enrollmentTimerRef.current);
      enrollmentTimerRef.current = null;
      stream.getTracks().forEach(track => track.stop());
      enrollmentStreamRef.current = null;
      enrollmentRecorderRef.current = null;
      if (!enrollmentToken || localStorage.getItem('token') !== enrollmentToken || enrollmentGeneration !== sessionGenerationRef.current) return;
      if (blob.size < 1500) throw new Error('The voice sample was empty. Please try enrollment again in a quiet room.');

      setVoiceStatus('Creating and saving the private voice embedding…');
      const form = new FormData();
      form.append('audio', blob, `doctor-voice.${mimeExtension(blob.type)}`);
      if (localStorage.getItem('token') !== enrollmentToken) return;
      const result = await speechRequest('/api/speech/api/voice/enroll', { method: 'POST', body: form });
      if (localStorage.getItem('token') !== enrollmentToken || enrollmentGeneration !== sessionGenerationRef.current) return;
      setVoiceAvailable(true);
      setVoiceEnrolled(true);
      setVoiceStatus(result.message || 'Doctor voice enrolled successfully.');
      setConsultationStatus(result.persistence || 'Voice enrollment completed.');
      await loadVoiceStatus();
    } catch (error) {
      clearTimeout(enrollmentTimerRef.current);
      enrollmentTimerRef.current = null;
      stream?.getTracks().forEach(track => track.stop());
      enrollmentStreamRef.current = null;
      enrollmentRecorderRef.current = null;
      if (localStorage.getItem('token') !== enrollmentToken || enrollmentGeneration !== sessionGenerationRef.current) return;
      setVoiceAvailable(false);
      setVoiceStatus(error.message || 'Doctor voice enrollment failed.');
      setSpeechError(error.message || 'Doctor voice enrollment failed.');
    } finally {
      if (enrollmentGeneration === sessionGenerationRef.current) setEnrolling(false);
    }
  }

  function changeMeasurement(id, changes) {
    invalidateDraft('A measurement was edited. Confirm it and regenerate the clinical note before approval.');
    setClinicalReviewConfirmed(false);
    if (recordedConsultation && !recording) setReviewReady(true);
    setMeasurements(previous => previous.map(item => item.id === id
      ? { ...item, ...changes, needsReview: true, reviewReason: 'Edited by doctor; confirm before note approval.' }
      : item));
  }

  function confirmAction(key) {
    invalidateDraft('Checklist review changed. Regenerate the clinical note before approving it.');
    if (recordedConsultation) { setClinicalReviewConfirmed(false); if (!recording) setReviewReady(true); }
    handledCompletionRef.current.add(key);
    setActions(previous => previous.map(item => item.key === key ? { ...item, status: 'Completed by doctor' } : item));
    setCompletionCandidates(previous => previous.filter(item => item.key !== key));
  }

  function dismissAction(key) {
    invalidateDraft('Checklist review changed. Regenerate the clinical note before approving it.');
    if (recordedConsultation) { setClinicalReviewConfirmed(false); if (!recording) setReviewReady(true); }
    handledCompletionRef.current.add(key);
    setActions(previous => previous.map(item => item.key === key ? { ...item, status: 'Dismissed by doctor' } : item));
    setCompletionCandidates(previous => previous.filter(item => item.key !== key));
  }

  function confirmMeasurement(id) {
    invalidateDraft('Measurement verified. Regenerate the clinical note before approving it.');
    setClinicalReviewConfirmed(false);
    setMeasurements(previous => previous.map(item => item.id === id
      ? { ...item, needsReview: false, reviewed: true, reviewReason: 'Verified by doctor.' }
      : item));
  }

  async function generateNotesManually() {
    if (!transcript.trim()) return;
    if (recording || finalizing || hasUnfinalizedAudio) {
      setSpeechError('Finish recording and retry every failed audio clip before generating clinical notes.');
      return;
    }
    const context = consultationContext(latestSegmentsRef.current, null);
    await runAI('scribe', context, selected);
  }

  async function saveNote() {
    if (!ai.trim() || !selected || user?.role !== 'doctor' || busy) return;
    if (recordedConsultation && !clinicalReviewConfirmed) {
      alert('Confirm the symptoms and measurements CarePilot heard before approving this note.');
      return;
    }
    if (measurements.some(item => item.needsReview)) {
      alert('Review and confirm each flagged measurement before approving this note.');
      return;
    }
    const expectedGeneration = sessionGenerationRef.current;
    const expectedToken = localStorage.getItem('token') || '';
    const patientSnapshot = { ...selected };
    const noteSnapshot = ai;
    setBusy(true);
    try {
      await api.post('/records/note', {
        id: `N-${Date.now()}`,
        patient: patientSnapshot.name,
        patientId: patientSnapshot.id,
        content: noteSnapshot,
        transcript,
        segments: segments.map(item => ({ ...item })),
        measurements: measurements.map(item => ({ ...item })),
        actions: actions.map(item => ({ ...item })),
        status: 'Doctor approved',
        approvedAt: new Date().toISOString(),
      });
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
      alert('Doctor-approved note saved.');
      setAi('');
      setAiError('');
      setConsultationStatus('Approved note saved to the patient record.');
      await load();
    } catch (error) {
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
      alert(error.response?.data?.error || 'Could not save the note. Check the API connection.');
    } finally {
      if (expectedGeneration === sessionGenerationRef.current) setBusy(false);
    }
  }

  useEffect(() => () => {
    sessionGenerationRef.current += 1;
    activeSessionTokenRef.current = '';
    stopRequestedRef.current = true;
    discardAudioOnStopRef.current = true;
    clearTimeout(timerRef.current);
    clearTimeout(enrollmentTimerRef.current);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
    streamRef.current?.getTracks().forEach(track => track.stop());
    if (enrollmentRecorderRef.current && enrollmentRecorderRef.current.state !== 'inactive') enrollmentRecorderRef.current.stop();
    enrollmentStreamRef.current?.getTracks().forEach(track => track.stop());
  }, []);

  if (!token) {
    return (
      <div className="login">
        <div className="login-card">
          <div className="brand"><HeartPulse /> CarePilot AI</div>
          <p className="muted">A smarter workspace for independent clinics</p>
          <h1>{registeringDoctor ? 'Create your clinic workspace' : 'Welcome back'}</h1>
          {registeringDoctor ? (
            <form onSubmit={registerDoctor} className="doctor-signup-form">
              <label>Doctor name</label>
              <input required value={doctorSignup.name} onChange={event => setDoctorSignup({ ...doctorSignup, name: event.target.value })} placeholder="Dr. Your Name" />
              <label>Email</label>
              <input required type="email" value={doctorSignup.email} onChange={event => setDoctorSignup({ ...doctorSignup, email: event.target.value })} />
              <label>Password (at least 10 characters)</label>
              <input required minLength="10" type="password" value={doctorSignup.password} onChange={event => setDoctorSignup({ ...doctorSignup, password: event.target.value })} />
              <label>Clinic / practice name</label>
              <input required value={doctorSignup.clinicName} onChange={event => setDoctorSignup({ ...doctorSignup, clinicName: event.target.value })} placeholder="Your independent clinic" />
              <label>Hospital affiliation (optional)</label>
              <input value={doctorSignup.hospitalName} onChange={event => setDoctorSignup({ ...doctorSignup, hospitalName: event.target.value })} placeholder="Hospital name, if applicable" />
              <label>Specialty (optional)</label>
              <input value={doctorSignup.specialty} onChange={event => setDoctorSignup({ ...doctorSignup, specialty: event.target.value })} placeholder="e.g. General Medicine" />
              {signupError && <div className="speech-error">{signupError}</div>}
              <button className="primary full">Create my separate workspace</button>
              <button type="button" className="secondary full" onClick={() => { setRegisteringDoctor(false); setSignupError(''); }}>Back to sign in</button>
            </form>
          ) : (
            <>
              <form onSubmit={signIn}>
                <label>Email</label>
                <input value={login.email} onChange={event => setLogin({ ...login, email: event.target.value })} />
                <label>Password</label>
                <input type="password" value={login.password} onChange={event => setLogin({ ...login, password: event.target.value })} />
                <button className="primary full">Sign in</button>
              </form>
              <small>Demo: doctor@carepilot.demo · CarePilot123!</small>
              <button type="button" className="text-button signup-link" onClick={() => setRegisteringDoctor(true)}>Are you a doctor? Create your independent clinic workspace</button>
            </>
          )}
        </div>
      </div>
    );
  }

  if (user?.role === 'patient') return <PatientPortal user={user} onLogout={logout} />;

  const nav = [
    ['Dashboard', LayoutDashboard], ['Patients', Users], ['Appointments', CalendarDays],
    ...(user?.role === 'doctor' ? [['AI Scribe', Mic]] : []),
    ['Clinical Assistant', Brain], ['Lab & Reports', FlaskConical],
    ['Follow-ups', Bell],
    ...(user?.role === 'doctor' ? [['Analytics', TrendingUp], ['Team & Assistants', UserRound]] : []),
  ];
  const filtered = data.patients.filter(patient => patient.name.toLowerCase().includes(query.toLowerCase()));
  const activeActions = actions.filter(item => item.status !== 'Dismissed by doctor');
  const hasUnreviewedMeasurements = measurements.some(item => item.needsReview);

  return (
    <div className="app">
      <aside className={mobile ? 'sidebar open' : 'sidebar'}>
        <div className="brand"><HeartPulse /> CarePilot <span>AI</span></div>
        <div className="clinic">{user?.role === 'assistant' ? 'CLINIC ASSISTANT' : 'DOCTOR WORKSPACE'}</div>
        {nav.map(([name, Icon]) => (
          <button key={name} className={tab === name ? 'nav active' : 'nav'} onClick={() => { if ((recording || startingRecording || finalizing || enrolling || hasUnfinalizedAudio) && name !== 'AI Scribe') { alert('Stop recording, retry incomplete audio, and wait for consultation processing or voice enrollment before leaving AI Scribe.'); return; } setTab(name); setMobile(false); }}>
            <Icon size={18} />{name}
          </button>
        ))}
        <div className="side-bottom">
          <div className="avatar">{user?.name?.[0] || 'D'}</div>
          <div><b>{user?.name}</b><small>{user?.role}</small></div>
          <button className="iconbtn" onClick={logout}><LogOut size={17} /></button>
        </div>
      </aside>

      <main>
        <header>
          <button className="iconbtn mobile-menu" onClick={() => setMobile(!mobile)}><Menu /></button>
          <div><b>{tab}</b><small>{user?.clinicName || 'Independent clinic workspace'}{user?.hospitalName ? ` · ${user.hospitalName}` : user?.specialty ? ` · ${user.specialty}` : ''}</small></div>
          <div className="header-right"><span className="status-dot" /> System online <div className="avatar">{user?.name?.[0] || 'D'}</div></div>
        </header>

        <section className="content">
          {tab === 'Dashboard' && <>
            <div className="welcome">
              <div><p className="eyebrow">YOUR CLINIC AT A GLANCE</p><h1>Good morning, {user?.name?.split(' ')[0]}</h1><p className="muted">Here is what is happening at your clinic today.</p></div>
              <button className="primary" onClick={() => setTab(user?.role === 'doctor' ? 'AI Scribe' : 'Patients')}><Plus size={17} /> {user?.role === 'doctor' ? 'New consultation' : 'Register patient'}</button>
            </div>
            <div className="stats">
              <Stat icon={Users} label="Total patients" value={data.patients.length} sub="Patient records" />
              <Stat icon={CalendarDays} label="Appointments today" value={data.appointments.length} sub="Scheduled visits" />
              <Stat icon={FlaskConical} label="Reports pending" value={data.labs.filter(item => item.status !== 'Report Ready').length} sub="Hospital requests" />
              {user?.role === 'doctor'
                ? <Stat icon={TrendingUp} label="Revenue" value={`Rs ${data.transactions.reduce((sum, item) => sum + item.amount, 0).toLocaleString()}`} sub="Recorded consultations" />
                : <Stat icon={Bell} label="Follow-ups due" value={data.followups.filter(item => item.status !== 'Completed' && new Date(`${item.due}T23:59:59`) >= new Date()).length} sub="Patient reminders" />
              }
            </div>
            <div className="two">
              <div className="panel">
                <div className="panel-head"><div><h3>Today's appointments</h3><p className="muted">Your clinic schedule</p></div><button className="link" onClick={() => setTab('Appointments')}>View all <ChevronRight size={15} /></button></div>
                {data.appointments.slice(0, 5).map(appointment => (
                  <div key={appointment.id || appointment.patient || appointment.time} className="appointment">
                    <div className="time">{appointment.time}</div><div className="patient-dot">{appointment.patient?.[0]}</div>
                    <div className="grow"><b>{appointment.patient}</b><small>{appointment.reason}</small></div>
                    <span className={`pill ${appointment.status === 'Completed' ? 'green' : 'blue'}`}>{appointment.status}</span>
                  </div>
                ))}
              </div>
              <div className="panel ai-panel">
                <div className="ai-icon"><Brain /></div><h3>{user?.role === 'doctor' ? 'AI clinic assistant' : 'Patient intake workspace'}</h3>
                <p className="muted">{user?.role === 'doctor' ? 'Prepare consultation notes, summarize patient history, and review possible investigations.' : 'Register arriving patients, review their history, arrange appointments, and coordinate reports for the doctor.'}</p>
                <button className="primary" onClick={() => setTab(user?.role === 'doctor' ? 'AI Scribe' : 'Patients')}>{user?.role === 'doctor' ? 'Open AI Scribe' : 'Register patient'} <ChevronRight size={16} /></button>
                <div className="safe">AI suggestions are drafts. Doctor approval is required.</div>
              </div>
            </div>
            <div className="panel"><div className="panel-head"><h3>Recent patients</h3><button className="link" onClick={() => setTab('Patients')}>All patients <ChevronRight size={15} /></button></div><PatientTable patients={data.patients.slice(0, 4)} onSelect={patient => { selectPatient(patient); setTab('Clinical Assistant'); }} /></div>
          </>}

          {tab === 'Patients' && <PatientsWorkspace patients={filtered} onRefresh={load} onSelect={patient => { selectPatient(patient); setTab('Clinical Assistant'); }} />}

          {tab === 'Appointments' && <AppointmentsWorkspace patients={data.patients} appointments={data.appointments} onRefresh={load} />}

          {tab === 'AI Scribe' && <>
            <div className="panel">
              <div className="panel-head"><div><h2>AI Medical Scribe</h2><p className="muted">Record a consented consultation, review speaker labels, then prepare a clinical note.</p></div><span className="pill green">Doctor review required</span></div>

              <div className="voice-enrollment">
                <div className="voice-head"><div className="voice-icon"><UserRound size={19} /></div><div className="grow"><b>Doctor voice enrollment</b><small>Record about 10 seconds of your natural speaking voice to enable voice-based speaker matching.</small></div><span className={`pill ${voiceEnrolled && voiceAvailable ? 'green' : 'blue'}`}>{voiceAvailable ? (voiceEnrolled ? 'Enrolled' : 'Ready to enroll') : (voiceStatus.startsWith('Checking') ? 'Checking' : 'Unavailable')}</span></div>
                <div className="voice-status"><span className="status-dot" />{voiceStatus}</div>
                {enrolling && <AIWorkingIndicator title="Enrolling the doctor's voice…" detail="Extracting voice characteristics and storing a private speaker embedding. The raw sample is discarded after processing." />}
                <label className="consent-line"><input type="checkbox" checked={voiceConsent} onChange={event => setVoiceConsent(event.target.checked)} disabled={enrolling || recording || startingRecording} /> I consent to creating and storing a private voice embedding for speaker matching.</label>
                <div className="actions left-actions"><button className="secondary" disabled={enrolling || recording || startingRecording || finalizing || !voiceConsent || !voiceAvailable} onClick={enrollDoctorVoice}><Mic size={16} />{enrolling ? 'Recording / enrolling…' : voiceEnrolled ? 'Re-enroll my voice (10 sec)' : 'Enroll my voice (10 sec)'}</button><span className="small-note">The raw enrollment recording is discarded after processing. The embedding stays on this runtime's private disk.</span></div>
              </div>

              <label>Select patient</label>
              <select value={selected?.id || ''} onChange={event => selectPatient(data.patients.find(patient => patient.id === event.target.value) || null)} disabled={recording || startingRecording || finalizing || enrolling || hasUnfinalizedAudio}>
                <option value="">Choose patient</option>
                {data.patients.map(patient => <option key={patient.id} value={patient.id}>{patient.name}</option>)}
              </select>
              {selected && <div className="selected-patient"><b>{selected.name}</b><span>{selected.id} · Age {selected.age} · {selected.gender}</span><small>Allergies: {selected.allergies || 'Not stated'}</small></div>}

              <label>Transcription language</label>
              <select value={transcriptionLanguage} onChange={event => setTranscriptionLanguage(event.target.value)} disabled={recording || startingRecording || finalizing || enrolling}>
                <option value="mixed">Mixed Urdu + English (recommended)</option>
                <option value="auto">Auto-detect a single language</option>
                <option value="ur">Urdu only</option>
                <option value="en">English only</option>
              </select>
              <small className="small-note language-help">Mixed mode uses multilingual recognition for each finalized audio clip. Standard Whisper may still miss some language switches inside one clip. Urdu-script portions are converted to Roman Urdu while English stays English; original recognition remains available for comparison. Names, medicines and numbers must be checked.</small>

              <div className="privacy-notice"><ShieldCheck size={17} /><div><b>Patient consent and audio privacy</b><small>Obtain the patient's consent before recording. Audio is sent to this application's speech service for transcription; raw audio files are held temporarily for processing and then discarded. Do not record without consent.</small></div></div>
              <label className="consent-line patient-consent"><input type="checkbox" checked={patientConsent} onChange={event => setPatientConsent(event.target.checked)} disabled={recording || startingRecording} /> I confirm that the selected patient has consented to this consultation recording.</label>

              <div className="scribe-controls">
                <div className="record-state"><span className={recording ? 'record-dot active' : 'record-dot'} /><div><b>{recording ? 'Recording active' : startingRecording ? 'Waiting for microphone permission…' : finalizing ? 'Finalizing consultation…' : speechStatus}</b><small>{recording ? speechStatus : `Near-live transcription · ${transcriptionLanguage === 'mixed' ? 'mixed Urdu + English · best-effort · English/Roman Urdu transcript' : transcriptionLanguage === 'ur' ? 'Urdu only' : transcriptionLanguage === 'en' ? 'English only' : 'automatic language detection'}`}</small></div></div>
                <LiveAudioWaveform stream={microphoneStream} active={recording || startingRecording} />
                {/^(Uploading audio|Transcribing audio|Converting Urdu|Finalizing consultation)/i.test(speechStatus) && <AIWorkingIndicator title={speechStatus} detail="CarePilot is processing the latest finalized microphone clip. The transcript will refresh when this clip completes." />}
                <div className="actions">
                  <button className="secondary" disabled={recording || startingRecording || finalizing || enrolling || hasUnfinalizedAudio || !selected || !patientConsent} onClick={startMic}><Mic size={16} /> Start Recording</button>
                  <button className="secondary stop-button" disabled={!recording} onClick={stopMic}>Stop Recording</button>
                  {hasUnfinalizedAudio && <button className="secondary" disabled={recording || finalizing} onClick={retryFailedAudio}>Retry failed audio clips</button>}
                  <button className="primary" disabled={busy || !transcript.trim() || recording || finalizing || hasUnfinalizedAudio || reviewReady || (recordedConsultation && !clinicalReviewConfirmed)} onClick={generateNotesManually}>{busy ? 'Generating…' : 'Generate / regenerate notes'}</button>
                </div>
              </div>
              {speechError && <div className="speech-error" role="alert"><AlertCircle size={16} />{speechError}</div>}
              <div className="consultation-status">{consultationStatus}</div>

              {recording && symptoms.length > 0 && <div className="panel symptom-live-panel">
                <div className="section-title-row"><div><h3>Possible symptoms heard so far</h3><p className="muted">These are provisional phrase matches, not diagnoses. Confirm them after stopping.</p></div><span className="pill blue">Live review</span></div>
                {symptoms.map(item => <div className="heard-item" key={item.id}><b>{item.symptom}</b><small>{item.sourceText}</small><span className="small-note">Speaker: {item.speaker}{item.needsSpeakerReview ? ' · speaker needs review' : ''}</span></div>)}
              </div>}

              {reviewReady && <div className="panel final-hearing-review">
                <div className="section-title-row"><div><h3>Did CarePilot hear the clinical details correctly?</h3><p className="muted">Check the exact phrases below against the transcript and audio. Nothing is treated as confirmed until you approve it.</p></div><span className="pill amber">Doctor confirmation needed</span></div>
                <h4>Patient symptoms heard</h4>
                {symptoms.length > 0 ? symptoms.map(item => <div className="heard-item" key={item.id}>
                  <div className="heard-item-head"><b>{item.symptom}</b><span className={`pill ${item.status === 'Confirmed by doctor' ? 'green' : item.status === 'Not heard / dismissed by doctor' ? 'muted' : 'amber'}`}>{item.status}</span></div>
                  <small>Heard phrase: “{item.sourceText}”</small>
                  <span className="small-note">Speaker: {item.speaker}{item.needsSpeakerReview ? ' · please check the speaker label below' : ''}</span>
                  {item.status === 'Needs confirmation' && <div className="actions left-actions"><button className="secondary" onClick={() => confirmSymptom(item.id)}>Yes, heard correctly</button><button className="secondary" onClick={() => dismissSymptom(item.id)}>No, remove this symptom</button></div>}
                </div>) : <label className="consent-line review-check"><input type="checkbox" checked={noSymptomsReviewed} onChange={event => setNoSymptomsReviewed(event.target.checked)} /> I reviewed the transcript. No symptom phrase was detected, or I have corrected the transcript above.</label>}
                <h4>Doctor measurements heard</h4>
                {measurements.length > 0 ? measurements.map(item => <div className="heard-item" key={item.id}>
                  <div className="heard-item-head"><b>{item.type}: {item.value} {item.unit}</b><span className={`pill ${item.reviewed ? 'green' : 'amber'}`}>{item.reviewed ? 'Confirmed' : 'Needs verification'}</span></div>
                  <small>Original phrase: “{item.sourceText}”</small>
                  <span className="small-note">Speaker label: {item.speaker || 'Uncertain'}{item.speakerNeedsReview ? ' · please verify who said this' : ''}</span>
                  {item.needsReview && <button className="secondary" onClick={() => confirmMeasurement(item.id)}>Confirm this measurement</button>}
                </div>) : <label className="consent-line review-check"><input type="checkbox" checked={noMeasurementsReviewed} onChange={event => setNoMeasurementsReviewed(event.target.checked)} /> I reviewed the transcript. No doctor measurement was detected, or I have corrected the transcript above.</label>}
                <div className="safe">Symptoms are documentation prompts only. Measurement values and source phrases must be checked by the doctor. The system does not diagnose or issue medical orders.</div>
                <button className="primary" disabled={symptoms.some(item => !['Confirmed by doctor', 'Not heard / dismissed by doctor'].includes(item.status)) || (symptoms.length === 0 && !noSymptomsReviewed) || measurements.some(item => item.needsReview) || (measurements.length === 0 && !noMeasurementsReviewed) || busy} onClick={confirmConsultationReview}>
                  {busy ? 'Preparing clinical note…' : 'Confirm what I heard & generate clinical note'}
                </button>
              </div>}

              <div className="section-title-row"><h3>{recording ? 'Live consultation transcript' : 'Consultation transcript'}</h3><span className="small-note">Recognized text appears here after each finalized 8-second audio clip is sent to Whisper and mixed-language clauses are normalized. Edit the text before approving the note. For speaker labels, edit individual segments below; changing the full text clears the old segment attribution.</span></div>
              <textarea rows="8" value={transcript} disabled={recording || finalizing || hasUnfinalizedAudio} onChange={event => { const value = event.target.value; setTranscript(value); latestTranscriptRef.current = value; transcriptEditedRef.current = true; setSegments([]); latestSegmentsRef.current = []; setActions([]); setSymptoms([]); setCompletionCandidates([]); handledCompletionRef.current.clear(); setMeasurements([]); latestAnalysisRef.current = null; setClinicalReviewConfirmed(false); setNoSymptomsReviewed(false); setNoMeasurementsReviewed(false); if (recordedConsultation) { pendingFinalResultRef.current = { text: value, segments: [], analysis: null }; setReviewReady(true); } setAi(''); setAiError(''); setAnalysisSource('The full transcript was edited. Previous speaker labels, measurements, and checklist suggestions were cleared because they no longer map reliably to the edited text.'); setConsultationStatus('Transcript edited. Re-review the updated transcript before generating the clinical note.'); }} placeholder="The recognized consultation transcript will appear here. You can also type or correct it manually." />

              {segments.length > 0 && <details className="segment-review">
                <summary>Edit transcript segments and speaker labels ({segments.length})</summary>
                <p className="muted">Correct any voice-match estimate. Short or unclear segments may be marked Uncertain.</p>
                {segments.map((segment, index) => <div className="segment-row" key={segment.id || `${segment.start}-${index}`}>
                  <div className="segment-meta"><span>{Number.isFinite(segment.start) ? `${Math.floor(segment.start / 60).toString().padStart(2, '0')}:${Math.floor(segment.start % 60).toString().padStart(2, '0')}` : '—'}</span><select value={segment.speaker || 'Uncertain'} disabled={recording || finalizing} onChange={event => updateSegment(index, { speaker: event.target.value, speaker_manually_corrected: true })}><option>Doctor</option><option>Patient / other</option><option>Uncertain</option></select><span className="small-note">{segment.speaker_confidence == null ? 'No confident voice match' : `Voice score ${segment.speaker_confidence}`}</span></div>
                  {segment.originalText && <small className="source-quote">Original Whisper recognition (Urdu script): {segment.originalText}</small>}
                  <textarea rows="2" value={segment.text || ''} disabled={recording || finalizing || hasUnfinalizedAudio} onChange={event => updateSegment(index, { text: event.target.value })} onBlur={() => refreshConsultationAnalysis(latestSegmentsRef.current, false)} />
                  {segment.transliteration && <small className="small-note">Urdu clause rendered in Roman Urdu. Verify names, medication spellings and numbers.</small>}
                </div>)}
              </details>}
            </div>

            <div className="panel review-panel">
              <div className="section-title-row"><div><h3><ClipboardList size={18} /> Clinical action checklist</h3><p className="muted">Rule-based prompts refresh after each finalized clip; AI enhancement updates periodically when patient speech is identified. Suggestions are not diagnoses, prescriptions, or automatic orders.</p></div><span className="pill blue">Review required</span></div>
              {analysisSource && <p className="small-note">Suggestion source: {analysisSource}. Suggestions are linked to recognized patient statements.</p>}
              {activeActions.length === 0 && <p className="muted">No checklist suggestions yet. They may appear as more patient speech is transcribed.</p>}
              {activeActions.map(item => <div className={`action-row ${item.status === 'Completed by doctor' ? 'action-done' : ''}`} key={item.key}>
                <div className="grow"><b>{item.action}</b><small>{item.reason}</small>{item.possibleInvestigations?.length > 0 && <small className="investigation-hint">Possible investigations to consider (not orders): {item.possibleInvestigations.join(' ')}</small>}<span className="small-note">{item.status || 'Suggested'}</span></div>
                {item.status !== 'Completed by doctor' && <button className="mini-action" onClick={() => confirmAction(item.key)}><Check size={14} /> Mark complete</button>}
                <button className="iconbtn muted-icon" title="Dismiss suggestion" onClick={() => dismissAction(item.key)}><X size={16} /></button>
              </div>)}
              {completionCandidates.length > 0 && <div className="completion-candidates"><b>Doctor speech may indicate an action was completed</b><p className="muted">The system will not mark these complete automatically. Confirm each one manually.</p>{completionCandidates.map(item => <div className="candidate-row" key={item.key}><div className="grow"><b>{item.action}</b><small>Doctor said: “{item.evidence}”</small></div><button className="secondary" onClick={() => confirmAction(item.key)}>Confirm completed</button></div>)}</div>}
            </div>

            {measurements.length > 0 && <div className="panel review-panel">
              <div className="section-title-row"><div><h3><Activity size={18} /> Doctor-spoken measurements</h3><p className="muted">Extracted from segments labelled Doctor. Verify each value against the transcript.</p></div><span className="pill blue">Verification</span></div>
              <div className="measurement-grid">{measurements.map(item => <div className="measurement-card" key={item.id}>
                <div className="measurement-top"><b>{item.type}</b>{item.needsReview ? <span className="pill amber">Check value</span> : <span className="pill green">Extracted</span>}</div>
                <div className="measurement-inputs"><input aria-label={`${item.type} value`} value={item.value} onChange={event => changeMeasurement(item.id, { value: event.target.value })} /><input aria-label={`${item.type} unit`} value={item.unit} onChange={event => changeMeasurement(item.id, { unit: event.target.value })} /></div>
                <small className="source-quote">Source: “{item.sourceText}”</small>
                {item.needsReview && <small className="review-reason">{item.reviewReason}</small>}
                {item.needsReview && <button className="mini-action" onClick={() => confirmMeasurement(item.id)}><Check size={14} /> Confirm value</button>}
              </div>)}</div>
            </div>}

            {aiTask && <AIWorkingIndicator title={aiTask} detail="CarePilot is preparing the consultation result. Keep this page open while the request completes." />}
            {(ai || aiError) && <div className="panel ai-result">
              <div className="panel-head"><div><h3>Clinical note draft</h3><p className="muted">Review and edit the note before approving it for the patient record.</p></div><span className="pill green">Not saved</span></div>
              {aiError && <div className="speech-error"><AlertCircle size={16} />{aiError}</div>}
              <textarea className="note-editor" rows="14" value={ai} onChange={event => setAi(event.target.value)} placeholder="The generated draft note will appear here." />
              <div className="safe">AI-generated documentation is not a diagnosis or prescription. Verify all clinical details and approve the final note yourself.</div>
              {hasUnreviewedMeasurements && <div className="speech-error" role="status">Confirm each flagged measurement before approving this note.</div>}
              <div className="actions"><button className="secondary" onClick={() => { setAi(''); setAiError(''); }}>Discard draft</button><button className="primary" disabled={!ai.trim() || busy || finalizing || hasUnreviewedMeasurements || user?.role !== 'doctor' || !selected} onClick={saveNote}><CheckCircle size={16} /> Approve & save note</button></div>
            </div>}
          </>}

          {tab === 'Clinical Assistant' && <>
            <div className="panel">
              <div className="panel-head"><div><h2>Clinical assistant</h2><p className="muted">Patient history, consultation analysis and advisory investigation suggestions.</p></div><span className="pill blue"><Sparkles size={12} /> AI support</span></div>
              <label>Patient</label><select value={selected?.id || ''} onChange={event => selectPatient(data.patients.find(patient => patient.id === event.target.value) || null)}><option value="">Choose patient</option>{data.patients.map(patient => <option key={patient.id} value={patient.id}>{patient.name} · {patient.id}</option>)}</select>
              {selected && <div className="patient-card"><h3>{selected.name}</h3><p>Age {selected.age} · {selected.gender} · {selected.id}</p><b>Allergies:</b> {selected.allergies || 'Not stated'}<p><b>Known history:</b> {selected.history || 'Not recorded'}</p><p><b>Current medicines:</b> {selected.currentMedications || 'Not recorded — verify with patient'}</p></div>}
              <label>Current consultation details</label><textarea rows="5" value={transcript} onChange={event => setTranscript(event.target.value)} placeholder="Enter or dictate patient symptoms. English, Urdu and Roman Urdu phrases are supported…" />
              <div className="actions">
                <button className="secondary" disabled={!selected || busy} onClick={() => runAI('history', '', selected)}>{busy && aiTask.startsWith('Reviewing') ? <LoaderCircle className="spin" size={15} /> : <FileText size={15} />} Summarize patient history</button>
                <button className="primary" disabled={!selected || !transcript.trim() || busy} onClick={() => runAI('recommend', transcript, selected)}>{busy && aiTask.startsWith('Comparing') ? <LoaderCircle className="spin" size={15} /> : <Sparkles size={15} />} Suggest possible tests</button>
              </div>
              {busy && <AIWorkingIndicator title={aiTask || 'CarePilot AI is working…'} detail="Reading the patient context and consultation text. This can take a little while." />}
              {(ai || aiError) && <div className="ai-result"><h3>Advisory result</h3>{aiError && <p className="speech-error">{aiError}</p>}{ai && <pre>{ai}</pre>}<p className="safe">Not a diagnosis, prescription or order. The doctor must independently review every suggestion.</p></div>}
            </div>
            {selected && <div className="panel"><h3><FileImage size={17} /> Prescription, report and clinical image review</h3><p className="muted">Upload a clear photo or scan of a prescription, lab report, referral or clinical image. CarePilot extracts visible information for review; it never places orders or diagnoses from an image.</p><MedicalImageAssistant patient={selected} patients={data.patients} onSaved={load} /></div>}
            <DocumentReviewInbox documents={data.documents || []} onRefresh={load} role={user?.role} />
          </>}

          {tab === 'Lab & Reports' && <LabsWorkspace patients={data.patients} labs={data.labs} onRefresh={load} doctorCanRelease={user?.role === 'doctor'} />}

          {tab === 'Follow-ups' && <FollowupsWorkspace patients={data.patients} followups={data.followups} onRefresh={load} />}
          {tab === 'Analytics' && <Analytics patients={data.patients} onRefresh={load} />}
          {tab === 'Team & Assistants' && user?.role === 'doctor' && <TeamWorkspace assistants={data.assistants || []} onRefresh={load} />}
        </section>
      </main>
    </div>
  );
}

function Stat({ icon: Icon, label, value, sub }) {
  return <div className="stat"><div className="stat-top"><span>{label}</span><Icon size={18} /></div><h2>{value}</h2><small>{sub}</small></div>;
}

function PatientTable({ patients, onSelect }) {
  return <div className="table-wrap"><table><thead><tr><th>Patient</th><th>Patient ID</th><th>Age</th><th>Allergies</th><th /></tr></thead><tbody>{patients.map(patient => <tr key={patient.id} onClick={() => onSelect(patient)}><td><b>{patient.name}</b></td><td>{patient.id}</td><td>{patient.age}</td><td>{patient.allergies}</td><td><ChevronRight size={16} /></td></tr>)}</tbody></table></div>;
}

function Analytics({patients=[],onRefresh}) {
  const [totals,setTotals]=useState(null),[question,setQuestion]=useState('How much revenue did I generate this month compared with last month?'),[answer,setAnswer]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(false),[showPayment,setShowPayment]=useState(false);
  const [payment,setPayment]=useState({patientId:'',amount:'',date:new Date().toISOString().slice(0,10),method:'Cash',notes:''});
  const refresh=()=>api.get('/analytics').then(r=>setTotals(r.data)).catch(e=>setError(e.response?.data?.error||e.message));
  useEffect(()=>{refresh();},[]);
  async function askRevenue(event){event.preventDefault();setLoading(true);setError('');setAnswer('');try{const r=await api.post('/analytics/ask',{question});setAnswer(r.data.answer||'No answer returned.');}catch(e){setError(e.response?.data?.error||e.message);}finally{setLoading(false);}}
  async function recordPayment(event){event.preventDefault();setError('');const patient=patients.find(p=>p.id===payment.patientId);if(!patient){setError('Select a patient.');return;}try{await api.post('/records/transaction',{id:`T-${Date.now()}`,patientId:patient.id,patient:patient.name,amount:Number(payment.amount),date:payment.date,method:payment.method,notes:payment.notes});setPayment({patientId:'',amount:'',date:new Date().toISOString().slice(0,10),method:'Cash',notes:''});setShowPayment(false);await refresh();await onRefresh?.();}catch(e){setError(e.response?.data?.error||e.message);}}
  const max=Math.max(1,...(totals?.months||[]).map(x=>x.revenue));
  return <div className="panel"><div className="panel-head"><div><h2>Clinic revenue & analytics</h2><p className="muted">Recorded consultation charges and payments for this doctor's independent clinic.</p></div><button className="primary" onClick={()=>setShowPayment(!showPayment)}><Plus size={16}/>Record payment</button></div>
    {showPayment&&<form className="feature-card form-grid" onSubmit={recordPayment}><h3>Record consultation payment</h3><label>Patient<select required value={payment.patientId} onChange={e=>setPayment({...payment,patientId:e.target.value})}><option value="">Select patient</option>{patients.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Amount (Rs)<input required min="1" type="number" value={payment.amount} onChange={e=>setPayment({...payment,amount:e.target.value})}/></label><label>Date<input required type="date" value={payment.date} onChange={e=>setPayment({...payment,date:e.target.value})}/></label><label>Payment method<select value={payment.method} onChange={e=>setPayment({...payment,method:e.target.value})}><option>Cash</option><option>Card</option><option>Bank transfer</option><option>Mobile wallet</option></select></label><label className="wide-field">Notes<input value={payment.notes} onChange={e=>setPayment({...payment,notes:e.target.value})}/></label><div className="actions wide-field"><button className="primary">Save payment</button></div></form>}
    <div className="stats"><Stat icon={TrendingUp} label="Total revenue" value={`Rs ${(totals?.revenue||0).toLocaleString()}`} sub="Recorded transactions"/><Stat icon={Users} label="Paid visits" value={totals?.visits||0} sub="Recorded transactions"/><Stat icon={Activity} label="Average fee" value={`Rs ${(totals?.average||0).toLocaleString()}`} sub="Per recorded visit"/></div>
    <div className="feature-card"><h3>Month-to-month revenue</h3><div className="month-compare"><div><small>This month</small><b>Rs ${(totals?.currentMonth?.revenue||0).toLocaleString()}</b></div><div><small>Last month</small><b>Rs ${(totals?.previousMonth?.revenue||0).toLocaleString()}</b></div><span className="pill blue">{totals?.changePercent==null?'No baseline':`${totals.changePercent>=0?'+':''}${totals.changePercent}%`}</span></div><div className="revenue-bars">{(totals?.months||[]).map(item=><div className="revenue-bar-col" key={item.month}><div className="revenue-bar-value">{Math.round(item.revenue).toLocaleString()}</div><div className="revenue-bar-track"><div className="revenue-bar-fill" style={{height:`${Math.max(3,(item.revenue/max)*100)}%`}}/></div><small>{item.month}</small></div>)}</div></div>
    <form className="feature-card" onSubmit={askRevenue}><h3>Ask your clinic revenue assistant</h3><label>Your question<input value={question} onChange={e=>setQuestion(e.target.value)} placeholder="e.g. Compare this month with last month"/></label><button className="primary" disabled={loading||!question.trim()}>{loading?<><LoaderCircle className="spin" size={15}/> Analysing records…</>:'Ask revenue question'}</button>{loading&&<AIWorkingIndicator title="Analysing clinic revenue…" detail="Comparing recorded payments for the selected periods."/>}{answer&&<p className="feature-answer">{answer}</p>}</form>
    {error&&<div className="speech-error">{error}</div>}<p className="safe">AI answers use recorded transaction totals only. Check the underlying transactions before making financial decisions.</p>
  </div>;
}

function PatientsWorkspace({ patients, onRefresh, onSelect }) {
  const [open, setOpen] = useState(false), [saving, setSaving] = useState(false), [error, setError] = useState('');
  const [form, setForm] = useState({name:'',age:'',phone:'',email:'',gender:'Not stated',allergies:'Not stated',history:'',currentMedications:'',portalPassword:'',communicationConsent:false});
  const set = (key,value) => setForm(old=>({...old,[key]:value}));
  async function submit(event){event.preventDefault();setSaving(true);setError('');try{const result=await api.post('/patients',form);setForm({name:'',age:'',phone:'',email:'',gender:'Not stated',allergies:'Not stated',history:'',currentMedications:'',portalPassword:'',communicationConsent:false});setOpen(false);await onRefresh();alert(result.data.portalAccountCreated?'Patient added and portal login created. Share the temporary login securely with the patient.':'Patient added. Add an email and portal password to create portal access.');}catch(err){setError(err.response?.data?.error||err.message);}finally{setSaving(false);}}
  return <div className="panel"><div className="panel-head"><div><h2>Patient intake & records</h2><p className="muted">Create a patient file for this doctor's independent clinic.</p></div><button className="primary" onClick={()=>setOpen(!open)}><Plus size={16}/>{open?'Close intake':'Register patient'}</button></div>
    {open && <form className="feature-card form-grid" onSubmit={submit}><h3>New patient intake</h3><label>Full name<input required value={form.name} onChange={e=>set('name',e.target.value)}/></label><label>Age<input type="number" min="0" max="120" value={form.age} onChange={e=>set('age',e.target.value)}/></label><label>Phone<input value={form.phone} onChange={e=>set('phone',e.target.value)}/></label><label>Email for patient portal<input type="email" value={form.email} onChange={e=>set('email',e.target.value)}/></label><label>Gender<select value={form.gender} onChange={e=>set('gender',e.target.value)}><option>Not stated</option><option>Female</option><option>Male</option><option>Other</option></select></label><label>Allergies<input value={form.allergies} onChange={e=>set('allergies',e.target.value)}/></label><label className="wide-field">Previous medical history<textarea rows="2" value={form.history} onChange={e=>set('history',e.target.value)}/></label><label className="wide-field">Current medications<textarea rows="2" value={form.currentMedications} onChange={e=>set('currentMedications',e.target.value)}/></label><label>Portal password (8+ characters)<input type="password" minLength="8" value={form.portalPassword} onChange={e=>set('portalPassword',e.target.value)} placeholder="Optional — create patient login"/></label><label className="consent-line"><input type="checkbox" checked={form.communicationConsent} onChange={e=>set('communicationConsent',e.target.checked)}/> Patient consents to clinic follow-up messages</label>{error&&<div className="speech-error wide-field">{error}</div>}<div className="actions wide-field"><button className="primary" disabled={saving}>{saving?'Saving…':'Save patient'}</button></div></form>}
    <div className="search"><Search/><span>{patients.length} patient record(s)</span></div><PatientTable patients={patients} onSelect={onSelect}/>
  </div>;
}

function AppointmentsWorkspace({patients,appointments,onRefresh}) {
  const [open,setOpen]=useState(false),[error,setError]=useState(''),[forecast,setForecast]=useState(null),[forecastError,setForecastError]=useState(''),[loadingForecast,setLoadingForecast]=useState(false);
  const [form,setForm]=useState({patientId:'',date:new Date().toISOString().slice(0,10),time:'09:00',reason:''});
  const [location,setLocation]=useState({lat:'',lon:''});
  async function submit(e){e.preventDefault();setError('');try{await api.post('/appointments',form);setOpen(false);setForm(old=>({...old,reason:''}));await onRefresh();}catch(err){setError(err.response?.data?.error||err.message);}}
  async function getForecast(){setLoadingForecast(true);setForecastError('');try{const params=new URLSearchParams();if(location.lat&&location.lon){params.set('lat',location.lat);params.set('lon',location.lon);}const response=await api.get(`/forecast?${params.toString()}`);setForecast(response.data);}catch(err){setForecastError(err.response?.data?.error||err.message);}finally{setLoadingForecast(false);}}
  async function updateStatus(item,status){try{await api.put(`/records/appointment/${encodeURIComponent(item.id)}`,{status});await onRefresh();}catch(err){setError(err.response?.data?.error||err.message);}}
  return <div className="panel"><div className="panel-head"><div><h2>Appointment scheduling</h2><p className="muted">Book and manage appointments for this doctor's clinic.</p></div><button className="primary" onClick={()=>setOpen(!open)}><Plus size={16}/>New appointment</button></div>
    {open&&<form className="feature-card form-grid" onSubmit={submit}><h3>Book appointment</h3><label>Patient<select required value={form.patientId} onChange={e=>setForm({...form,patientId:e.target.value})}><option value="">Select patient</option>{patients.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Date<input required type="date" value={form.date} onChange={e=>setForm({...form,date:e.target.value})}/></label><label>Time<input required type="time" value={form.time} onChange={e=>setForm({...form,time:e.target.value})}/></label><label>Reason for visit<input required value={form.reason} onChange={e=>setForm({...form,reason:e.target.value})}/></label>{error&&<div className="speech-error wide-field">{error}</div>}<div className="actions wide-field"><button className="primary">Save appointment</button></div></form>}
    <div className="feature-card"><h3>AI appointment demand planning</h3><p className="muted">Uses this clinic's recent appointment history and, when coordinates are entered, a public weather forecast.</p><div className="form-grid"><label>Clinic latitude<input value={location.lat} onChange={e=>setLocation({...location,lat:e.target.value})} placeholder="e.g. 24.86"/></label><label>Clinic longitude<input value={location.lon} onChange={e=>setLocation({...location,lon:e.target.value})} placeholder="e.g. 67.00"/></label></div><button className="secondary" onClick={getForecast} disabled={loadingForecast}>{loadingForecast?<><LoaderCircle className="spin" size={15}/> Analysing…</>:'Generate demand outlook'}</button>{loadingForecast&&<AIWorkingIndicator title="Calculating clinic demand outlook…" detail="Checking appointment patterns and the optional weather forecast." />}{forecastError&&<div className="speech-error">{forecastError}</div>}{forecast&&<div className="forecast-output"><b>Next-day planning estimate: {forecast.baselineNextDay} appointments</b><small>Based on {forecast.sampleAppointments} recorded appointments · {forecast.weekday}</small><p>{forecast.weatherSignal}</p>{forecast.weather&&<small>Forecast minimum temperatures: {forecast.weather.min?.join(', ')}°C · Rain probabilities: {forecast.weather.rainProbability?.join(', ')}%</small>}<small>{forecast.limitations}</small></div>}</div>
    <h3>Scheduled appointments</h3>{appointments.map(item=><div className="appointment" key={item.id}><div className="time">{item.time}</div><div className="grow"><b>{item.patient}</b><small>{item.reason} · {item.date}</small></div><select className="status-select" value={item.status} onChange={e=>updateStatus(item,e.target.value)}><option>Upcoming</option><option>Confirmed</option><option>Completed</option><option>Cancelled</option><option>No-show</option></select></div>)}
  </div>;
}

function LabsWorkspace({patients,labs,onRefresh,doctorCanRelease}) {
  const [open,setOpen]=useState(false),[form,setForm]=useState({patientId:'',test:'Complete Blood Count',priority:'Routine',clinicalReason:''}),[error,setError]=useState('');
  async function submit(e){e.preventDefault();setError('');try{await api.post('/labs',form);setOpen(false);await onRefresh();}catch(err){setError(err.response?.data?.error||err.message);}}
  async function update(item,changes){try{await api.put(`/records/lab/${encodeURIComponent(item.id)}`,changes);await onRefresh();}catch(err){setError(err.response?.data?.error||err.message);}}
  return <div className="panel"><div className="panel-head"><div><h2>Lab & hospital resource coordination</h2><p className="muted">Create investigation requests and track samples and report readiness.</p></div><button className="primary" onClick={()=>setOpen(!open)}><Plus size={16}/>Request test</button></div>
    <div className="integration-note">Hospital LIS / radiology connection: local coordination mode. A real hospital connection needs that hospital's approved API, credentials and test catalogue.</div>
    {open&&<form className="feature-card form-grid" onSubmit={submit}><h3>New laboratory request</h3><label>Patient<select required value={form.patientId} onChange={e=>setForm({...form,patientId:e.target.value})}><option value="">Select patient</option>{patients.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Investigation<select value={form.test} onChange={e=>setForm({...form,test:e.target.value})}>{['Complete Blood Count','Blood Glucose','Liver Function Tests','Renal Function Tests','Urine Routine Examination','Chest X-ray','ECG','Other / specialist investigation'].map(x=><option key={x}>{x}</option>)}</select></label><label>Priority<select value={form.priority} onChange={e=>setForm({...form,priority:e.target.value})}><option>Routine</option><option>Urgent</option></select></label><label>Clinical reason<input value={form.clinicalReason} onChange={e=>setForm({...form,clinicalReason:e.target.value})}/></label>{error&&<div className="speech-error wide-field">{error}</div>}<div className="actions wide-field"><button className="primary">Create request</button></div></form>}
    {labs.map(item=><LabRequestCard key={item.id} item={item} onUpdate={update} doctorCanRelease={doctorCanRelease}/>) }
    {labs.length===0&&<p className="muted">No laboratory requests yet.</p>}
  </div>;
}
function LabRequestCard({item,onUpdate,doctorCanRelease}){const [result,setResult]=useState(item.result||'');return <div className="feature-card"><div className="panel-head"><div><b>{item.test} · {item.patient}</b><small className="muted">{item.id} · {item.date} · {item.priority||'Routine'}</small></div><span className="pill blue">{item.status}</span></div><p className="muted">{item.clinicalReason||'No reason supplied.'}</p><label>Report result / external report summary<textarea rows="2" value={result} onChange={e=>setResult(e.target.value)} placeholder="Enter report text or result reference after the lab returns it."/></label><div className="actions"><button className="secondary" onClick={()=>onUpdate(item,{result,status:'Processing'})}>Save / mark processing</button>{doctorCanRelease&&<button className="primary" onClick={()=>onUpdate(item,{result,status:'Report Ready',resultReadyAt:new Date().toISOString()})} disabled={!result.trim()}>Doctor review & release report</button>}</div>{!doctorCanRelease&&<small className="muted">Only the doctor can release a completed result to the patient portal.</small>}</div>}

function FollowupsWorkspace({patients,followups,onRefresh}) {
 const [open,setOpen]=useState(false),[form,setForm]=useState({patientId:'',due:new Date().toISOString().slice(0,10),channel:'WhatsApp',message:''}),[error,setError]=useState(''),[busyId,setBusyId]=useState('');
 async function submit(e){e.preventDefault();setError('');try{await api.post('/followups',form);setOpen(false);await onRefresh();}catch(err){setError(err.response?.data?.error||err.message);}}
 async function send(item){setBusyId(item.id);setError('');try{const response=await api.post(`/followups/${encodeURIComponent(item.id)}/send`);await onRefresh();if(!response.data.delivery.sent)alert(response.data.delivery.detail);}catch(err){setError(err.response?.data?.error||err.message);}finally{setBusyId('');}}
 return <div className="panel"><div className="panel-head"><div><h2>Follow-up & patient messaging</h2><p className="muted">Schedule due-date reminders; outbound delivery requires patient opt-in and provider credentials.</p></div><button className="primary" onClick={()=>setOpen(!open)}><Plus size={16}/>Schedule follow-up</button></div>
  <div className="integration-note">Automatic dispatch is disabled by default. Configure an approved WhatsApp Cloud API, Twilio SMS or SMTP account and enable AUTO_FOLLOWUP_ENABLED only after testing consent and message templates.</div>
  {open&&<form className="feature-card form-grid" onSubmit={submit}><h3>Schedule patient follow-up</h3><label>Patient<select required value={form.patientId} onChange={e=>setForm({...form,patientId:e.target.value})}><option value="">Select patient</option>{patients.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Due date<input type="date" required value={form.due} onChange={e=>setForm({...form,due:e.target.value})}/></label><label>Channel<select value={form.channel} onChange={e=>setForm({...form,channel:e.target.value})}><option>WhatsApp</option><option>SMS</option><option>Email</option></select></label><label className="wide-field">Message<textarea rows="2" value={form.message} onChange={e=>setForm({...form,message:e.target.value})} placeholder="Leave blank to use the default reminder."/></label>{error&&<div className="speech-error wide-field">{error}</div>}<div className="actions wide-field"><button className="primary">Save follow-up</button></div></form>}
  {followups.map(item=><div className="appointment" key={item.id}><Bell/><div className="grow"><b>{item.patient}</b><small>Due {item.due} · {item.channel} · {item.status}</small></div><button className="secondary" onClick={()=>send(item)} disabled={busyId===item.id}>{busyId===item.id?'Sending…':'Send reminder'}</button></div>)}{followups.length===0&&<p className="muted">No follow-ups scheduled.</p>}{error&&<div className="speech-error">{error}</div>}
 </div>;
}

function TeamWorkspace({assistants,onRefresh}){const [form,setForm]=useState({name:'',email:'',password:''}),[open,setOpen]=useState(false),[error,setError]=useState('');async function submit(e){e.preventDefault();setError('');try{await api.post('/team/assistants',form);setForm({name:'',email:'',password:''});setOpen(false);await onRefresh();}catch(err){setError(err.response?.data?.error||err.message);}}return <div className="panel"><div className="panel-head"><div><h2>Doctor's assistants</h2><p className="muted">Each assistant account is linked to this doctor's clinic and data.</p></div><button className="primary" onClick={()=>setOpen(!open)}><Plus size={16}/>Add assistant</button></div>{open&&<form className="feature-card form-grid" onSubmit={submit}><label>Name<input required value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label><label>Email<input required type="email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})}/></label><label>Temporary password<input required minLength="8" type="password" value={form.password} onChange={e=>setForm({...form,password:e.target.value})}/></label>{error&&<div className="speech-error wide-field">{error}</div>}<button className="primary">Create assistant account</button></form>}{assistants.map(a=><div className="appointment" key={a.email}><UserRound/><div className="grow"><b>{a.name}</b><small>{a.email} · Dedicated clinic: {a.doctorId}</small></div><span className="pill green">Assistant</span></div>)}{assistants.length===0&&<p className="muted">No assistant accounts yet.</p>}</div>}

function PatientPortal({user,onLogout}) {
  const [data,setData]=useState(null),[error,setError]=useState('');
  const refresh=()=>api.get('/patient/portal').then(r=>setData(r.data)).catch(e=>setError(e.response?.data?.error||e.message));
  useEffect(()=>{refresh();},[]);
  return <div className="patient-portal"><header className="portal-header"><div className="brand"><HeartPulse/> CarePilot <span>AI</span></div><div><b>{user.name}</b><small>Patient portal</small></div><button className="secondary" onClick={onLogout}>Sign out</button></header><main className="portal-main"><h1>Your health portal</h1><p className="muted">View your clinic appointments, approved notes and released reports. You can also submit prescription or report images for your clinic to review.</p>{error&&<div className="speech-error">{error}</div>}{!data&& !error&&<AIWorkingIndicator title="Loading your secure patient records…" detail="Fetching only the records connected to your portal account." />}{data&&<><div className="feature-card"><h2>{data.patient.name}</h2><p>Patient ID: {data.patient.id} · Allergies: {data.patient.allergies||'Not stated'}</p></div><div className="portal-grid"><section className="feature-card"><h3>Appointments</h3>{data.appointments.map(a=><p key={a.id}>{a.date} · {a.time} — {a.reason} ({a.status})</p>)}{!data.appointments.length&&<small>No appointments listed.</small>}</section><section className="feature-card"><h3>Laboratory reports</h3>{data.reports.map(r=><div key={r.id}><b>{r.test}</b><p>{r.result}</p></div>)}{!data.reports.length&&<small>No released reports yet.</small>}</section><section className="feature-card"><h3>Doctor-approved notes</h3>{data.notes.map(n=><div key={n.id}><b>{n.patient}</b><p className="portal-note">{n.content}</p></div>)}{!data.notes.length&&<small>No approved notes shared yet.</small>}</section><section className="feature-card"><h3>Follow-ups</h3>{data.followups.map(f=><p key={f.id}>{f.due} · {f.status}</p>)}{!data.followups.length&&<small>No follow-ups currently listed.</small>}</section></div><section className="feature-card portal-upload"><h3>Submit a prescription or report image</h3><p className="muted">The image is analysed for visible text and then submitted to your doctor for review. This is not an emergency service.</p><MedicalImageAssistant patient={data.patient} patients={[]} portal onSaved={refresh} /></section><section className="feature-card"><h3>Uploaded document submissions</h3>{(data.documents||[]).map(doc=><div className="document-row" key={doc.id}><div><b>{doc.documentType} · {doc.sourceName}</b><p>{doc.summary}</p><small>{new Date(doc.createdAt).toLocaleString()} · {doc.status}</small></div><span className="pill amber">{doc.status}</span></div>)}{!(data.documents||[]).length&&<small>No documents submitted yet.</small>}</section></>}</main></div>;
}



function AIWorkingIndicator({ title = 'CarePilot AI is working…', detail = 'Analysing the supplied information.' }) {
  return <div className="ai-working" role="status" aria-live="polite"><div className="ai-working-icon"><LoaderCircle className="spin" size={20} /></div><div className="grow"><b>{title}</b><small>{detail}</small><div className="ai-progress"><span /></div></div></div>;
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('The selected image could not be read.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const comma = dataUrl.indexOf(',');
      if (comma < 0) return reject(new Error('The selected image is not valid.'));
      resolve(dataUrl.slice(comma + 1));
    };
    reader.readAsDataURL(file);
  });
}

function MedicalImageAssistant({ patient, patients = [], portal = false, onSaved }) {
  const [file,setFile]=useState(null),[busy,setBusy]=useState(false),[stage,setStage]=useState(''),[error,setError]=useState(''),[analysis,setAnalysis]=useState(null),[saved,setSaved]=useState(null);
  const [patientId,setPatientId]=useState(patient?.id || '');
  useEffect(()=>{setPatientId(patient?.id || '');},[patient?.id]);
  async function analyseImage(){
    if(!file || (!portal && !patientId))return;
    if(file.size > 6 * 1024 * 1024){setError('This image is larger than 6 MB. Please resize it or choose a clearer compressed image.');return;}
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)){setError('Please choose a JPG, PNG or WEBP image.');return;}
    setBusy(true);setError('');setAnalysis(null);setSaved(null);
    try{
      setStage('Reading the image and preparing a secure upload…');
      const imageBase64=await fileToBase64(file);
      setStage('Sending the image to CarePilot Vision…');
      const result=await api.post('/ai/image',{patientId:portal?undefined:patientId,imageBase64,mimeType:file.type},{timeout:180000});
      setStage('Structuring readable medicines, report values and uncertain handwriting…');
      setAnalysis(result.data.analysis);
      setStage('Image analysis complete. Verify every field against the original.');
    }catch(e){setError(e.response?.data?.error || e.response?.data?.detail || e.message || 'Image analysis failed.');setStage('Image analysis failed.');}
    finally{setBusy(false);}
  }
  async function saveForReview(){
    if(!analysis)return;
    setBusy(true);setError('');setStage('Saving extracted fields to the patient document inbox…');
    try{
      const result=await api.post('/documents',{patientId:portal?undefined:patientId,sourceName:file?.name||'Patient image upload',analysis});
      setSaved(result.data);setStage('Submitted successfully. The image bytes were discarded; extracted fields are awaiting review.');setFile(null);onSaved?.();
    }catch(e){setError(e.response?.data?.error||e.message||'Could not save the document for review.');setStage('Submission failed.');}
    finally{setBusy(false);}
  }
  return <div className="image-assistant">
    {!portal && <label>Attach to patient<select value={patientId} onChange={e=>setPatientId(e.target.value)} disabled={busy}><option value="">Choose patient</option>{patients.map(p=><option key={p.id} value={p.id}>{p.name} · {p.id}</option>)}</select></label>}
    <label className="image-drop"><UploadCloud size={22}/><b>Choose prescription, lab report, referral or clinical image</b><small>JPG, PNG or WEBP · maximum 6 MB · clear, well-lit photo recommended</small><input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e=>{const next=e.target.files?.[0]||null;setAnalysis(null);setSaved(null);setError('');if(next && next.size > 6 * 1024 * 1024){setFile(null);setError('This image is larger than 6 MB. Please choose a smaller image.');return;}setFile(next);}} /></label>
    {file&&<div className="selected-file"><FileImage size={16}/><span>{file.name} · {(file.size/1024/1024).toFixed(2)} MB</span><button className="iconbtn" type="button" onClick={()=>setFile(null)} disabled={busy}><X size={15}/></button></div>}
    <div className="actions"><button className="primary" type="button" onClick={analyseImage} disabled={!file||busy||(!portal&&!patientId)}>{busy?<LoaderCircle className="spin" size={15}/>:<Sparkles size={15}/>} Analyse image with AI</button>{analysis&&<button className="secondary" type="button" onClick={saveForReview} disabled={busy||Boolean(saved)}><CheckCircle size={15}/> {portal?'Submit to my doctor':'Save to patient chart'}</button>}</div>
    {busy&&<AIWorkingIndicator title={stage || 'CarePilot Vision is analysing the image…'} detail="Reading printed text and handwriting. Unclear fields will be flagged instead of guessed."/>}
    {stage&&!busy&&<p className="small-note">{stage}</p>}
    {error&&<div className="speech-error"><AlertCircle size={15}/>{error}</div>}
    {saved&&<div className="safe">Submitted: {saved.documentType} · {saved.status}. The original image is not retained by this application; extracted text remains for doctor review.</div>}
    {analysis&&<div className="vision-result"><div className="section-title-row"><div><h4>{analysis.documentType || 'Medical document'} detected</h4><p className="muted">{analysis.summary || 'Review the extracted content below.'}</p></div><span className="pill amber">Review required</span></div>
      {analysis.extractedText&&<><b>Recognised text</b><pre>{analysis.extractedText}</pre></>}
      {Array.isArray(analysis.medications)&&analysis.medications.length>0&&<><b>Prescription details detected</b><div className="table-wrap"><table><thead><tr><th>Medicine</th><th>Strength</th><th>Dose / route</th><th>Frequency / duration</th><th>Confidence</th></tr></thead><tbody>{analysis.medications.map((m,i)=><tr key={i}><td>{m.name||'Unclear'}</td><td>{m.strength||'Not legible'}</td><td>{[m.dose,m.route].filter(Boolean).join(' / ')||'Not legible'}</td><td>{[m.frequency,m.duration].filter(Boolean).join(' / ')||'Not legible'}</td><td>{m.confidence??'—'}</td></tr>)}</tbody></table></div></>}
      {Array.isArray(analysis.labValues)&&analysis.labValues.length>0&&<><b>Lab values detected</b><div className="table-wrap"><table><thead><tr><th>Test</th><th>Value</th><th>Unit</th><th>Reference range</th><th>Flag</th></tr></thead><tbody>{analysis.labValues.map((m,i)=><tr key={i}><td>{m.test}</td><td>{m.value}</td><td>{m.unit}</td><td>{m.referenceRange}</td><td>{m.flag}</td></tr>)}</tbody></table></div></>}
      {Array.isArray(analysis.uncertainFields)&&analysis.uncertainFields.length>0&&<div className="uncertain-box"><b>Needs manual verification</b>{analysis.uncertainFields.map((item,i)=><p key={i}>{typeof item==='string'?item:JSON.stringify(item)}</p>)}</div>}
      <p className="safe">{analysis.safetyNote || 'AI extraction can misread handwriting, names, strengths and doses. Compare every detail with the original image. This is not a prescription or diagnosis.'}</p>
    </div>}
  </div>;
}

function DocumentReviewInbox({ documents = [], onRefresh, role }) {
  const pending=documents.filter(doc=>doc.status==='Needs doctor review'||doc.status==='Patient submitted');
  const [busyId,setBusyId]=useState(''),[error,setError]=useState('');
  async function approve(id){setBusyId(id);setError('');try{await api.put(`/documents/${id}/review`,{reviewNote:'Extracted fields checked against the original source document.'});onRefresh?.();}catch(e){setError(e.response?.data?.error||e.message);}finally{setBusyId('');}}
  if(!pending.length)return <div className="panel"><h3>Document review inbox</h3><p className="muted">No uploaded medical images are waiting for doctor review.</p></div>;
  return <div className="panel"><h3>Document review inbox</h3><p className="muted">Documents submitted by assistants or patients. Review the original document with the patient before accepting extracted information.</p>{error&&<div className="speech-error">{error}</div>}{pending.map(doc=><div className="document-row" key={doc.id}><div className="grow"><b>{doc.documentType} · {doc.patient}</b><p>{doc.summary}</p><small>{doc.sourceName} · {doc.status}</small>{doc.uncertainFields?.length>0&&<small className="review-reason">{doc.uncertainFields.length} field(s) need verification.</small>}</div>{role==='doctor'&&<button className="secondary" onClick={()=>approve(doc.id)} disabled={busyId===doc.id}>{busyId===doc.id?<LoaderCircle className="spin" size={14}/>:<CheckCircle size={14}/>} Mark reviewed</button>}</div>)}</div>;
}



createRoot(document.getElementById('root')).render(<App />);
