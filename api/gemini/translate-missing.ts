import {
  extractPersonalKeyFromHeaders,
  handleTranslateMissing,
  readNodeJsonBody,
  sendNodeJson,
  type ServerlessRequest,
  type ServerlessResponse,
} from '../../server/apiHandlers.js';

export default async function handler(
  req: ServerlessRequest,
  res: ServerlessResponse
) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    sendNodeJson(res, 405, { error: 'Method not allowed. Use POST.' });
    return;
  }

  try {
    const body = await readNodeJsonBody(req);
    const personalKey = extractPersonalKeyFromHeaders(req.headers);
    const result = await handleTranslateMissing(body, personalKey);
    sendNodeJson(res, result.status, result.body);
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : 'Invalid JSON request payload.';
    sendNodeJson(res, 400, { error: msg });
  }
}
