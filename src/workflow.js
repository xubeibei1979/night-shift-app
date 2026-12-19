// Night Scout workflow on Omega (Future AGI).
//
// Two agents work the night shift:
//   1. Analyst  — reads the Scout tool's scores and writes the shortlist note.
//   2. Reviewer — checks the note against the raw scores before it is filed.
// Deterministic tools do the scoring and the file writing, so every number in
// the morning report traces to a rule, not to a model.
//
// Crash safety follows Omega's cookbook 39 pattern: the runner checkpoints
// after every superstep, onEvent writes each checkpoint to disk atomically
// (tmp file + rename) before the next step runs, and `resume` restarts from
// the last saved checkpoint without re-running finished steps.

import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  AgentWorkflowRunner,
  agent,
  agentStep,
  createOmega,
  createProviderFromModel,
  defineWorkflow,
  inputStep,
  outputStep,
  tool,
  toolStep,
} from '@future-agi/omega-core';
import { scoreText } from './score.js';
import { renderMorningReport } from './report.js';

export const MODEL = process.env.NIGHT_MODEL || 'echo';

export const analyst = agent({
  name: 'Night Scout Analyst',
  instructions:
    'You are the night-shift analyst. Given scored job listings, write a two-sentence shortlist note: name the strongest match and say why, using only the scores, keywords and salaries provided. Never invent a listing or a number.',
  model: MODEL,
  tools: [],
});

export const reviewer = agent({
  name: 'Night Scout Reviewer',
  instructions:
    'You are the night-shift reviewer. Check the analyst note against the raw scores. Reply with one sentence: either "Verified: note matches the scores." or name the exact mismatch. Never invent a listing or a number.',
  model: MODEL,
  tools: [],
});

async function loadListings(path) {
  const raw = await readFile(path, 'utf8');
  const listings = JSON.parse(raw);
  if (!Array.isArray(listings)) throw new Error(`Listings file ${path} must contain a JSON array`);
  return listings;
}

export const scoutTool = tool({
  name: 'scout_listings',
  description: 'Score every listing in the feed against the hiring profile.',
  inputSchema: { listingsPath: 'string' },
  execute: async ({ listingsPath }) => {
    const listings = await loadListings(listingsPath);
    const scored = listings.map((l) => ({
      title: l.title,
      ...scoreText(`${l.title} ${l.description || ''}`),
    }));
    const summary = scored
      .map((x) => `${x.score}/100 ${x.title} [${x.matchedKeywords.join(', ') || 'no keyword'}] salary=${x.salaryHkd ?? 'n/a'}`)
      .join('; ');
    return { scored, count: scored.length, summary };
  },
});

export const publishTool = tool({
  name: 'publish_report',
  description: 'Write the morning report (Markdown) for this run to disk.',
  inputSchema: { runId: 'string', reportPath: 'string', startedAt: 'string', scored: 'array', analystNote: 'string', reviewerNote: 'string' },
  execute: async ({ runId, reportPath, startedAt, scored, analystNote, reviewerNote }) => {
    const markdown = renderMorningReport({
      runId,
      startedAt,
      finishedAt: new Date().toISOString(),
      scored: Array.isArray(scored) ? scored : [],
      analystNote: String(analystNote ?? ''),
      reviewerNote: String(reviewerNote ?? ''),
    });
    await mkdir(dirname(reportPath), { recursive: true });
    await writeFile(reportPath, markdown, 'utf8');
    return { reportPath, bytes: Buffer.byteLength(markdown) };
  },
});

export const nightScoutWorkflow = defineWorkflow({
  name: 'Night Scout',
  steps: [
    inputStep(),
    toolStep('scout', scoutTool, {
      arguments: { listingsPath: '{{input.listingsPath}}' },
    }),
    agentStep('analyse', analyst, {
      input:
        'Scored listings: {{nodes.scout.content.summary}}. Write the two-sentence shortlist note.',
    }),
    agentStep('review', reviewer, {
      input:
        'Analyst note: {{nodes.analyse.content}}. Raw scores: {{nodes.scout.content.summary}}. Verify the note.',
    }),
    toolStep('publish', publishTool, {
      arguments: {
        runId: '{{input.runId}}',
        reportPath: '{{input.reportPath}}',
        startedAt: '{{input.startedAt}}',
        scored: '{{nodes.scout.content.scored}}',
        analystNote: '{{nodes.analyse.content}}',
        reviewerNote: '{{nodes.review.content}}',
      },
    }),
    outputStep('final', { inputFrom: 'nodes.publish.content' }),
  ],
});

