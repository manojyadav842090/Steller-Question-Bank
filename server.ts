import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  extractPersonalKeyFromHeaders,
  getHealthResponse,
  handleExtractPdf,
  handleFixQuestion,
  handleGenerateChart,
  handleSheetsProxy,
  handleTranslateMissing,
} from './api/_lib/apiHandlers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    const result = getHealthResponse();
    res.status(result.status).json(result.body);
  });

  app.post('/api/gemini/extract-pdf', async (req, res) => {
    const personalApiKey = extractPersonalKeyFromHeaders(req.headers);
    const result = await handleExtractPdf(req.body ?? {}, personalApiKey);
    res.status(result.status).json(result.body);
  });

  app.post('/api/gemini/generate-chart', async (req, res) => {
    const personalApiKey = extractPersonalKeyFromHeaders(req.headers);
    const result = await handleGenerateChart(req.body ?? {}, personalApiKey);
    res.status(result.status).json(result.body);
  });

  app.post('/api/gemini/translate-missing', async (req, res) => {
    const personalApiKey = extractPersonalKeyFromHeaders(req.headers);
    const result = await handleTranslateMissing(req.body ?? {}, personalApiKey);
    res.status(result.status).json(result.body);
  });

  app.post('/api/gemini/fix-question', async (req, res) => {
    const personalApiKey = extractPersonalKeyFromHeaders(req.headers);
    const result = await handleFixQuestion(req.body ?? {}, personalApiKey);
    res.status(result.status).json(result.body);
  });

  app.post('/api/sheets/proxy', async (req, res) => {
    const result = await handleSheetsProxy(req.body ?? {});
    res.status(result.status).json(result.body);
  });

  // Vite dev middleware vs static production serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Stellar Exam Prep server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
