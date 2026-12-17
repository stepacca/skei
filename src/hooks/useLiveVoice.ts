import { useState, useRef, useCallback, useEffect } from 'react';
import { refreshAuthToken } from '../lib/firebase';
import { publishAIUsageUpdate, type AIUsageSnapshot } from './useAIUsage';
import {
  buildLedgerContextSnapshot,
  executeLedgerToolCall,
  type AIActionCard,
  type LedgerToolBridge,
} from '../utils/ledgerTools';

export type VoiceSessionState = 'idle' | 'connecting' | 'listening' | 'speaking' | 'error';

const SILENCE_DISCONNECT_MS = 30_000;
const MAX_VOICE_DURATION_MS = 5 * 60 * 1000;
const SPEECH_RMS_THRESHOLD = 0.018;
const BARGE_IN_RMS_THRESHOLD = 0.035;

interface UseLiveVoiceOptions {
  ledger: LedgerToolBridge;
  onInputTranscript: (chunk: string, isFinal: boolean) => void;
  onOutputTranscript: (chunk: string, isFinal: boolean) => void;
  onActionCard: (card: AIActionCard) => void;
  onError: (message: string) => void;
  onNotice?: (message: string) => void;
  onVoiceEnded?: () => void;
}

function downsampleTo16k(input: Float32Array, sourceRate: number): Float32Array {
  if (!sourceRate || sourceRate === 16000) return input;
  const ratio = sourceRate / 16000;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    output[i] = count > 0 ? sum / count : input[Math.min(start, input.length - 1)] || 0;
  }
  return output;
}

function float32ToInt16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToInt16Array(base64: string): Int16Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer, 0, Math.floor(bytes.byteLength / 2));
}

