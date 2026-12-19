#!/usr/bin/env node
// Night Scout CLI.
//
//   node shift.mjs start [runId] [listingsPath]   one pass, checkpointed
//   node shift.mjs resume <runId>                 continue after a kill/crash
//   node shift.mjs overnight                      unattended loop (default 6h,
//                                                 a pass every 15 min)
//   node shift.mjs serve [port]                   morning-report dashboard
//
// Pull-the-plug drill:
//   PAUSE_FOR_DRILL=1 node shift.mjs start drill   # kill it at drill_pause
//   node shift.mjs resume drill                    # continues, no re-scout
//
// Model: NIGHT_MODEL=echo (default, keyless) or e.g.
//        NIGHT_MODEL=ollama:qwen2.5:3b / openai:gpt-4o-mini (+ vendor key env)

import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { logEvent, resumeRun, startRun } from './src/workflow.js';

const [command, arg1, arg2] = process.argv.slice(2);

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

async function overnight() {
  const hours = Number(process.env.SHIFT_HOURS || 6);
  const intervalMin = Number(process.env.SHIFT_INTERVAL_MIN || 15);
  const deadline = Date.now() + hours * 3600_000;
  const shiftLog = 'runs/shift.jsonl';
  await logEvent(shiftLog, { event: 'shift_started', hours, intervalMin });
  let pass = 0;
  let failures = 0;
  while (Date.now() < deadline) {
    pass += 1;
    const runId = `pass-${stamp()}`;
    try {
      const { run } = await startRun({ runId });
      await logEvent(shiftLog, { event: 'pass_finished', pass, runId, status: run.status });
      if (run.status !== 'succeeded') failures += 1;
    } catch (error) {
      failures += 1;
      await logEvent(shiftLog, { event: 'pass_failed', pass, runId, error: String(error?.message || error) });
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await new Promise((resolve) => setTimeout(resolve, Math.min(intervalMin * 60_000, remaining)));
  }
  await logEvent(shiftLog, { event: 'shift_finished', passes: pass, failures });
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.md': 'text/markdown' };

async function serve(port = 4173) {
  const server = createServer(async (req, res) => {
    try {
      if (req.url === '/api/reports') {
        const files = (await readdir('runs')).filter((f) => f.endsWith('.md')).sort().reverse();
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(files));
        return;
      }
      if (req.url?.startsWith('/api/report/')) {
        const name = decodeURIComponent(req.url.slice('/api/report/'.length));
        if (!/^[\w.-]+\.md$/.test(name)) throw new Error('bad name');
        const body = await readFile(join('runs', name), 'utf8');
        res.writeHead(200, { 'content-type': 'text/markdown' });
        res.end(body);
        return;
      }
      const path = req.url === '/' ? 'public/index.html' : join('public', req.url);
      const body = await readFile(path);
      res.writeHead(200, { 'content-type': MIME[extname(path)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
    }
  });
  server.listen(port, () => console.log(`Night Scout dashboard: http://localhost:${port}`));
}

if (command === 'start') {
  const runId = arg1 || `run-${stamp()}`;
  const { run, paths } = await startRun({ runId, listingsPath: arg2 || 'data/listings.json' });
  console.log(`status=${run.status} report=${paths.report}`);
  if (run.status !== 'succeeded') process.exitCode = 1;
} else if (command === 'resume') {
  if (!arg1) throw new Error('usage: node shift.mjs resume <runId>');
  const { run, paths } = await resumeRun({ runId: arg1 });
  console.log(`status=${run.status} report=${paths.report}`);
  if (run.status !== 'succeeded') process.exitCode = 1;
} else if (command === 'overnight') {
  await overnight();
} else if (command === 'serve') {
  await serve(Number(arg1 || 4173));
} else {
  console.log('usage: node shift.mjs <start|resume|overnight|serve> [args]');
  process.exitCode = 2;
}
