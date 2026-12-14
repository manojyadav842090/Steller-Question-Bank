import { getHealthResponse, sendNodeJson } from './_lib/apiHandlers.js';

export default function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  const result = getHealthResponse();
  sendNodeJson(res, result.status, result.body);
}
