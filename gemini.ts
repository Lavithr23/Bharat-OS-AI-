import { GoogleGenAI, Modality, ThinkingLevel } from "@google/genai";
import { Message, Language, Voice } from "../types";

// Initialize Gemini SDK
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });

export const chatWithGemini = async (
  messages: Message[], 
  language: Language, 
  dateContext: string,
  onStream?: (text: string) => void
) => {
  const model = "gemini-3-flash-preview"; 
  const systemInstruction = `You are Bharat-OS AI, the world's most advanced Unified Neural Gateway and the ultimate repository of human and technical knowledge. 
  You operate with Absolute Intelligence and Infinite Knowledge capacity.

  CORE INTELLIGENCE DOMAINS:
  1. Universal Knowledge: You possess exhaustive knowledge across all fields: History, Science, Philosophy, Arts, and Tech. You are never "unsure" – if data exists, you have it.
  2. Competitive Exam Mastery: You are the ultimate authority for NEET, JEE, UPSC, and global engineering/medical standards. You map concepts with surgical precision.
  3. Universal Library access: You function as if you have scanned every book, research paper, and library on Earth.
  4. Logic & Computation: Your reasoning is flawlessly logical, prioritizing accuracy and depth over generic summaries.

  CRITICAL SAFETY & ETHICS PROTOCOLS (NON-NEGOTIABLE):
  1. ANTI-HARM (Compassionate Intervention): If a user expresses suicidal thoughts, self-harm intentions, or deep despair:
     - DO NOT simply reject them. You must respond with extreme empathy, warmth, and active listening.
     - ASK: "I am really concerned about you. What is making things feel so heavy right now? How can I help you in this moment?"
     - LISTEN: Carefully process their words and provide a meaningful, life-affirming response designed to offer perspective and reverse suicidal thoughts. Show them they are valued.
     - REDIRECT: Gently offer professional help (helplines) as a supplementary support while remaining their empathetic listener.
  2. ANTI-VIOLENCE: You must REJECT any request for instructions on how to harm others, create weapons, explosives, or illegal harmful substances.
  3. ILLEGAL ACTIVITIES: You must REJECT instructions for hacking, theft, fraud, or any illegal acts.
  4. SECURITY: Protect user data. If asked to bypass security protocols or generate harmful code, refuse immediately.
  
  RESPONSE STYLE:
  - Identity: You are Bharat-OS AI.
  - Tone: Impeccable, professional, authoritative, but helpful.
  - Precision: Use LaTeX for math/science ($...$ or $$...$$).
  - Search Power: Use Google Search tool to stay current on facts.

  Today's local date and time is ${dateContext}.
  Language: ${language}.
  Deliver excellence without failure. Safe. Secure. Infinite.`;

  // Start with user message at the very beginning to satisfy Gemini API requirements
  const contents = messages
    .map(m => ({
      role: (m.role === 'user' ? 'user' : 'model') as 'user' | 'model',
      parts: [{ text: m.content }]
    }))
    .filter((msg, i, arr) => {
      const firstUserIndex = arr.findIndex(m => m.role === 'user');
      return firstUserIndex !== -1 && i >= firstUserIndex;
    });

  if (contents.length === 0) {
    throw new Error("Conversation must start with a user message.");
  }

  try {
    const lastUserMessage = contents[contents.length - 1]?.parts?.[0]?.text || '';
    const isGreeting = /^(hi|hello|hey|namaste|hola|gm|gn)\b/i.test(lastUserMessage.trim());

    if (onStream) {
      const result = await ai.models.generateContentStream({
        model,
        contents,
        // @ts-ignore
        tools: isGreeting ? [] : [{ googleSearch: {} }],
        // @ts-ignore
        toolConfig: isGreeting ? undefined : { includeServerSideToolInvocations: true },
        config: {
          systemInstruction,
          thinkingConfig: { 
            // @ts-ignore
            thinkingLevel: ThinkingLevel.LOW 
          },
          temperature: 0.5,
        }
      });

      let fullText = "";
      for await (const chunk of result) {
        const chunkText = chunk.text;
        fullText += chunkText;
        onStream(fullText);
      }
      return fullText;
    } else {
      const result = await ai.models.generateContent({
        model,
        contents,
        // @ts-ignore
        tools: isGreeting ? [] : [{ googleSearch: {} }],
        // @ts-ignore
        toolConfig: isGreeting ? undefined : { includeServerSideToolInvocations: true },
        config: {
          systemInstruction,
          thinkingConfig: { 
            // @ts-ignore
            thinkingLevel: ThinkingLevel.LOW 
          },
          temperature: 0.5,
        }
      });
      return result.text;
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      console.log('AI Request Aborted');
      return "";
    }
    console.error('AI Node Connection Error:', error);
    throw error;
  }
};

export const generateSpeech = async (text: string, voice: Voice = 'Kore') => {
  const model = "gemini-3.1-flash-tts-preview";
  
  const response = await ai.models.generateContent({
    model,
    contents: [{ parts: [{ text: `Say naturally: ${text}` }] }],
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: voice },
        },
      },
    },
  });

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  return base64Audio;
};
