export type Message = {
  id: string;
  role: 'user' | 'model';
  content: string;
  isAudio?: boolean;
};

export type Language = 'en' | 'kn' | 'hi';

export type Voice = 'Kore' | 'Zephyr' | 'Aoede' | 'Charon' | 'Fenrir';

export const VOICES: Record<Voice, { name: string; description: string }> = {
  Kore: { name: 'Kore', description: 'Traditional & Stable' },
  Zephyr: { name: 'Zephyr', description: 'Light & Crisp' },
  Aoede: { name: 'Aoede', description: 'Warm & Musical' },
  Charon: { name: 'Charon', description: 'Deep & Authoritative' },
  Fenrir: { name: 'Fenrir', description: 'Bold & Powerful' },
};

export const LANGUAGES: Record<Language, { name: string; native: string }> = {
  en: { name: 'English', native: 'English' },
  kn: { name: 'Kannada', native: 'ಕನ್ನಡ' },
  hi: { name: 'Hindi', native: 'हिन्दी' },
};
