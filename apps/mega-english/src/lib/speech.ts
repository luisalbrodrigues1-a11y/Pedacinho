/**
 * Síntese de voz do próprio dispositivo (Web Speech API).
 * No iPhone usa as vozes do iOS — gratuitas e offline. As vozes "Aprimoradas"
 * podem ser baixadas em Ajustes → Acessibilidade → Conteúdo Falado → Vozes.
 */
import { useEffect, useState } from 'react';

export const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

const QUALITY = /(premium|enhanced|aprimorad|neural|natural|siri)/i;
const PREFERRED: Record<string, string[]> = {
  'en-US': ['Samantha', 'Ava', 'Allison', 'Evan', 'Zoe', 'Nathan', 'Google US English', 'Microsoft Aria', 'Microsoft Jenny', 'Alex'],
  'en-GB': ['Daniel', 'Serena', 'Kate', 'Oliver', 'Stephanie', 'Google UK English Female', 'Google UK English Male', 'Microsoft Sonia', 'Microsoft Ryan'],
};

function score(v: SpeechSynthesisVoice, accent: string): number {
  let s = 0;
  if (v.lang.replace('_', '-') === accent) s += 100;
  else if (v.lang.startsWith('en')) s += 10;
  if (QUALITY.test(v.name)) s += 30;
  const pref = PREFERRED[accent] ?? [];
  const i = pref.findIndex((p) => v.name.includes(p));
  if (i >= 0) s += 20 - i;
  if (v.localService) s += 2;
  // Vozes "novidade" do macOS/iOS soam caricatas.
  if (/(bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|albert|fred|junior|ralph|kathy|grandma|grandpa|rocko|shelley|flo|eddy|reed|sandy)/i.test(v.name)) s -= 80;
  return s;
}

export function englishVoices(accent: string): SpeechSynthesisVoice[] {
  if (!ttsSupported) return [];
  return window.speechSynthesis
    .getVoices()
    .filter((v) => v.lang.toLowerCase().startsWith('en'))
    .sort((a, b) => score(b, accent) - score(a, accent));
}

export function pickVoice(accent: string, voiceURI: string): SpeechSynthesisVoice | null {
  const voices = englishVoices(accent);
  return voices.find((v) => v.voiceURI === voiceURI) ?? voices[0] ?? null;
}

export function useVoices(accent: string) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => englishVoices(accent));
  useEffect(() => {
    if (!ttsSupported) return;
    const update = () => setVoices(englishVoices(accent));
    update();
    window.speechSynthesis.addEventListener('voiceschanged', update);
    const t = window.setTimeout(update, 600);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', update);
      window.clearTimeout(t);
    };
  }, [accent]);
  return voices;
}

export interface SpeakOptions {
  accent: string;
  voiceURI: string;
  rate: number;
  onStart?: () => void;
  onEnd?: () => void;
}

let token = 0;

export function speak(text: string, opts: SpeakOptions): () => void {
  if (!ttsSupported || !text.trim()) {
    opts.onEnd?.();
    return () => {};
  }
  const my = ++token;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const voice = pickVoice(opts.accent, opts.voiceURI);
  if (voice) u.voice = voice;
  u.lang = voice?.lang ?? opts.accent;
  u.rate = Math.min(1.6, Math.max(0.5, opts.rate));
  let ended = false;
  const finish = () => {
    if (ended) return;
    ended = true;
    opts.onEnd?.();
  };
  u.onstart = () => opts.onStart?.();
  u.onend = finish;
  u.onerror = finish;
  // Alguns navegadores ignoram speak() logo após cancel(); um pequeno atraso resolve.
  window.setTimeout(() => {
    if (my === token) synth.speak(u);
  }, 40);
  return () => {
    if (my === token) synth.cancel();
    finish();
  };
}

export function stopSpeaking() {
  token++;
  if (ttsSupported) window.speechSynthesis.cancel();
}
