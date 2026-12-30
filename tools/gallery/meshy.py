#!/usr/bin/env python3
"""Submit one Meshy v2 generation and one standalone remesh per output directory."""
import argparse
import base64
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import struct
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[2]
API = "https://api.meshy.ai/openapi/"
FIELDS = ("id", "type", "status", "progress", "created_at", "started_at",
          "finished_at", "consumed_credits", "preceding_tasks")
SECRET = ""


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="milliseconds")


def key():
    if os.getenv("MESHY_API_KEY"):
        return os.environ["MESHY_API_KEY"]
    path = ROOT / ".dev.vars"
    if path.is_file():
        m = re.search(r"(?m)^(?:export\s+)?MESHY_API_KEY\s*=\s*(\S+)", path.read_text())
        if m:
            return m[1].strip("\"'")
    raise ValueError("Set MESHY_API_KEY in the environment or the repository's .dev.vars")


def scrub(s):
    text = str(s).replace(SECRET, "***") if SECRET else str(s)
    return re.sub(r"(?:https?://|data:image/)\S+", "[url]", text)[:360]


def save(path, data):
    with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False) as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")
    Path(f.name).replace(path)


def api(endpoint, body=None):
    if not re.fullmatch(r"(?:text-to-3d|multi-image-to-3d|remesh|tasks/[\w-]{12,90})", endpoint):
        raise ValueError("Invalid Meshy endpoint")
    args = ["curl", "-q", "--http1.1", "-sS", "--connect-timeout", "15", "--max-time", "120",
            "--write-out", "\n%{http_code}", "-H", "@-"]
    # Never put credentials in argv, receipts or logs. A POST is never auto-retried.
    with tempfile.NamedTemporaryFile("wb") as tmp:
        if body is not None:
            tmp.write(json.dumps(body, ensure_ascii=False).encode())
            tmp.flush()
            args += ["-H", "Content-Type: application/json", "--data-binary", "@" + tmp.name]
        env = {k: v for k, v in os.environ.items() if not k.endswith("_API_KEY")}
        p = subprocess.run(args + [API + "v2/" + endpoint], env=env,
                           input="Authorization: Bearer " + SECRET + "\n", text=True, capture_output=True)
    if p.returncode:
        raise RuntimeError("Meshy network " + scrub(p.stderr))
    text, code = p.stdout.rsplit("\n", 1)
    try:
        obj = json.loads(text)
    except ValueError:
        obj = {"message": scrub(text)}
    return int(code), obj


def image(path):
    raw = path.read_bytes()
    if len(raw) > 20_000_000:
        raise ValueError(f"{path.name} exceeds the Meshy 20 MB limit")
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        mime = "image/png"
    elif raw.startswith(b"\xff\xd8\xff"):
        mime = "image/jpeg"
    elif raw.startswith(b"RIFF") and raw[8:12] == b"WEBP":
        mime = "image/webp"
    else:
        raise ValueError(f"{path.name} must be PNG, JPEG or WebP")
    return (f"data:{mime};base64," + base64.b64encode(raw).decode(),
            {"file": path.name, "sha256": hashlib.sha256(raw).hexdigest()})


def request(args):
    if args.action == "remesh":
        original = json.loads((args.out / "create.json").read_text())
        if original.get("status") != "SUCCEEDED":
            raise ValueError("Finish create first")
        if not 100 <= args.triangles <= 300000:
            raise ValueError("Remesh target must be 100–300000 triangles")
        data = dict(input_task_id=original["id"], topology="triangle", target_polycount=args.triangles,
                    target_formats=["glb"])
        return "remesh", data, data
    data = dict(ai_model="meshy-7.5", texture_model="meshy-7", texture_resolution="2k",
                should_texture=True, enable_pbr=False, should_remesh=False, target_formats=["glb"])
    if args.prompt is not None:
        if args.texture_views or not 1 <= len(args.prompt.strip()) <= 800:
            raise ValueError("Text generation needs only a 1–800 character prompt")
        data.update(prompt=args.prompt.strip())
        return "text-to-3d", data, data
    public = dict(data)
    for images, field in ((args.views, "image_urls"), (args.texture_views, "texture_image_urls")):
        if not images:
            continue
        if len(images) > 4:
            raise ValueError(f"Meshy accepts at most 4 images for {field}")
        items = [image(p) for p in images]
        data[field] = [v[0] for v in items]
        public[field] = [v[1] for v in items]
    return "multi-image-to-3d", data, public


def snapshot(obj):
    return {k: obj[k] for k in FIELDS if isinstance(obj.get(k), (str, int, float))}


def submit(args):
    endpoint, data, desc = request(args)
    path = args.out / (args.action + ".json")
    if path.exists():
        job = json.loads(path.read_text())
        if desc != job["request"]:
            raise ValueError("Request differs from existing job. Re-use the original settings to resume.")
        return job
    if not args.yes:
        raise ValueError("Submission spends credits. Add --yes to confirm this stage.")
    lock = path.with_suffix(".pending")
    try:
        with lock.open("x") as f:
            f.write(now())
    except FileExistsError:
        raise ValueError("Uncertain earlier POST. Check Meshy task history before retrying. No duplicate sent.")
    job = dict(endpoint=endpoint, request=desc, sent_at=now())
    code, obj = api(endpoint, data)
    if code not in (200, 201, 202):
        if code in (400, 401, 402, 403, 404, 405, 413, 422, 429):
            lock.unlink()
        raise RuntimeError("Meshy HTTP %s %s" % (code, scrub(obj.get("message", obj))))
    info = obj.get("result", obj)
    info = {"id": info} if isinstance(info, str) else info.get("task", info)
    if not re.fullmatch(r"[\w-]{12,90}", info.get("id", "")):
        raise RuntimeError("Unconfirmed submission, check Meshy task history")
    job.update(accepted_at=now(), **snapshot(info))
    save(path, job)
    lock.unlink()
    return job


