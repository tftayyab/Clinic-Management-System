import unittest

from app.transcription_config import build_transcription_config


class TranscriptionConfigTests(unittest.TestCase):
    def test_mixed_mode_uses_multilingual_chunk_detection(self):
        config = build_transcription_config('mixed')
        self.assertIsNone(config['language'])
        self.assertTrue(config['mixed_mode'])
        self.assertFalse(config['auto_detect_mode'])
        self.assertTrue(config['multilingual'])
        self.assertTrue(config['vad_filter'])
        self.assertEqual(config['chunk_length'], 5)
        self.assertFalse(config['condition_on_previous_text'])

    def test_auto_mode_detects_language_per_finalized_clip(self):
        config = build_transcription_config('auto')
        self.assertIsNone(config['language'])
        self.assertFalse(config['mixed_mode'])
        self.assertTrue(config['auto_detect_mode'])
        self.assertFalse(config['multilingual'])
        self.assertTrue(config['vad_filter'])
        self.assertIsNone(config['chunk_length'])

    def test_urdu_and_english_modes_remain_explicit(self):
        urdu = build_transcription_config('ur')
        english = build_transcription_config('en')
        self.assertEqual(urdu['language'], 'ur')
        self.assertEqual(english['language'], 'en')
        self.assertFalse(urdu['multilingual'])
        self.assertFalse(english['multilingual'])

    def test_specialist_mode_is_not_forced_into_standard_multilingual_decode(self):
        config = build_transcription_config('mixed', specialized_codeswitch_model=True)
        self.assertEqual(config['language'], 'ur')
        self.assertFalse(config['multilingual'])

    def test_invalid_language_is_rejected(self):
        with self.assertRaises(ValueError):
            build_transcription_config('fr')


if __name__ == '__main__':
    unittest.main()
