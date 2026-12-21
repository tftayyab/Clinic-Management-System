import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import {
  LayoutDashboard, Users, CalendarDays, Brain, Activity, Bell, FlaskConical,
  Menu, LogOut, Plus, Search, Mic, CheckCircle, TrendingUp, HeartPulse,
  ChevronRight, ShieldCheck, AlertCircle, ClipboardList, X, Check, UserRound,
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
      <span>Text updates after each finalized 5-second clip</span>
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
  const [ai, setAi] = useState('');
  const [aiError, setAiError] = useState('');
  const [transcript, setTranscript] = useState('');
  const [segments, setSegments] = useState([]);
  const [selected, setSelected] = useState(null);
  const [login, setLogin] = useState({ email: 'doctor@carepilot.demo', password: 'CarePilot123!' });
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
  const latestTranscriptRef = useRef('');
  const latestSegmentsRef = useRef([]);
  const transcriptEditedRef = useRef(false);
  const handledCompletionRef = useRef(new Set());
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
  useEffect(() => { if (token) loadVoiceStatus(); }, [token]);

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
    setBusy(true);
    setAi('');
    setAiError('');
    try {
      const response = await api.post(`/ai/${task}`, { text, patient: patientSnapshot });
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
      setAi(response.data.result || 'No response was returned.');
    } catch (error) {
      if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return;
      setAiError(error.response?.data?.error || error.message || 'AI request failed.');
    } finally {
      if (expectedGeneration === sessionGenerationRef.current) setBusy(false);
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
        setSpeechStatus(`Transcribing audio clip ${clipId + 1}…`);
        const result = await speechRequest('/api/speech/api/transcribe', { method: 'POST', body: form });
        if (expectedGeneration !== sessionGenerationRef.current || localStorage.getItem('token') !== expectedToken) return { ok: false, cancelled: true };
        const clipSegments = (Array.isArray(result.segments) ? result.segments : []).map((segment, index) => ({
          ...segment,
          id: `clip-${clipId}-${segment.id || index}`,
          start: Number(offsetSeconds) + Number(segment.start || 0),
          end: Number(offsetSeconds) + Number(segment.end || 0),
        }));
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
        if (combined.length) await refreshConsultationAnalysis(combined, false, expectedGeneration, expectedToken);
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
      await generateNotesAfterStop({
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
    }, 5000);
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
      await generateNotesAfterStop({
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
    invalidateDraft('Transcript segment changed. Regenerate the clinical note before approving it.');
    const next = segments.map((segment, currentIndex) => currentIndex === index ? { ...segment, ...changes } : segment);
    latestSegmentsRef.current = next;
    setSegments(next);
    const combined = next.map(segment => segment.text).filter(Boolean).join(' ');
    latestTranscriptRef.current = combined;
    transcriptEditedRef.current = false;
    setTranscript(combined);
    if (Object.prototype.hasOwnProperty.call(changes, 'speaker')) refreshConsultationAnalysis(next, false);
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
    const measurementRows = (analysis?.measurements || measurements).map(item =>
      `- ${item.type}: ${item.value} ${item.unit}; original phrase: “${item.sourceText}”; ${item.needsReview ? 'needs doctor verification' : 'extracted value; verify against source'}`
    );
    const actionRows = (analysis?.suggestions || actions).filter(item => item.status !== 'Dismissed by doctor').map(item =>
      `- ${item.action} [${item.status || 'Suggested'}] — ${item.reason}`
    );
    const patientRecord = selected ? { id: selected.id, name: selected.name, age: selected.age, gender: selected.gender, allergies: selected.allergies, medicalHistory: selected.history } : null;
    return [
      'PATIENT RECORD CONTEXT (use only supplied details; do not infer missing facts):',
      patientRecord ? JSON.stringify(patientRecord) : 'No patient selected.',
      'CONSULTATION TRANSCRIPT WITH SPEAKER LABELS:',
      formatTranscriptForNotes(sourceSegments),
      'DOCTOR-SPOKEN MEASUREMENTS (unverified; do not add missing values):',
      measurementRows.length ? measurementRows.join('\n') : 'None extracted.',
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
      if (expectedGeneration === sessionGenerationRef.current) setBusy(false);
    }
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
      // 5-second timer has already stopped this clip, let that pending event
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
    setMeasurements(previous => previous.map(item => item.id === id
      ? { ...item, ...changes, needsReview: true, reviewReason: 'Edited by doctor; confirm before note approval.' }
      : item));
  }

  function confirmAction(key) {
    invalidateDraft('Checklist review changed. Regenerate the clinical note before approving it.');
    handledCompletionRef.current.add(key);
    setActions(previous => previous.map(item => item.key === key ? { ...item, status: 'Completed by doctor' } : item));
    setCompletionCandidates(previous => previous.filter(item => item.key !== key));
  }

  function dismissAction(key) {
    invalidateDraft('Checklist review changed. Regenerate the clinical note before approving it.');
    handledCompletionRef.current.add(key);
    setActions(previous => previous.map(item => item.key === key ? { ...item, status: 'Dismissed by doctor' } : item));
    setCompletionCandidates(previous => previous.filter(item => item.key !== key));
  }

  function confirmMeasurement(id) {
    invalidateDraft('Measurement verified. Regenerate the clinical note before approving it.');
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
          <h1>Welcome back</h1>
          <form onSubmit={signIn}>
            <label>Email</label>
            <input value={login.email} onChange={event => setLogin({ ...login, email: event.target.value })} />
            <label>Password</label>
            <input type="password" value={login.password} onChange={event => setLogin({ ...login, password: event.target.value })} />
            <button className="primary full">Sign in</button>
          </form>
          <small>Demo: doctor@carepilot.demo · CarePilot123!</small>
        </div>
      </div>
    );
  }

  const nav = [
    ['Dashboard', LayoutDashboard], ['Patients', Users], ['Appointments', CalendarDays],
    ['AI Scribe', Mic], ['Clinical Assistant', Brain], ['Lab & Reports', FlaskConical],
    ['Follow-ups', Bell], ['Analytics', TrendingUp],
  ];
  const filtered = data.patients.filter(patient => patient.name.toLowerCase().includes(query.toLowerCase()));
  const activeActions = actions.filter(item => item.status !== 'Dismissed by doctor');
  const hasUnreviewedMeasurements = measurements.some(item => item.needsReview);

  return (
    <div className="app">
      <aside className={mobile ? 'sidebar open' : 'sidebar'}>
        <div className="brand"><HeartPulse /> CarePilot <span>AI</span></div>
        <div className="clinic">DOCTOR WORKSPACE</div>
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
          <div><b>{tab}</b><small>Monday · Clinic overview</small></div>
          <div className="header-right"><span className="status-dot" /> System online <div className="avatar">{user?.name?.[0] || 'D'}</div></div>
        </header>

        <section className="content">
          {tab === 'Dashboard' && <>
            <div className="welcome">
              <div><p className="eyebrow">YOUR CLINIC AT A GLANCE</p><h1>Good morning, {user?.name?.split(' ')[0]}</h1><p className="muted">Here is what is happening at your clinic today.</p></div>
              <button className="primary" onClick={() => setTab('AI Scribe')}><Plus size={17} /> New consultation</button>
            </div>
            <div className="stats">
              <Stat icon={Users} label="Total patients" value={data.patients.length} sub="Patient records" />
              <Stat icon={CalendarDays} label="Appointments today" value={data.appointments.length} sub="Scheduled visits" />
              <Stat icon={FlaskConical} label="Reports pending" value={data.labs.filter(item => item.status !== 'Report Ready').length} sub="Hospital requests" />
              <Stat icon={TrendingUp} label="Revenue (sample)" value={`Rs ${data.transactions.reduce((sum, item) => sum + item.amount, 0).toLocaleString()}`} sub="Recorded consultations" />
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
                <div className="ai-icon"><Brain /></div><h3>AI clinic assistant</h3>
                <p className="muted">Draft consultation notes, summarize patient history, and review possible investigations.</p>
                <button className="primary" onClick={() => setTab('AI Scribe')}>Open AI Scribe <ChevronRight size={16} /></button>
                <div className="safe">AI suggestions are drafts. Doctor approval is required.</div>
              </div>
            </div>
            <div className="panel"><div className="panel-head"><h3>Recent patients</h3><button className="link" onClick={() => setTab('Patients')}>All patients <ChevronRight size={15} /></button></div><PatientTable patients={data.patients.slice(0, 4)} onSelect={patient => { selectPatient(patient); setTab('Clinical Assistant'); }} /></div>
          </>}

          {tab === 'Patients' && <div className="panel">
            <div className="panel-head"><div><h2>Patients</h2><p className="muted">Your clinic's patient records</p></div><button className="primary" onClick={() => alert('Patient creation is not part of this existing prototype.') }><Plus size={16} /> Add patient</button></div>
            <div className="search"><Search /><input placeholder="Search patients..." value={query} onChange={event => setQuery(event.target.value)} /></div>
            <PatientTable patients={filtered} onSelect={patient => { selectPatient(patient); setTab('Clinical Assistant'); }} />
          </div>}

          {tab === 'Appointments' && <div className="panel">
            <div className="panel-head"><div><h2>Appointments</h2><p className="muted">Manage your daily schedule</p></div><button className="primary" onClick={() => alert('Appointment creation is not part of this existing prototype.') }><Plus size={16} /> New appointment</button></div>
            {data.appointments.map(appointment => <div key={appointment.id || appointment.patient || appointment.time} className="appointment"><div className="time">{appointment.time}</div><div className="grow"><b>{appointment.patient}</b><small>{appointment.reason} · {appointment.date}</small></div><span className="pill blue">{appointment.status}</span></div>)}
          </div>}

          {tab === 'AI Scribe' && <>
            <div className="panel">
              <div className="panel-head"><div><h2>AI Medical Scribe</h2><p className="muted">Record a consented consultation, review speaker labels, then prepare a clinical note.</p></div><span className="pill green">Doctor review required</span></div>

              <div className="voice-enrollment">
                <div className="voice-head"><div className="voice-icon"><UserRound size={19} /></div><div className="grow"><b>Doctor voice enrollment</b><small>Record about 10 seconds of your natural speaking voice to enable voice-based speaker matching.</small></div><span className={`pill ${voiceEnrolled && voiceAvailable ? 'green' : 'blue'}`}>{voiceAvailable ? (voiceEnrolled ? 'Enrolled' : 'Ready to enroll') : (voiceStatus.startsWith('Checking') ? 'Checking' : 'Unavailable')}</span></div>
                <div className="voice-status"><span className="status-dot" />{voiceStatus}</div>
                <label className="consent-line"><input type="checkbox" checked={voiceConsent} onChange={event => setVoiceConsent(event.target.checked)} disabled={enrolling || recording || startingRecording} /> I consent to creating and storing a private voice embedding for speaker matching.</label>
                <div className="actions left-actions"><button className="secondary" disabled={enrolling || recording || startingRecording || finalizing || !voiceConsent || !voiceAvailable} onClick={enrollDoctorVoice}><Mic size={16} />{enrolling ? 'Recording / enrolling…' : voiceEnrolled ? 'Re-enroll my voice (10 sec)' : 'Enroll my voice (10 sec)'}</button><span className="small-note">The raw enrollment recording is discarded after processing. The embedding stays on this runtime's private disk.</span></div>
              </div>

              <label>Select patient</label>
              <select value={selected?.id || ''} onChange={event => selectPatient(data.patients.find(patient => patient.id === event.target.value) || null)} disabled={recording || startingRecording || finalizing || enrolling || hasUnfinalizedAudio}>
                <option value="">Choose patient</option>
                {data.patients.map(patient => <option key={patient.id} value={patient.id}>{patient.name}</option>)}
              </select>
              {selected && <div className="selected-patient"><b>{selected.name}</b><span>{selected.id} · Age {selected.age} · {selected.gender}</span><small>Allergies: {selected.allergies || 'Not stated'}</small></div>}

              <div className="privacy-notice"><ShieldCheck size={17} /><div><b>Patient consent and audio privacy</b><small>Obtain the patient's consent before recording. Audio is sent to this application's speech service for transcription; raw audio files are held temporarily for processing and then discarded. Do not record without consent.</small></div></div>
              <label className="consent-line patient-consent"><input type="checkbox" checked={patientConsent} onChange={event => setPatientConsent(event.target.checked)} disabled={recording || startingRecording} /> I confirm that the selected patient has consented to this consultation recording.</label>

              <div className="scribe-controls">
                <div className="record-state"><span className={recording ? 'record-dot active' : 'record-dot'} /><div><b>{recording ? 'Recording active' : startingRecording ? 'Waiting for microphone permission…' : finalizing ? 'Finalizing consultation…' : speechStatus}</b><small>{recording ? speechStatus : 'Near-live transcription · Urdu and English auto-detection'}</small></div></div>
                <LiveAudioWaveform stream={microphoneStream} active={recording || startingRecording} />
                <div className="actions">
                  <button className="secondary" disabled={recording || startingRecording || finalizing || enrolling || hasUnfinalizedAudio || !selected || !patientConsent} onClick={startMic}><Mic size={16} /> Start Recording</button>
                  <button className="secondary stop-button" disabled={!recording} onClick={stopMic}>Stop Recording</button>
                  {hasUnfinalizedAudio && <button className="secondary" disabled={recording || finalizing} onClick={retryFailedAudio}>Retry failed audio clips</button>}
                  <button className="primary" disabled={busy || !transcript.trim() || recording || finalizing || hasUnfinalizedAudio} onClick={generateNotesManually}>{busy ? 'Generating…' : 'Generate / regenerate notes'}</button>
                </div>
              </div>
              {speechError && <div className="speech-error" role="alert"><AlertCircle size={16} />{speechError}</div>}
              <div className="consultation-status">{consultationStatus}</div>

              <div className="section-title-row"><h3>{recording ? 'Live consultation transcript' : 'Consultation transcript'}</h3><span className="small-note">Recognized text appears here after each 5-second audio clip is sent to Whisper. Edit the text before approving the note. For speaker labels, edit individual segments below; changing the full text clears the old segment attribution.</span></div>
              <textarea rows="8" value={transcript} disabled={recording || finalizing || hasUnfinalizedAudio} onChange={event => { const value = event.target.value; setTranscript(value); latestTranscriptRef.current = value; transcriptEditedRef.current = true; setSegments([]); latestSegmentsRef.current = []; setActions([]); setCompletionCandidates([]); handledCompletionRef.current.clear(); setMeasurements([]); latestAnalysisRef.current = null; setAi(''); setAiError(''); setAnalysisSource('The full transcript was edited. Previous speaker labels, measurements, and checklist suggestions were cleared because they no longer map reliably to the edited text.'); setConsultationStatus('Transcript edited. Generate a new clinical note and review the updated content.'); }} placeholder="The recognized consultation transcript will appear here. You can also type or correct it manually." />

              {segments.length > 0 && <details className="segment-review">
                <summary>Edit transcript segments and speaker labels ({segments.length})</summary>
                <p className="muted">Correct any voice-match estimate. Short or unclear segments may be marked Uncertain.</p>
                {segments.map((segment, index) => <div className="segment-row" key={segment.id || `${segment.start}-${index}`}>
                  <div className="segment-meta"><span>{Number.isFinite(segment.start) ? `${Math.floor(segment.start / 60).toString().padStart(2, '0')}:${Math.floor(segment.start % 60).toString().padStart(2, '0')}` : '—'}</span><select value={segment.speaker || 'Uncertain'} disabled={recording || finalizing} onChange={event => updateSegment(index, { speaker: event.target.value, speaker_manually_corrected: true })}><option>Doctor</option><option>Patient / other</option><option>Uncertain</option></select><span className="small-note">{segment.speaker_confidence == null ? 'No confident voice match' : `Voice score ${segment.speaker_confidence}`}</span></div>
                  <textarea rows="2" value={segment.text || ''} disabled={recording || finalizing || hasUnfinalizedAudio} onChange={event => updateSegment(index, { text: event.target.value })} onBlur={() => refreshConsultationAnalysis(latestSegmentsRef.current, false)} />
                </div>)}
              </details>}
            </div>

            <div className="panel review-panel">
              <div className="section-title-row"><div><h3><ClipboardList size={18} /> Clinical action checklist</h3><p className="muted">Suggestions for the doctor only — these are not diagnoses, prescriptions, or automatic orders.</p></div><span className="pill blue">Review required</span></div>
              {analysisSource && <p className="small-note">Suggestion source: {analysisSource}. Suggestions are linked to recognized patient statements.</p>}
              {activeActions.length === 0 && <p className="muted">No checklist suggestions yet. They may appear as more patient speech is transcribed.</p>}
              {activeActions.map(item => <div className={`action-row ${item.status === 'Completed by doctor' ? 'action-done' : ''}`} key={item.key}>
                <div className="grow"><b>{item.action}</b><small>{item.reason}</small><span className="small-note">{item.status || 'Suggested'}</span></div>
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

            {(ai || aiError) && <div className="panel ai-result">
              <div className="panel-head"><div><h3>Clinical note draft</h3><p className="muted">Review and edit the note before approving it for the patient record.</p></div><span className="pill green">Not saved</span></div>
              {aiError && <div className="speech-error"><AlertCircle size={16} />{aiError}</div>}
              <textarea className="note-editor" rows="14" value={ai} onChange={event => setAi(event.target.value)} placeholder="The generated draft note will appear here." />
              <div className="safe">AI-generated documentation is not a diagnosis or prescription. Verify all clinical details and approve the final note yourself.</div>
              {hasUnreviewedMeasurements && <div className="speech-error" role="status">Confirm each flagged measurement before approving this note.</div>}
              <div className="actions"><button className="secondary" onClick={() => { setAi(''); setAiError(''); }}>Discard draft</button><button className="primary" disabled={!ai.trim() || busy || finalizing || hasUnreviewedMeasurements || user?.role !== 'doctor' || !selected} onClick={saveNote}><CheckCircle size={16} /> Approve & save note</button></div>
            </div>}
          </>}

          {tab === 'Clinical Assistant' && <div className="panel">
            <h2>Clinical assistant</h2><p className="muted">Patient context and advisory AI support.</p>
            <label>Patient</label><select value={selected?.id || ''} onChange={event => selectPatient(data.patients.find(patient => patient.id === event.target.value) || null)}><option value="">Choose patient</option>{data.patients.map(patient => <option key={patient.id} value={patient.id}>{patient.name}</option>)}</select>
            {selected && <div className="patient-card"><h3>{selected.name}</h3><p>Age {selected.age} · {selected.gender}</p><b>Allergies:</b> {selected.allergies}<p><b>History:</b> {selected.history}</p></div>}
            <label>Current consultation details</label><textarea rows="5" value={transcript} onChange={event => setTranscript(event.target.value)} placeholder="Enter symptoms and consultation context..." />
            <div className="actions"><button className="secondary" disabled={!selected} onClick={() => runAI('history', JSON.stringify(selected), selected)}>Summarize history</button><button className="primary" disabled={!transcript} onClick={() => runAI('recommend')}>Suggest possible tests</button></div>
            {(ai || aiError) && <div className="ai-result"><h3>Advisory result</h3>{aiError && <p className="speech-error">{aiError}</p>}<pre>{ai}</pre><p className="safe">Not a diagnosis or order. Clinician must independently review.</p></div>}
          </div>}

          {tab === 'Lab & Reports' && <div className="panel"><h2>Hospital lab & reports</h2><p className="muted">Track test requests and make completed reports available to patients.</p>{data.labs.map(lab => <div key={lab.id || lab.test} className="appointment"><FlaskConical /><div className="grow"><b>{lab.test} · {lab.patient}</b><small>{lab.id} · {lab.date}</small>{lab.status === 'Report Ready' && <small>{lab.result}</small>}</div><span className="pill green">{lab.status}</span></div>)}</div>}

          {tab === 'Follow-ups' && <div className="panel"><h2>Patient follow-ups</h2><p className="muted">Review due patients and reminder status.</p>{data.followups.map(followup => <div key={followup.id || followup.patient} className="appointment"><Bell /><div className="grow"><b>{followup.patient}</b><small>Due {followup.due} · {followup.channel}</small></div><span className="pill blue">{followup.status}</span><button className="secondary" onClick={() => alert('Reminder queued in prototype. Connect an approved WhatsApp/SMS provider to send real messages.')}>Prepare reminder</button></div>)}</div>}
          {tab === 'Analytics' && <Analytics />}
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

function Analytics() {
  const [totals, setTotals] = useState(null);
  useEffect(() => { api.get('/analytics').then(response => setTotals(response.data)).catch(error => console.error('Analytics could not be loaded:', error.message)); }, []);
  return <div className="panel"><h2>Clinic analytics</h2><p className="muted">A simple view of recorded clinic activity.</p><div className="stats"><Stat icon={TrendingUp} label="Total revenue" value={`Rs ${(totals?.revenue || 0).toLocaleString()}`} sub="Demo transactions" /><Stat icon={Users} label="Paid visits" value={totals?.visits || 0} sub="Recorded transactions" /><Stat icon={Activity} label="Average fee" value={`Rs ${totals?.average || 0}`} sub="Per recorded visit" /></div><p className="safe">Demo data only. Forecasting and month-to-month comparisons need a larger real dataset.</p></div>;
}

createRoot(document.getElementById('root')).render(<App />);
