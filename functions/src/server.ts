// The Star Enterprise API: an ordinary Node server. Cloud Functions are not used.
// `onCall` only supplies the request protocol and verifies the Firebase ID token.
import express, { type Request, type Response } from 'express';
import * as callables from './index';

const app = express();
app.disable('x-powered-by');
app.get('/health', (_req, res) => void res.json({ ok: true }));
// Callables read rawBody, which Google's runtime normally provides.
app.use(express.json({ limit: '256kb', verify: (req, _res, body) => void Object.assign(req, { rawBody: body }) }));
for (const [name, handler] of Object.entries(callables))
  app.all('/' + name, (req, res) => (handler as unknown as (req: Request, res: Response) => unknown)(req, res));
app.use((_req, res) => void res.status(404).json({ error: { status: 'NOT_FOUND', message: 'Not found' } }));

const port = Number(process.env.PORT) || 8787;
app.listen(port, () => console.log('Star Enterprise API listening on ' + port));
