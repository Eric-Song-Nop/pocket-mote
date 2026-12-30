// Explicit Pi extension for experiment.mjs. No shell or arbitrary file access.
// Pi resolves the schema module from its bundled extension dependencies.
import { Type } from "typebox";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { referenceFiles, referenceArgs } from "./views.mjs";

const invoke = promisify(execFile);
const { MOTE_LAB_ROOT: root, MOTE_LAB_TASK: task, MOTE_LAB_BUN: bun } = process.env;
const animate = task === "T3" || task === "T4";
const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const output = (obj, details = {}) => ({ content: [{ type: "text", text: JSON.stringify(obj) }], details });
let version = 0;

async function run(file, args, timeout) {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, LANG: "en_US.UTF-8" };
  for (const k of ["ALL_PROXY", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "no_proxy"])
    if (process.env[k]) env[k] = process.env[k];
  try {
    const { stdout } = await invoke(file, args, { env, timeout, maxBuffer: 1 << 20 });
    return JSON.parse(stdout);
  } catch (err) {
    throw Error(String(err.stderr || err.code || err.message).slice(-1200));
  }
}

async function meshy(action, args) {
  const j = await run(
    "python3",
    [join(root, "tools/gallery/meshy.py"), action, "--out", ".", "--yes", ...args],
    2050000
  );
  return output(
    {
      stage: action,
      status: j.status,
      credits: j.consumed_credits,
      model: j.model,
      next: action === "create" ? "meshy_remesh" : "preview_gallery",
    },
    { stage: action, credits: j.consumed_credits }
  );
}

export default function register(pi) {
  if (!root || !bun || !/^T[1-4]$/.test(task)) throw Error("Launch with tools/gallery/experiment.mjs");
  let chain = Promise.resolve();
  function add(name, description, schema, fn) {
    pi.registerTool({
      name,
      label: name,
      description,
      parameters: Type.Object(schema),
      execute(id, v) {
        const job = chain.then(() => {
          if (existsSync("selection.json")) throw Error("Selection already saved, finish now");
          return fn(v);
        });
        chain = job.catch(() => {});
        return job;
      },
    });
  }
  if (task === "T1") {
    add(
      "meshy_create",
      "Text to GLB. Design the figure yourself. Submit once and wait for the result.",
      { prompt: Type.String({ minLength: 1, maxLength: 800 }) },
      (v) => meshy("create", ["--prompt", v.prompt])
    );
  } else if (task === "T2") {
    const files = referenceFiles("refs");
    const images = Type.Array(Type.String(), { minItems: 1, maxItems: 4 });
    add(
      "meshy_create",
      "Use 1–4 attached filenames in views. Meshy treats the first as front. Only specify textureViews for separate texture guidance.",
      { views: images, textureViews: Type.Optional(images) },
      (v) => meshy("create", referenceArgs(files, v))
    );
  }
  if (!animate)
    add(
      "meshy_remesh",
      "Run one separate Meshy remesh. Default 10000 triangles before Mote simplification.",
      { triangles: Type.Optional(Type.Integer({ minimum: 100, maximum: 300000 })) },
      (v) => meshy("remesh", v.triangles === undefined ? [] : ["--triangles", String(v.triangles)])
    );

  if (animate) {
    add("read_rig", "Read your current rig.js after you have authored it. Initially there is no rig.", {}, () =>
      output(
        existsSync("rig.js")
          ? readFileSync("rig.js", "utf8")
          : "Empty workspace. Write the first script in preview_gallery.rig."
      )
    );
    add(
      "edit_rig",
      "Apply unique literal replacements in order to the current rig.js. Call preview_gallery with no rig to render the edited version.",
      { edits: Type.Array(Type.Object({ before: Type.String(), after: Type.String() })) },
      (v) => {
        let src = readFileSync("rig.js", "utf8");
        for (const { before, after } of v.edits) {
          if (!before || src.split(before).length !== 2)
            throw Error("Match must be unique: " + before.slice(0, 80));
          src = src.replace(before, () => after);
          if (src.length > 64000) throw Error("Rig too long");
        }
        writeFileSync("rig.js", src);
        return output({ edited: v.edits.length });
      }
    );
  }
  const camera = {
    pitch: Type.Optional(Type.Number()),
    lift: Type.Optional(Type.Number()),
    zoom: Type.Optional(Type.Number({ minimum: 0.2, maximum: 2 })),
  };
  const script = Type.Optional(
    Type.String({
      description: "Full plain JS code for duration, bones, weights and pose. No imports or exports.",
    })
  );
  add(
    "preview_gallery",
    (animate
      ? "Submit your complete rig source (or omit rig after edit_rig). Keep the input GLB and yaw. Uses QuickJS, 48 poses, includes image and deformation metrics."
      : "Bake the remeshed model.glb locally and inspect its eight real C views. Yaw changes the model about Y in degrees.") +
      " Omit zoom for automatic fit. Returns a numbered version.",
    animate ? { ...camera, rig: script } : { ...camera, yaw: Type.Optional(Type.Number()) },
    async (v) => {
      if (!existsSync("model.glb")) throw Error("Run meshy_create and meshy_remesh first");
      const folder = "v" + ++version;
      mkdirSync(folder);
      const framing = animate ? json("static/report.json").frame : {};
      const args = ["--no-env-file", join(root, "tools/gallery/cli.ts"), "model.glb", "--out", folder];
      if (animate) {
        if (typeof v.rig === "string") {
          if (v.rig.length > 64000) throw Error("Rig too long");
          writeFileSync("rig.js", v.rig);
        }
        if (!existsSync("rig.js")) throw Error("Provide your JS rig on the first call");
        writeFileSync(folder + "/rig.js", readFileSync("rig.js"));
        args.push("--rig", folder + "/rig.js");
      }
      for (const [k, value] of Object.entries({
        yaw: animate ? framing.yaw : v.yaw,
        pitch: v.pitch ?? framing.pitch,
        lift: v.lift ?? framing.lift,
        zoom: v.zoom,
      })) {
        if (value === undefined) continue;
        if (!Number.isFinite(value)) throw Error("Invalid " + k);
        args.push("--" + k, String(value));
      }
      writeFileSync(folder + "/options.json", JSON.stringify(args.slice(3), null, 2));
      const info = await run(bun, args, 120000);
      const { frame, motion, sweep, render, warnings, reduced, elapsedMs } = info;
      const result = output(
        { version, frame, motion, sweep, render, warnings, reduced, elapsedMs },
        { version, elapsedMs, warnings }
      );
      result.content.push({
        type: "image",
        mimeType: "image/png",
        data: readFileSync(folder + "/preview.png").toString("base64"),
      });
      return result;
    }
  );
  add(
    "select_result",
    "Finalize your preferred successful preview by version number after visual inspection. This locks the result. Then give a short final answer.",
    { version: Type.Integer({ minimum: 1 }) },
    (v) => {
      if (!Number.isInteger(v.version) || v.version < 1 || v.version > version) throw Error("No such version");
      const { motion: m, render: r } = json("v" + v.version + "/report.json");
      if (animate && r.distinctFrames < 2) throw Error("Animation preview is static");
      writeFileSync("selection.json", JSON.stringify({ version: v.version, hash: m.sha256 }) + "\n", {
        flag: "wx",
      });
      return output({ selected: v.version, triangles: m.triangles, keys: m.keys }, { version: v.version });
    }
  );
}
