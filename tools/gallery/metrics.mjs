#!/usr/bin/env node
// Compute time, tokens and credits from Pi events + Meshy receipts, no external calls.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const dt = (a) => Date.parse(a.time);
const sum = (rows, fn) => rows.reduce((a, r) => a + fn(r), 0);
const union = (ranges) => {
  let until = 0,
    time = 0;
  for (const [a, b] of ranges.slice().sort((x, y) => x[0] - y[0])) {
    time += Math.max(0, b - Math.max(a, until));
    until = Math.max(until, b);
  }
  return time;
};

// DeepSeek Flash USD per million tokens. Pick a rate explicitly for the
// time window measured. The recorded Pi cost may use a flat (peak) rate.
export const rates = {
  "off-peak": { input: 0.15, cacheRead: 0.003, output: 0.6 },
  peak: { input: 0.3, cacheRead: 0.006, output: 1.2 },
};
export function usage(rows, rate) {
  const turns = rows.filter((e) => e.event === "assistant" && e.usage);
  const u = Object.fromEntries(
    ["input", "cacheRead", "cacheWrite", "output", "reasoning", "totalTokens"].map((k) => [
      k,
      sum(turns, (e) => e.usage[k] || 0),
    ])
  );
  const valid =
    turns.every((e) => e.provider === "deepseek" && e.model === "deepseek-flash") &&
    u.input + u.cacheWrite + u.cacheRead + u.output === u.totalTokens;
  const estUSD =
    valid && rate
      ? ((u.input + u.cacheWrite) * rate.input + u.output * rate.output + u.cacheRead * rate.cacheRead) / 1e6
      : null;
  return {
    turns: turns.length, ...u, estUSD: estUSD === null ? null : Number(estUSD.toFixed(9)),
    piUSD: Number(sum(turns, (e) => e.usage.cost?.total || 0).toFixed(9)),
  };
}

export function timing(events, rate) {
  const start = dt(events[0]),
    last = events.at(-1);
  const wallMs = last.wallMs ?? dt(last) - start;
  const all = [],
    pending = new Map();
  for (const e of events) {
    if (e.event === "tool") pending.set(e.call, e);
    if (e.event !== "result") continue;
    const s = pending.get(e.call);
    if (!s) throw Error("Tool result without start");
    pending.delete(e.call);
    all.push({
      tool: e.tool,
      begin: dt(s) - start,
      end: dt(e) - start,
      ms: dt(e) - dt(s),
      failed: e.failed,
      version: e.details?.version,
      error: e.error,
    });
  }
  const intervals = (rows) => rows.map((e) => [e.begin, e.end]);
  const toolMs = union(intervals(all));
  const toolTime = (name) => union(intervals(all.filter((a) => a.tool === name)));
  const meshMs = union(intervals(all.filter((a) => a.tool.startsWith("meshy_"))));
  const preview = all.filter((a) => a.tool === "preview_gallery" && !a.failed);
  const selected = all.find((a) => a.tool === "select_result" && !a.failed);
  const early = all.filter((a) => a.failed && a.end <= (all.find((b) => !b.failed)?.begin ?? Infinity));
  const leading = early.length ? events.filter((e) => dt(e) - start <= early.at(-1).end) : [];
  return {
    start: events[0].time,
    end: last.time,
    wallMs,
    images: events.find((e) => e.event === "user")?.images,
    startupMs: events.find((e) => e.event === "user") ? dt(events.find((e) => e.event === "user")) - start : null,
    firstPreviewMs: preview[0]?.end,
    chosenPreviewMs: preview.find((p) => p.version === selected?.version)?.end,
    selectionMs: selected?.end,
    attempts: preview.length,
    selected: selected?.version,
    failedCalls: all.filter((a) => a.failed).length,
    leadingErrors: early.length,
    leadingErrorMs: early.at(-1)?.end ?? 0,
    leadingUsage: usage(leading, rate),
    createMs: toolTime("meshy_create"),
    remeshMs: toolTime("meshy_remesh"),
    previewMs: toolTime("preview_gallery"),
    meshMs,
    localMs: toolMs - meshMs,
    outsideToolsMs: wallMs - toolMs,
    toolMs,
    ...usage(events, rate),
    calls: all,
    incomplete: pending.size > 0 || last.event !== "finish",
  };
}

