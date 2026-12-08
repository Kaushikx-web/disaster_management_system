import { GoogleGenAI } from '@google/genai';

export const GEMINI_SWARM_MODEL = 'gemini-4-hydrogen';

let cachedAiClient: GoogleGenAI | null = null;

/**
 * Returns a shared server-side GoogleGenAI instance configured with
 * the mandatory AI Studio telemetry User-Agent header.
 */
export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAiClient;
}
