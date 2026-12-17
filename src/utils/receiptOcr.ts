import { createWorker, type Worker } from 'tesseract.js';

export const OCR_LANGUAGES = 'eng+ita+hrv+deu+fra+spa';

export interface ReceiptOcrResult {
  text: string;
  confidence: number;
  isLowQuality: boolean;
  error?: string;
}

const MIN_TEXT_NON_WHITESPACE = 15;
const MIN_CONFIDENCE = 45;

let workerPromise: Promise<Worker> | null = null;

async function getOcrWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = createWorker(OCR_LANGUAGES).catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

export async function runReceiptOcr(imageSrc: string): Promise<ReceiptOcrResult> {
  try {
    const worker = await getOcrWorker();
    const result = await worker.recognize(imageSrc);
    const rawText = (result?.data?.text || '').trim();
    const confidence =
      typeof result?.data?.confidence === 'number' && Number.isFinite(result.data.confidence)
        ? Math.round(result.data.confidence)
        : 0;
    const compactLen = rawText.replace(/\s+/g, '').length;
    const isLowQuality = compactLen < MIN_TEXT_NON_WHITESPACE || confidence < MIN_CONFIDENCE;

    return {
      text: rawText,
      confidence,
      isLowQuality,
    };
  } catch (err) {
    return {
      text: '',
      confidence: 0,
      isLowQuality: true,
      error: err instanceof Error ? err.message : 'OCR failed to read image.',
    };
  }
}
