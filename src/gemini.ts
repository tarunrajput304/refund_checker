import dotenv from 'dotenv';
import { buildSystemPrompt, type GeminiContent } from './sop.js';

dotenv.config();

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const API_URL =
  'https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse';
const TEMPERATURE = 0.2;
const MAX_OUTPUT_TOKENS = 500;
const TIMEOUT_MS = 30_000;

export type { GeminiContent };

interface GeminiChunk {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
  error?: { message?: string };
}

function errorMessage(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && 'error' in value) {
    const error = (value as { error?: { message?: unknown } }).error;
    if (error && typeof error.message === 'string') return error.message;
  }
  return 'Unknown Gemini API error.';
}

function extractText(payload: GeminiChunk): string {
  const candidate = payload.candidates?.[0];
  return (candidate?.content?.parts ?? []).map((part) => part.text ?? '').join('');
}

export async function askGeminiStream(
  history: GeminiContent[],
  language: string,
  onChunk: (chunk: string) => void,
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing. Add it to the .env file, then retry.');
  }
  const model = (process.env.GEMINI_MODEL ?? DEFAULT_MODEL).trim() || DEFAULT_MODEL;

  const response = await fetch(API_URL.replace('{model}', model), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: buildSystemPrompt(language) }] },
      contents: history,
      generationConfig: {
        temperature: TEMPERATURE,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        responseMimeType: 'application/json',
      },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!response.ok) {
    const raw = await response.text();
    let detail: string;
    try {
      detail = errorMessage(JSON.parse(raw));
    } catch {
      detail = raw;
    }
    throw new Error(`Gemini API error (${response.status}): ${detail}`.slice(0, 500));
  }

  if (!response.body) {
    throw new Error('Gemini returned no response body.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let finishReason: string | undefined;

  const handleData = (data: string): void => {
    const trimmed = data.trim();
    if (!trimmed || trimmed === '[DONE]') return;
    let payload: GeminiChunk;
    try {
      payload = JSON.parse(trimmed) as GeminiChunk;
    } catch {
      return; // ignore partial/non-JSON SSE lines
    }
    if (payload.error?.message) {
      throw new Error(payload.error.message);
    }
    const chunk = extractText(payload);
    if (chunk) {
      fullText += chunk;
      onChunk(chunk);
    }
    const reason = payload.candidates?.[0]?.finishReason;
    if (reason) finishReason = reason;
  };

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });

    while (true) {
      const n = buffer.indexOf('\n\n');
      const r = buffer.indexOf('\r\n\r\n');
      let sepIndex = -1;
      let sepLen = 2;
      if (n !== -1 && r !== -1) {
        if (n < r) {
          sepIndex = n;
          sepLen = 2;
        } else {
          sepIndex = r;
          sepLen = 4;
        }
      } else if (n !== -1) {
        sepIndex = n;
        sepLen = 2;
      } else if (r !== -1) {
        sepIndex = r;
        sepLen = 4;
      }
      if (sepIndex === -1) break;

      const event = buffer.slice(0, sepIndex);
      buffer = buffer.slice(sepIndex + sepLen);
      const dataLines = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart());
      if (dataLines.length > 0) {
        handleData(dataLines.join('\n'));
      }
    }

    if (done) break;
  }

  // Handle any trailing event without a final blank line.
  const tail = buffer.trim();
  if (tail.startsWith('data:')) {
    handleData(
      tail
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n'),
    );
  }

  const text = fullText.trim();
  if (!text) {
    throw new Error(`Gemini returned no text (finish reason: ${finishReason ?? 'unknown'}).`);
  }
  return text;
}