export function useLiveVoice(options: UseLiveVoiceOptions) {
  const [voiceState, setVoiceState] = useState<VoiceSessionState>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [voiceSecondsElapsed, setVoiceSecondsElapsed] = useState(0);

  const ledgerRef = useRef(options.ledger);
  const callbacksRef = useRef(options);
  const isMutedRef = useRef(isMuted);

  useEffect(() => {
    ledgerRef.current = options.ledger;
    callbacksRef.current = options;
  }, [options]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const stateRef = useRef<VoiceSessionState>('idle');
  const sessionStartAtRef = useRef<number>(0);
  const lastSpeechAtRef = useRef<number>(0);
  const timerIntervalRef = useRef<number | null>(null);

  const updateState = useCallback((next: VoiceSessionState) => {
    stateRef.current = next;
    setVoiceState(next);
  }, []);

  const clearTimers = useCallback(() => {
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
  }, []);

  const stopQueuedOutput = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Ignore already stopped
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  }, []);

  const playPcmChunk = useCallback(
    (base64Audio: string) => {
      const outCtx = outputCtxRef.current;
      if (!outCtx) return;

      if (outCtx.state === 'suspended') {
        void outCtx.resume();
      }

      const pcm16 = base64ToInt16Array(base64Audio);
      if (pcm16.length === 0) return;

      const audioBuffer = outCtx.createBuffer(1, pcm16.length, 24000);
      const channelData = audioBuffer.getChannelData(0);
      for (let i = 0; i < pcm16.length; i++) {
        channelData[i] = pcm16[i] / 32768;
      }

      const bufferSource = outCtx.createBufferSource();
      bufferSource.buffer = audioBuffer;
      bufferSource.connect(outCtx.destination);

      const now = outCtx.currentTime;
      const startAt = Math.max(now + 0.02, nextStartTimeRef.current);
      nextStartTimeRef.current = startAt + audioBuffer.duration;

      activeSourcesRef.current.add(bufferSource);
      updateState('speaking');
      lastSpeechAtRef.current = Date.now();

      bufferSource.onended = () => {
        activeSourcesRef.current.delete(bufferSource);
        if (activeSourcesRef.current.size === 0 && stateRef.current === 'speaking') {
          lastSpeechAtRef.current = Date.now();
          updateState('listening');
        }
      };

      bufferSource.start(startAt);
    },
    [updateState]
  );

  const stopSession = useCallback(() => {
    const hadStarted = sessionStartAtRef.current > 0;
    clearTimers();
    stopQueuedOutput();

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }

    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {
        // Ignore
      }
      sourceNodeRef.current = null;
    }

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }

    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => undefined);
      inputCtxRef.current = null;
    }

    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => undefined);
      outputCtxRef.current = null;
    }

    if (wsRef.current) {
      try {
        if (
          wsRef.current.readyState === WebSocket.OPEN ||
          wsRef.current.readyState === WebSocket.CONNECTING
        ) {
          wsRef.current.close();
        }
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }

    if (hadStarted) {
      callbacksRef.current.onInputTranscript('', true);
      callbacksRef.current.onOutputTranscript('', true);
    }

    sessionStartAtRef.current = 0;
    lastSpeechAtRef.current = 0;
    setVoiceSecondsElapsed(0);
    setMicLevel(0);
    setIsMuted(false);
    updateState('idle');

    if (hadStarted) {
      window.setTimeout(() => {
        callbacksRef.current.onVoiceEnded?.();
      }, 350);
    }
  }, [clearTimers, stopQueuedOutput, updateState]);

  const startSession = useCallback(async () => {
    if (stateRef.current !== 'idle' && stateRef.current !== 'error') {
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      callbacksRef.current.onError('Microphone capture is not supported in this browser.');
      updateState('error');
      return;
    }

    updateState('connecting');
    setVoiceSecondsElapsed(0);

    try {
      const [stream, idToken] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        }),
        refreshAuthToken().catch(() => null),
      ]);
      streamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      if (inputCtx.state === 'suspended') {
        void inputCtx.resume().catch(() => undefined);
      }
      if (outputCtx.state === 'suspended') {
        void outputCtx.resume().catch(() => undefined);
      }
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live`);
      wsRef.current = ws;

      ws.onopen = () => {
        const snapshot = buildLedgerContextSnapshot(ledgerRef.current);
        ws.send(
          JSON.stringify({
            type: 'init',
            idToken: idToken || undefined,
            ledgerContext: snapshot,
          })
        );
      };

      ws.onmessage = async (event) => {
        let msg: {
          type?: string;
          data?: string;
          text?: string;
          message?: string;
          usage?: AIUsageSnapshot;
          calls?: Array<{ id?: string; name: string; args: Record<string, unknown> }>;
        };
        try {
          msg = JSON.parse(event.data as string);
        } catch {
          return;
        }

        if (msg.type === 'ready') {
          const now = Date.now();
          sessionStartAtRef.current = now;
          lastSpeechAtRef.current = now;
          setVoiceSecondsElapsed(0);
          updateState('listening');

          clearTimers();
          timerIntervalRef.current = window.setInterval(() => {
            if (stateRef.current === 'idle' || stateRef.current === 'error') return;
            const currentMs = Date.now();
            const elapsedMs = currentMs - sessionStartAtRef.current;
            setVoiceSecondsElapsed(Math.max(0, Math.floor(elapsedMs / 1000)));

            if (elapsedMs >= MAX_VOICE_DURATION_MS) {
              stopSession();
              callbacksRef.current.onNotice?.('Voice session ended after 5 minutes.');
              return;
            }

            if (
              stateRef.current !== 'speaking' &&
              currentMs - lastSpeechAtRef.current >= SILENCE_DISCONNECT_MS
            ) {
              stopSession();
              callbacksRef.current.onNotice?.(
                'Voice disconnected after 30 seconds without speech.'
              );
            }
          }, 500);

          // Start mic PCM capture once Gemini Live session is ready
          const source = inputCtx.createMediaStreamSource(stream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          sourceNodeRef.current = source;
          processorRef.current = processor;

          // Route through silent gain node to prevent local mic echo
          const silentGain = inputCtx.createGain();
          silentGain.gain.value = 0;

          processor.onaudioprocess = (audioEvent) => {
            if (isMutedRef.current) {
              setMicLevel(0);
              return;
            }
            const channel = audioEvent.inputBuffer.getChannelData(0);
            let sumSq = 0;
            for (let i = 0; i < channel.length; i++) {
              sumSq += channel[i] * channel[i];
            }
            const rms = Math.sqrt(sumSq / channel.length);
            setMicLevel(Math.min(1, rms * 6));

            const threshold =
              stateRef.current === 'speaking' ? BARGE_IN_RMS_THRESHOLD : SPEECH_RMS_THRESHOLD;
            const hasSpeech = rms > threshold;
            if (hasSpeech) {
              lastSpeechAtRef.current = Date.now();
            }

            if (ws.readyState === WebSocket.OPEN) {
              const resampled = downsampleTo16k(channel, inputCtx.sampleRate);
              const base64 = float32ToInt16Base64(resampled);
              ws.send(JSON.stringify({ type: 'audio', audio: base64, hasSpeech }));
            }
          };

          source.connect(processor);
          processor.connect(silentGain);
          silentGain.connect(inputCtx.destination);
        } else if (msg.type === 'audio' && msg.data) {
          playPcmChunk(msg.data);
        } else if (msg.type === 'interrupted') {
          stopQueuedOutput();
          lastSpeechAtRef.current = Date.now();
          updateState('listening');
        } else if (msg.type === 'inputTranscript' && typeof msg.text === 'string') {
          lastSpeechAtRef.current = Date.now();
          callbacksRef.current.onInputTranscript(msg.text, false);
        } else if (msg.type === 'outputTranscript' && typeof msg.text === 'string') {
          lastSpeechAtRef.current = Date.now();
          callbacksRef.current.onOutputTranscript(msg.text, false);
        } else if (msg.type === 'turnComplete') {
          lastSpeechAtRef.current = Date.now();
          callbacksRef.current.onInputTranscript('', true);
          callbacksRef.current.onOutputTranscript('', true);
        } else if (msg.type === 'toolCall' && Array.isArray(msg.calls)) {
          lastSpeechAtRef.current = Date.now();
          const responses = [];
          for (const call of msg.calls) {
            const executed = await executeLedgerToolCall(call, ledgerRef.current);
            if (executed.actionCard) {
              callbacksRef.current.onActionCard(executed.actionCard);
            }
            responses.push({
              id: call.id,
              name: call.name,
              response: executed.response,
            });
          }
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'toolResponse', responses }));
          }
        } else if (msg.type === 'usage' && msg.usage) {
          publishAIUsageUpdate(msg.usage);
        } else if (msg.type === 'autoDisconnect') {
          callbacksRef.current.onNotice?.(msg.message || 'Voice session ended.');
          stopSession();
        } else if (msg.type === 'error') {
          callbacksRef.current.onError(msg.message || 'Voice connection error.');
          stopSession();
          updateState('error');
        } else if (msg.type === 'closed') {
          stopSession();
        }
      };

      ws.onerror = () => {
        callbacksRef.current.onError('Unable to connect to live voice session.');
        stopSession();
        updateState('error');
      };

      ws.onclose = () => {
        if (stateRef.current !== 'idle' && stateRef.current !== 'error') {
          stopSession();
        }
      };
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone access was denied. Allow microphone permissions in your browser and try again.'
          : err instanceof Error
          ? err.message
          : 'Could not start microphone session.';
      callbacksRef.current.onError(msg);
      stopSession();
      updateState('error');
    }
  }, [clearTimers, playPcmChunk, stopQueuedOutput, stopSession, updateState]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  useEffect(() => {
    return () => {
      stopSession();
    };
  }, [stopSession]);

  return {
    voiceState,
    isMuted,
    micLevel,
    voiceSecondsElapsed,
    startSession,
    stopSession,
    toggleMute,
  };
}
