import { useState, useRef, useCallback, useEffect } from 'react';
import { transcribeDictationAudio } from '../services/aiService';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function mergeDictationText(base: string, transcript: string): string {
  const cleanTranscript = transcript.trim();
  if (!cleanTranscript) return base;
  if (!base.trim()) return cleanTranscript;
  const needsSpace = !/\s$/.test(base);
  return `${base}${needsSpace ? ' ' : ''}${cleanTranscript}`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

interface UseVoiceDictationOptions {
  language: 'en' | 'it';
  currentText: string;
  onTextChange: (nextText: string) => void;
  onError: (message: string) => void;
}

export function useVoiceDictation({
  language,
  currentText,
  onTextChange,
  onError,
}: UseVoiceDictationOptions) {
  const [isDictating, setIsDictating] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);

  const currentTextRef = useRef(currentText);
  currentTextRef.current = currentText;

  const callbacksRef = useRef({ onTextChange, onError });
  callbacksRef.current = { onTextChange, onError };

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const baseTextRef = useRef('');
  const hadSpeechResultRef = useRef(false);
  const abortedRef = useRef(false);
  const transcribeAbortRef = useRef<AbortController | null>(null);

  const releaseMediaStream = useCallback(() => {
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
  }, []);

  const stopDictation = useCallback(
    (options?: { abort?: boolean }) => {
      const shouldAbort = Boolean(options?.abort);
      if (shouldAbort) {
        abortedRef.current = true;
      }

      if (recognitionRef.current) {
        const rec = recognitionRef.current;
        recognitionRef.current = null;
        try {
          if (shouldAbort) {
            rec.abort();
          } else {
            rec.stop();
          }
        } catch {
          // Ignore stop errors
        }
      }

      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore stop errors
        }
      } else {
        releaseMediaStream();
      }

      if (shouldAbort && transcribeAbortRef.current) {
        transcribeAbortRef.current.abort();
        transcribeAbortRef.current = null;
        setIsTranscribing(false);
      }

      setIsDictating(false);
    },
    [releaseMediaStream]
  );

  const startMediaRecorderFallback = useCallback(async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      callbacksRef.current.onError(
        language === 'it'
          ? 'La dettatura vocale non è supportata in questo browser.'
          : 'Voice dictation is not supported in this browser.'
      );
      setIsDictating(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (abortedRef.current) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find(
        (m) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m)
      );
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        mediaRecorderRef.current = null;
        releaseMediaStream();
        setIsDictating(false);

        if (abortedRef.current || chunks.length === 0) {
          return;
        }

        const mimeType = recorder.mimeType || preferredMime || 'audio/webm';
        const blob = new Blob(chunks, { type: mimeType });
        if (blob.size < 256) return;

        setIsTranscribing(true);
        const controller = new AbortController();
        transcribeAbortRef.current = controller;

        try {
          const base64 = await blobToBase64(blob);
          const transcript = await transcribeDictationAudio({
            audioBase64: base64,
            mimeType,
            language,
            signal: controller.signal,
          });
          if (!abortedRef.current && transcript) {
            callbacksRef.current.onTextChange(
              mergeDictationText(baseTextRef.current, transcript)
            );
          }
        } catch (err) {
          if ((err as Error)?.name !== 'AbortError') {
            callbacksRef.current.onError(
              err instanceof Error
                ? err.message
                : language === 'it'
                ? 'Impossibile trascrivere la dettatura.'
                : 'Could not transcribe dictation.'
            );
          }
        } finally {
          transcribeAbortRef.current = null;
          setIsTranscribing(false);
        }
      };

      recorder.start();
      setIsDictating(true);
    } catch (err) {
      releaseMediaStream();
      setIsDictating(false);
      const denied = err instanceof Error && err.name === 'NotAllowedError';
      callbacksRef.current.onError(
        denied
          ? language === 'it'
            ? 'Accesso al microfono negato. Consenti il microfono nel browser.'
            : 'Microphone access denied. Allow microphone permissions in your browser.'
          : err instanceof Error
          ? err.message
          : language === 'it'
          ? 'Impossibile avviare il microfono.'
          : 'Could not start microphone.'
      );
    }
  }, [language, releaseMediaStream]);

  const startDictation = useCallback(() => {
    if (isDictating || isTranscribing) return;
    abortedRef.current = false;
    hadSpeechResultRef.current = false;
    baseTextRef.current = currentTextRef.current;

    const SpeechRecCtor = getSpeechRecognitionCtor();
    if (!SpeechRecCtor) {
      void startMediaRecorderFallback();
      return;
    }

    try {
      const rec = new SpeechRecCtor();
      rec.lang = language === 'it' ? 'it-IT' : 'en-US';
      rec.continuous = true;
      rec.interimResults = true;
      recognitionRef.current = rec;

      rec.onresult = (event) => {
        if (abortedRef.current) return;
        let combined = '';
        for (let i = 0; i < event.results.length; i++) {
          const piece = event.results[i]?.[0]?.transcript || '';
          if (piece) {
            combined += (combined && !/\s$/.test(combined) && !/^\s/.test(piece) ? ' ' : '') + piece;
          }
        }
        if (combined.trim()) {
          hadSpeechResultRef.current = true;
          callbacksRef.current.onTextChange(
            mergeDictationText(baseTextRef.current, combined)
          );
        }
      };

      rec.onerror = (event) => {
        const code = event?.error || '';
        if (code === 'aborted' || code === 'no-speech') {
          return;
        }
        recognitionRef.current = null;
        setIsDictating(false);

        if (code === 'not-allowed' || code === 'audio-capture') {
          callbacksRef.current.onError(
            language === 'it'
              ? 'Accesso al microfono negato. Consenti il microfono nel browser.'
              : 'Microphone access denied. Allow microphone permissions in your browser.'
          );
          return;
        }

        if ((code === 'service-not-allowed' || code === 'network') && !hadSpeechResultRef.current) {
          void startMediaRecorderFallback();
          return;
        }

        callbacksRef.current.onError(
          language === 'it'
            ? 'Dettatura interrotta. Riprova.'
            : 'Dictation stopped unexpectedly. Please try again.'
        );
      };

      rec.onend = () => {
        if (recognitionRef.current === rec) {
          recognitionRef.current = null;
          setIsDictating(false);
        }
      };

      rec.start();
      setIsDictating(true);
    } catch {
      recognitionRef.current = null;
      void startMediaRecorderFallback();
    }
  }, [isDictating, isTranscribing, language, startMediaRecorderFallback]);

  const toggleDictation = useCallback(() => {
    if (isDictating) {
      stopDictation();
    } else if (!isTranscribing) {
      startDictation();
    }
  }, [isDictating, isTranscribing, startDictation, stopDictation]);

  useEffect(() => {
    return () => {
      stopDictation({ abort: true });
    };
  }, [stopDictation]);

  return {
    isDictating,
    isTranscribing,
    toggleDictation,
    stopDictation,
  };
}
