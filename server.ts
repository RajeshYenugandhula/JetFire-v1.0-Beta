import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function extractThoughtSummary(steps: unknown): string {
  if (!Array.isArray(steps)) return '';
  const chunks: string[] = [];
  for (const step of steps) {
    if (
      step &&
      typeof step === 'object' &&
      (step as { type?: string }).type === 'thought' &&
      Array.isArray((step as { summary?: unknown[] }).summary)
    ) {
      const text = (step as { summary: Array<{ type?: string; text?: string }> }).summary
        .filter((c) => c && c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text)
        .join('')
        .trim();
      if (text) chunks.push(text);
    }
  }
  return chunks.join('\n\n');
}

function getFriendlyApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const statusMatch =
    (err as { status?: number })?.status ||
    (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')
      ? 429
      : raw.includes('403') || raw.includes('PERMISSION_DENIED')
        ? 403
        : raw.includes('400') || raw.includes('API_KEY_INVALID')
          ? 400
          : 500);

  if (statusMatch === 429) {
    return {
      status: 429,
      message:
        'Gemini quota exhausted for this key. Please verify your key in Settings > Secrets and try again.',
    };
  }
  if (statusMatch === 403 || statusMatch === 400 || !process.env.GEMINI_API_KEY) {
    return {
      status: statusMatch === 500 ? 400 : statusMatch,
      message:
        'Gemini API key missing or invalid. Please verify your key in Settings > Secrets.',
    };
  }
  return { status: statusMatch, message: raw || 'Unable to reach tactical debrief service.' };
}

const DEBRIEF_SCHEMA = {
  type: 'object',
  properties: {
    grade: {
      type: 'string',
      description: 'Aviation debrief letter grade from S, A+, A, A-, B+, B, B-, C+, C, D, or F.',
    },
    headline: {
      type: 'string',
      description: 'Punchy 5-9 word tactical verdict line.',
    },
    executiveSummary: {
      type: 'string',
      description: 'Concise 2-3 sentence overall evaluation grounded directly in the sortie telemetry.',
    },
    strengths: {
      type: 'array',
      items: { type: 'string' },
      description: '2-3 specific strengths backed by exact numbers from telemetry.',
    },
    criticalMistakes: {
      type: 'array',
      items: { type: 'string' },
      description: '2-3 concrete tactical mistakes or energy/altitude/countermeasure leaks with exact numbers.',
    },
    bossTactics: {
      type: 'string',
      description: 'Actionable BFM maneuver playbook tailored to the Boss Ace encountered or upcoming Wave 3/6 Ace.',
    },
    nextSortieDrills: {
      type: 'array',
      items: { type: 'string' },
      description: '3 crisp, measurable drills for the very next sortie using pitch/roll/yaw/throttle controls.',
    },
  },
  required: [
    'grade',
    'headline',
    'executiveSummary',
    'strengths',
    'criticalMistakes',
    'bossTactics',
    'nextSortieDrills',
  ],
};

const COACH_SYSTEM_INSTRUCTION = `You are "IRONWOOD", a veteran Fighter Weapons School instructor and tactical flight coach for JET FIRE — an alpine canyon 3D jet combat simulator with authentic quaternion pitch/roll/yaw/throttle flight physics.

Your tone is calm, razor-sharp, authoritative, and constructive — like a real post-sortie debrief room. Never invent telemetry numbers that were not provided. Reference exact metrics (knots, feet AGL, G-load, accuracy %, flare ratio, missile hits, damage sources, wave durations) when critiquing energy management, canyon terrain discipline, defensive BFM, countermeasure timing, and Boss Ace strategy. Keep every insight concrete and directly executable with flight controls (W/S pitch, A/D roll, Q/E rudder yaw, Shift/Ctrl throttle, Space autocannon, M lock-on missile, X flares).`;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/debrief', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(400).json({
          error:
            'GEMINI_API_KEY is not configured. Check your key in Settings > Secrets to enable tactical debriefs.',
        });
        return;
      }

      const { telemetry } = req.body as { telemetry?: Record<string, unknown> };
      if (!telemetry || typeof telemetry !== 'object') {
        res.status(400).json({ error: 'Missing sortie telemetry payload.' });
        return;
      }

      const prompt = [
        'Conduct a deep post-sortie Tactical Flight Debrief for this JET FIRE mission.',
        'Evaluate energy management, terrain clearance in alpine canyons, cannon vs. missile efficiency, defensive flare discipline, G-load usage, damage source breakdown, and Boss Ace performance.',
        'Return the structured JSON debrief object.',
        '',
        'SORTIE TELEMETRY:',
        JSON.stringify(telemetry, null, 2),
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: COACH_SYSTEM_INSTRUCTION,
        input: prompt,
        store: false,
        generation_config: {
          thinking_level: 'high',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: DEBRIEF_SCHEMA,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Flight coach returned an empty response.' });
        return;
      }

      const report = JSON.parse(rawText);
      const reasoningSummary = extractThoughtSummary(interaction.steps);

      res.json({
        ...report,
        reasoningSummary,
      });
    } catch (err) {
      console.error('[debrief error]', err);
      const friendly = getFriendlyApiError(err);
      res.status(friendly.status).json({ error: friendly.message });
    }
  });

  app.post('/api/debrief/chat', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(400).json({
          error:
            'GEMINI_API_KEY is not configured. Check your key in Settings > Secrets to chat with the Tactical Flight Coach.',
        });
        return;
      }

      const { telemetry, report, history, question } = req.body as {
        telemetry?: Record<string, unknown>;
        report?: Record<string, unknown>;
        history?: Array<{ role: 'user' | 'coach'; text: string }>;
        question?: string;
      };

      if (!question || typeof question !== 'string' || !question.trim()) {
        res.status(400).json({ error: 'Please enter a tactical question.' });
        return;
      }

      const safeHistory = Array.isArray(history) ? history.slice(-8) : [];
      const contextLines = [
        'Context — Last Sortie Telemetry:',
        JSON.stringify(telemetry ?? {}),
        report ? `\nPrior Debrief Summary:\n${JSON.stringify({ grade: report.grade, headline: report.headline, executiveSummary: report.executiveSummary })}` : '',
        safeHistory.length
          ? '\nRecent Debrief Q&A:\n' +
            safeHistory.map((m) => `${m.role === 'user' ? 'Pilot' : 'IRONWOOD'}: ${m.text}`).join('\n')
          : '',
        `\nPilot's Tactical Question: ${question.trim()}`,
        '\nRespond in crisp tactical coaching prose (2-4 concise paragraphs or short maneuver steps). Cite real telemetry figures when relevant.',
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: COACH_SYSTEM_INSTRUCTION,
        input: contextLines,
        store: false,
        generation_config: {
          thinking_level: 'high',
        },
      });

      const answer = interaction.output_text?.trim();
      if (!answer) {
        res.status(502).json({ error: 'Flight coach returned an empty answer.' });
        return;
      }

      res.json({
        answer,
        reasoningSummary: extractThoughtSummary(interaction.steps),
      });
    } catch (err) {
      console.error('[debrief chat error]', err);
      const friendly = getFriendlyApiError(err);
      res.status(friendly.status).json({ error: friendly.message });
    }
  });

  if (!IS_PROD) {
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
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`JET FIRE server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
