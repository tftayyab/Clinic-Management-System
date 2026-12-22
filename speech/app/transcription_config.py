"""Speech-language modes for CarePilot's faster-whisper service."""

def build_transcription_config(requested_language: str, specialized_codeswitch_model: bool = False) -> dict:
    """Build a conservative config for auto, fixed-language, or mixed speech.

    `auto` detects one language for each short, finalized browser clip. `mixed`
    enables faster-whisper's multilingual decoding across generated model chunks.
    It is best-effort code-switch handling, not word-level language diarization.
    """
    requested = (requested_language or "auto").strip().lower()
    mixed_mode = requested in ("mixed", "multilingual", "code-switch")
    auto_detect_mode = requested in ("auto", "detect")
    language_code = None if (mixed_mode or auto_detect_mode) else requested
    if language_code not in (None, "ur", "en"):
        raise ValueError("Unsupported transcription language. Choose mixed Urdu-English, automatic detection, Urdu, or English.")
    if mixed_mode and specialized_codeswitch_model:
        language_code = "ur"
    return {
        "language": language_code,
        "mixed_mode": mixed_mode,
        "auto_detect_mode": auto_detect_mode,
        "multilingual": bool(mixed_mode and not specialized_codeswitch_model),
        "language_detection_segments": 1,
        "language_detection_threshold": 0.35,
        "beam_size": 5,
        "vad_filter": True,
        "vad_parameters": ({
            "threshold": 0.35,
            "min_speech_duration_ms": 100,
            "min_silence_duration_ms": 320,
            "speech_pad_ms": 260,
        } if mixed_mode and not specialized_codeswitch_model else {
            "min_speech_duration_ms": 100,
            "min_silence_duration_ms": 500,
            "speech_pad_ms": 260,
        }),
        # Keep ordinary auto/fixed-language clips at the Whisper default window.
        # Only experimental mixed mode uses shorter windows for more language changes.
        "chunk_length": 5 if mixed_mode and not specialized_codeswitch_model else None,
        "condition_on_previous_text": False,
        "temperature": 0.0,
        "word_timestamps": False,
    }
