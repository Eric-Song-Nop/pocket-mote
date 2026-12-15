"""Collect timings or retrieve a checksummed RGB565 frame over the Mosaico console."""
import argparse
import csv
from pathlib import Path
import re
from statistics import median
import struct
import time
import zlib

import serial


def command(port, request, terminator, *, prefix="three"):
    with serial.Serial(port, 1000000, timeout=0.2) as uart:
        uart.write(f"{prefix} {request}\r".encode())
        data = bytearray()
        end = time.monotonic() + 90
        while time.monotonic() < end:
            data.extend(uart.read(4096))
            if re.search(terminator, data[-4200:]):
                return data.decode("ascii", errors="replace")
        raise TimeoutError(f"{prefix} {request}: {data[-240:]}")


def summarize(logs, output, task="bench"):
    samples, hashes = {}, {}
    expected = {"skin": (2,), "bench": (4, 8), "soft": (12,)}[task]
    times = ["transform", "light", "draw", "epic_wait", "submit", "worst"]
    labels = ["mode", "quads"]
    if task == "soft":
        times.append("copy")
        labels.append("path")
    for log in logs:
        rows = re.findall(r"\[three\] mode=(.+?)\r?\n\[us\] (.+)", log)
        if len(rows) not in expected:
            raise ValueError("Incomplete benchmark")
        seen = set()
        for frame, row in rows:
            fields = dict(pair.split("=") for pair in ("mode=" + frame + " " + row).split())
            key = fields["mode"], int(fields["mesh"])
            if task == "soft":
                check = fields["hash"]
                if not re.fullmatch("[0-9a-f]{8}", check) or hashes.setdefault(key, check) != check:
                    raise ValueError(f"Final pixels differ for {key}")
                path = fields["path"]
                if path not in ("cpu-ram", "cpu-lcd", "epic-lcd"):
                    raise ValueError(f"Unknown output path {path}")
                if path.startswith("cpu-") and int(fields["epic_wait"]):
                    raise ValueError("Unexpected EPIC wait during CPU copy")
                if path == "cpu-ram" and int(fields["submit"]):
                    raise ValueError("Unexpected LCD submission during offscreen run")
                key += (path,)
            if key in seen:
                raise ValueError(f"Duplicate row for {key}")
            seen.add(key)
            fps = 1000 * int(fields["frames"]) / int(fields["ms"])
            samples.setdefault(key, []).append([fps] + [int(fields[k]) for k in times])
        if task == "soft" and len(hashes) != 4:
            raise ValueError("Expected three output paths for each of four meshes")
    writer = csv.writer(output)
    writer.writerow([*labels, "fps", *(k + "_us" for k in times)])
    for key, values in samples.items():
        if len(values) != len(logs):
            raise ValueError(f"Inconsistent benchmark for {key}")
        writer.writerow([*key, *(round(median(column), 3) for column in zip(*values))])


def decode(log):
    header = re.search(r"RGB565 (\d+) ([\da-f]{4})", log)
    if not header:
        raise ValueError("Missing frame header")
    width, background = header.groups()
    width = int(width)
    pixels = [int(background, 16)] * (width * width)
    for start, values in re.findall(r"P([\da-f]{6})([\da-f]{96})", log):
        offset = int(start, 16)
        pixels[offset:offset + 24] = struct.unpack(">24H", bytes.fromhex(values))
    checksum = 2166136261
    for v in pixels:
        checksum = (checksum ^ v) * 16777619 & 0xffffffff
    if f"END {checksum:08x}" not in log:
        raise ValueError("Frame checksum mismatch")
    return width, pixels


def png(width, pixels):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    rows = bytearray()
    for i, v in enumerate(pixels):
        if i % width == 0:
            rows.append(0)
        rows.extend(((v >> 11) * 255 // 31, ((v >> 5) & 63) * 255 // 63, (v & 31) * 255 // 31))
    header = struct.pack(">IIBBBBB", width, width, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("port")
    parser.add_argument("out", type=Path)
    parser.add_argument("--runs", type=int, default=1, help="benchmark repetitions for medians.csv")
    parser.add_argument("tasks", nargs="+", help="bench, skin, soft, native, cpu, matrix, vertices, heart, app[:0-47], fox[:0-47], orca[:0-47]")
    args = parser.parse_args()
    if args.runs < 1:
        parser.error("--runs must be positive")
    args.out.mkdir(parents=True, exist_ok=True)
    reference = None
    for task in args.tasks:
        if task in ("bench", "skin", "soft"):
            logs = []
            for i in range(args.runs):
                log = command(args.port, task, rb"\[three\] done")
                (args.out / f"{task}-{i+1}.log").write_text(log)
                print(log, flush=True)
                logs.append(log)
            with (args.out / ("medians.csv" if task == "bench" else f"{task}.csv")).open("w", newline="") as output:
                summarize(logs, output, task)
            continue
        if not re.fullmatch(r"native|cpu|matrix|vertices|heart|(?:app|fox|orca)(?::(?:[0-9]|[1-3][0-9]|4[0-7]))?", task):
            parser.error(f"invalid task {task}")
        request = task.replace(":", " ")
        for attempt in range(3):
            try:
                width, frame = decode(command(args.port, f"snap {request}", rb"END [\da-f]{8}"))
                break
            except ValueError as error:
                if attempt == 2:
                    raise
                print(f"{task}: {error}, retrying", flush=True)
        task = task.replace(":", "-")
        print(f"{task}: verified {width}x{width}", flush=True)
        (args.out / f"{task}.png").write_bytes(png(width, frame))
        if task == "native":
            reference = frame
        elif reference and task in ("matrix", "vertices", "cpu"):
            changed = sum(a != b for a, b in zip(reference, frame))
            print(f"{task}: {changed}/{len(frame)} pixels differ from native")
