import type { IncomingMessage, ServerResponse } from 'http';

export interface HandlerResult {
  status: number;
  body: Record<string, unknown>;
}

export type ServerlessRequest = IncomingMessage & {
  body?: unknown;
  query?: Record<string, string | string[]>;
};

export type ServerlessResponse = ServerResponse & {
  status?: (code: number) => ServerlessResponse;
  json?: (payload: unknown) => void;
};

export const GEMINI_MODEL: string;
export const GEMINI_FALLBACK_MODEL: string;
export const PERSONAL_KEY_GEMINI_MODEL: string;
export const DEFAULT_MASTER_SHEETS_URL: string;
export const QUESTION_COLUMNS: readonly string[];

export function hasServerFallbackGeminiKey(): boolean;
export function extractPersonalKeyFromHeaders(
  headers: IncomingMessage['headers'] | Record<string, unknown> | undefined
): string;
export function getHealthResponse(): HandlerResult;
export function handleExtractPdf(
  body: Record<string, unknown>,
  personalApiKey?: string
): Promise<HandlerResult>;
export function handleGenerateChart(
  body: Record<string, unknown>,
  personalApiKey?: string
): Promise<HandlerResult>;
export function handleTranslateMissing(
  body: Record<string, unknown>,
  personalApiKey?: string
): Promise<HandlerResult>;
export function handleFixQuestion(
  body: Record<string, unknown>,
  personalApiKey?: string
): Promise<HandlerResult>;
export function handleSheetsProxy(
  body: Record<string, unknown>
): Promise<HandlerResult>;
export function readNodeJsonBody(
  req: ServerlessRequest
): Promise<Record<string, unknown>>;
export function sendNodeJson(
  res: ServerlessResponse,
  status: number,
  payload: unknown
): void;
