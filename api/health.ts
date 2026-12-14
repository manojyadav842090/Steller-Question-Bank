import {
  getHealthResponse,
  sendNodeJson,
  type ServerlessRequest,
  type ServerlessResponse,
} from '../server/apiHandlers.js';

export default function handler(
  req: ServerlessRequest,
  res: ServerlessResponse
) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  const result = getHealthResponse();
  sendNodeJson(res, result.status, result.body);
}
