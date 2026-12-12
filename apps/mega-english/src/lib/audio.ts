/**
 * Reprodução de áudio de cartões e textos: arquivo próprio (IndexedDB),
 * URL externa ou, na falta deles, voz sintetizada do dispositivo.
 */
import type { Settings } from '../core/types';
import { mediaUrl } from '../db/repo';
import { speak, stopSpeaking } from './speech';

let current: HTMLAudioElement | null = null;
let stopTts: (() => void) | null = null;

export function stopAll() {
  if (current) {
    current.pause();
    current = null;
  }
  stopTts?.();
  stopTts = null;
  stopSpeaking();
}

export interface PlayHandlers {
  onStart?: () => void;
  onEnd?: () => void;
}

export async function playSource(
  src: { audioId?: string | null; audioUrl?: string; text: string },
  settings: Settings,
  h: PlayHandlers = {},
  opts: { forceTts?: boolean } = {},
) {
  stopAll();
  let url: string | null = null;
  if (!opts.forceTts) {
    if (src.audioId) url = await mediaUrl(src.audioId);
    if (!url && src.audioUrl) url = src.audioUrl;
  }
  if (url) {
    const a = new Audio(url);
    a.playbackRate = settings.rate;
    current = a;
    a.onended = () => {
      if (current === a) current = null;
      h.onEnd?.();
    };
    a.onerror = () => {
      // Falha (offline, URL inválida): recorre à voz sintetizada.
      if (current === a) current = null;
      stopTts = speak(src.text, { accent: settings.accent, voiceURI: settings.voiceURI, rate: settings.rate, ...h });
    };
    try {
      h.onStart?.();
      await a.play();
    } catch {
      a.onerror?.(new Event('error'));
    }
    return;
  }
  stopTts = speak(src.text, { accent: settings.accent, voiceURI: settings.voiceURI, rate: settings.rate, ...h });
}