export function checkpointPaths(runId, runsDir = 'runs') {
  return {
    checkpoint: join(runsDir, `${runId}.checkpoint.json`),
    log: join(runsDir, `${runId}.jsonl`),
    report: join(runsDir, `${runId}.md`),
  };
}

export async function logEvent(logPath, event) {
  await mkdir(dirname(logPath), { recursive: true });
  const line = JSON.stringify({ at: new Date().toISOString(), ...event });
  await appendFile(logPath, `${line}\n`, 'utf8');
  console.log(line);
}

// Save every Omega checkpoint atomically, and log step progress.
// PAUSE_FOR_DRILL=1 holds the process for 30s after the scout step's
// checkpoint so a human (or judge) can kill it mid-shift for the
// pull-the-plug test; `resume` then continues at the analyst step.
export function makeEventHandler({ checkpointPath, logPath }) {
  let paused = false;
  return async (event) => {
    if (event.kind === 'workflow.checkpointed') {
      const tmp = `${checkpointPath}.tmp`;
      await mkdir(dirname(checkpointPath), { recursive: true });
      await writeFile(tmp, JSON.stringify(event.checkpoint), 'utf8');
      await rename(tmp, checkpointPath);
      const done = event.checkpoint.completedNodeIds ?? event.checkpoint.state?.completedNodeIds ?? [];
      await logEvent(logPath, { event: 'checkpoint', completed: done });
      if (process.env.PAUSE_FOR_DRILL === '1' && !paused && JSON.stringify(done).includes('scout')) {
        paused = true;
        await logEvent(logPath, {
          event: 'drill_pause',
          note: 'Scout step checkpointed. Kill this process now (Ctrl+C / SIGKILL), then run: node shift.mjs resume <runId>',
        });
        await new Promise((resolve) => setTimeout(resolve, 30000));
      }
    }
  };
}

export function buildRunner({ checkpointPath, logPath }) {
  const providers = MODEL === 'echo' ? [] : [createProviderFromModel(MODEL)];
  const app = createOmega({ providers, tools: [scoutTool, publishTool] });
  return new AgentWorkflowRunner({
    runtime: app.runtime,
    agents: [analyst.spec, reviewer.spec],
    onEvent: makeEventHandler({ checkpointPath, logPath }),
  });
}

export async function startRun({ runId, listingsPath = 'data/listings.json', runsDir = 'runs' }) {
  const paths = checkpointPaths(runId, runsDir);
  const input = {
    runId,
    listingsPath,
    reportPath: paths.report,
    startedAt: new Date().toISOString(),
  };
  await logEvent(paths.log, { event: 'run_started', runId, model: MODEL, listingsPath });
  const runner = buildRunner({ checkpointPath: paths.checkpoint, logPath: paths.log });
  const run = await runner.run(nightScoutWorkflow.workflow, { input });
  await logEvent(paths.log, { event: 'run_finished', runId, status: run.status, report: paths.report });
  return { run, paths };
}

export async function resumeRun({ runId, runsDir = 'runs' }) {
  const paths = checkpointPaths(runId, runsDir);
  const checkpoint = JSON.parse(await readFile(paths.checkpoint, 'utf8'));
  const input = { input: checkpoint.state.input };
  await logEvent(paths.log, { event: 'run_resumed', runId, model: MODEL });
  const runner = buildRunner({ checkpointPath: paths.checkpoint, logPath: paths.log });
  const run = await runner.resume(nightScoutWorkflow.workflow, input, { checkpoint });
  await logEvent(paths.log, { event: 'run_finished', runId, status: run.status, report: paths.report, resumed: true });
  return { run, paths };
}