export function summarize(work, rateName) {
  const rate = rates[rateName];
  if (rateName && !rate) throw Error("Use --rate off-peak or --rate peak");
  const rows = [],
    paid = new Set();
  for (const id of ["T1", "T2", "T3", "T4"]) {
    const base = join(work, id);
    if (!existsSync(base)) continue;
    for (const folder of readdirSync(base)
      .filter((s) => /^run-\d+$/.test(s))
      .sort((a, b) => +a.slice(4) - +b.slice(4))) {
      const dir = join(base, folder);
      const log = readFileSync(join(dir, "events.jsonl"), "utf8")
        .trim()
        .split("\n")
        .map((s) => JSON.parse(s));
      const obs = timing(log, rate);
      const stages = {};
      for (const stage of ["create", "remesh"]) {
        const file = join(dir, stage + ".json");
        if (!existsSync(file)) continue;
        const job = read(file);
        stages[stage] = {
          status: job.status,
          credits: paid.has(job.id) ? 0 : job.consumed_credits,
          serverMs: job.finished_at ? job.finished_at - job.created_at : null,
          submitMs: Date.parse(job.accepted_at) - Date.parse(job.sent_at),
          downloadMs: job.downloaded_at ? Date.parse(job.downloaded_at) - Date.parse(job.download_started_at) : 0,
          triangles: job.model?.triangles,
          target: job.request.target_polycount,
        };
        paid.add(job.id);
      }
      const selected = obs.selected && existsSync(join(dir, "selection.json"));
      const report = selected ? read(join(dir, "v" + obs.selected, "report.json")) : null;
      const credits = Object.values(stages).every((s) => typeof s.credits === "number")
        ? sum(Object.values(stages), (s) => s.credits)
        : null;
      rows.push({
        id,
        folder,
        success: Boolean(selected && log.at(-1).code === 0 && !obs.incomplete),
        ...obs,
        credits,
        stages,
        source: report?.sourceSha256,
        motion: report?.motion,
        frame: report?.frame,
        sweep: report?.sweep,
        render: report?.render,
        warnings: report?.warnings,
      });
    }
  }
  const totals = {};
  for (const k of [
    "wallMs",
    "meshMs",
    "localMs",
    "previewMs",
    "createMs",
    "remeshMs",
    "outsideToolsMs",
    "turns",
    "input",
    "cacheRead",
    "cacheWrite",
    "output",
    "reasoning",
    "totalTokens",
    "credits",
    "estUSD",
    "failedCalls",
  ]) {
    totals[k] = rows.every((r) => typeof r[k] === "number") ? sum(rows, (r) => r[k]) : null;
  }
  if (totals.estUSD !== null) totals.estUSD = Number(totals.estUSD.toFixed(9));
  return { rateName, rate, rows, totals };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      work: { type: "string" },
      rate: { type: "string" },
      csv: { type: "boolean" },
    },
  });
  if (!values.work) throw Error("node tools/gallery/metrics.mjs --work DIR [--rate peak|off-peak] [--csv]");
  const results = summarize(resolve(values.work), values.rate);
  if (!values.csv) console.log(JSON.stringify(results, null, 2));
  else {
    const fields = [
      "id",
      "folder",
      "success",
      "wallMs",
      "firstPreviewMs",
      "chosenPreviewMs",
      "selectionMs",
      "createMs",
      "remeshMs",
      "previewMs",
      "meshMs",
      "localMs",
      "outsideToolsMs",
      "turns",
      "input",
      "cacheRead",
      "cacheWrite",
      "output",
      "reasoning",
      "totalTokens",
      "estUSD",
      "credits",
      "failedCalls",
      "attempts",
      "selected",
    ];
    console.log(fields.join(","));
    for (const row of results.rows) console.log(fields.map((k) => row[k] ?? "").join(","));
  }
}