def stats(path):
    with path.open("rb") as f:
        magic, version, size, length, kind = struct.unpack("<4sIIII", f.read(20))
        if (magic, version, size, kind) != (b"glTF", 2, path.stat().st_size, 0x4E4F534A) or length > size:
            raise ValueError("Invalid GLB")
        doc = json.loads(f.read(length))
        f.seek(0)
        h = hashlib.sha256()
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    prim = [p for m in doc["meshes"] for p in m["primitives"]]
    if not prim or any(p.get("mode", 4) != 4 for p in prim):
        raise ValueError("Expected triangles in GLB")
    def count(i):
        return doc["accessors"][i]["count"]
    return dict(bytes=size, sha256=h.hexdigest(),
                triangles=sum(count(p.get("indices", p["attributes"]["POSITION"])) // 3 for p in prim),
                vertices=sum(count(p["attributes"]["POSITION"]) for p in prim),
                images=len(doc.get("images", [])), skins=len(doc.get("skins", [])),
                animations=len(doc.get("animations", [])), extensions=doc.get("extensionsRequired", []))


def download(task, dest):
    url = ((task.get("output") or task).get("model_urls") or {}).get("glb", "")
    uri = urlparse(url)
    if uri.scheme != "https" or not (uri.hostname or "").endswith((".meshy.ai", ".amazonaws.com")):
        raise RuntimeError("No GLB from a recognized Meshy CDN")
    part = dest.with_suffix(".glb.part")
    p = subprocess.run(["curl", "-q", "-fsS", "--http1.1", "--connect-timeout", "18", "--retry", "3",
                        "--retry-all-errors", "--max-time", "240", "--max-filesize", "335544320",
                        "--output", str(part), "--config", "-"],
                       input="url = " + json.dumps(url) + "\n", text=True, capture_output=True,
                       env={k: v for k, v in os.environ.items() if not k.endswith("_API_KEY")})
    if p.returncode:
        raise RuntimeError("Download " + scrub(p.stderr))
    result = stats(part)
    part.replace(dest)
    return result


def execute(args):
    global SECRET
    args.out.mkdir(exist_ok=True, parents=True)
    if args.dry_run:
        endpoint, _, desc = request(args)
        return {"endpoint": endpoint, "request": desc, "dry_run": True}
    SECRET = key()
    job = submit(args)
    path = args.out / (args.action + ".json")
    dest = args.out / ("model.glb" if args.action == "remesh" else "original.glb")
    need_file = args.action == "remesh" or args.download
    if job.get("status") == "SUCCEEDED" and (not need_file or (dest.exists() and job.get("model"))):
        if need_file and stats(dest)["sha256"] != job["model"]["sha256"]:
            raise ValueError("Existing GLB differs from receipt")
        return job
    deadline = time.monotonic() + 1800
    errors = 0
    while time.monotonic() < deadline:
        try:
            code, task = api("tasks/" + job["id"])
            if code != 200:
                raise RuntimeError("Meshy poll HTTP " + str(code))
            task = task.get("result", task)
            if task.get("id") != job["id"]:
                raise RuntimeError("Mismatched task ID")
            errors = 0
        except RuntimeError:
            errors += 1
            if errors > 4:
                raise
            time.sleep(4)
            continue
        job.update(snapshot(task))
        job["polls"] = job.get("polls", 0) + 1
        if task["status"] == "SUCCEEDED":
            job.setdefault("observed_at", now())
            save(path, job)
            if need_file:
                job["download_started_at"] = now()
                job["model"] = download(task, dest)
                job["downloaded_at"] = now()
                save(path, job)
            return job
        save(path, job)
        if task["status"] in ("FAILED", "CANCELED", "CANCELLED", "EXPIRED"):
            raise RuntimeError("Task " + task["status"] + " " + scrub(task.get("task_error", "")))
        time.sleep(3)
    raise RuntimeError("Timed out, use the same command and output folder to resume without a second charge")


def parse(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    subs = parser.add_subparsers(dest="action", required=True)
    create = subs.add_parser("create")
    inputs = create.add_mutually_exclusive_group(required=True)
    inputs.add_argument("--prompt")
    inputs.add_argument("--views", type=Path, nargs="+", metavar="IMAGE",
                        help="1–4 PNG, JPEG or WebP files. Meshy treats the first as front.")
    create.add_argument("--texture-views", type=Path, nargs="+", metavar="IMAGE",
                        help="Optional 1–4 separate texture references, in the supplied order")
    create.add_argument("--download", action="store_true", help="Also download the original high-resolution GLB")
    remesh = subs.add_parser("remesh")
    remesh.add_argument("--triangles", type=int, default=10000, help="Target before Mote simplification (default 10000)")
    for sub in (create, remesh):
        sub.add_argument("--out", type=Path, required=True)
        sub.add_argument("--yes", action="store_true", help="Confirm ONE new paid job, if needed")
        sub.add_argument("--dry-run", action="store_true", help="Print just the public request, never submit")
    return parser.parse_args(argv)


if __name__ == "__main__":
    try:
        print(json.dumps(execute(parse()), ensure_ascii=False))
    except Exception as exc:
        sys.exit(scrub(exc))
