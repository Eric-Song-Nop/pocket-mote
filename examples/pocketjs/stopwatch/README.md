# Ocean Atlas on M5Stack StopWatch

The ESP32-S3 runs the [same PocketJS TSX page](../app/OceanAtlas.tsx)
and [Three.js scene](../app/mote.json) as the [SF32LB57 program](../sf32lb57/README.md).
The build host runs Three.js and packs the skeleton, mesh, camera and animation
into the application bundle. On the watch, Mote draws a **256×256 BGR565 texture**
and the PocketJS software renderer composes the **352×264 viewport** and controls
on a **466×466 RGB565 surface**. Core 1 runs QuickJS, Mote and composition.
Core 0 transfers changed windows to the CO5300 through two 32-row DMA buffers.

Drag the scene to orbit, tap the scene to reset the camera and animation,
and tap Pause or Resume to control playback.

## Build

Follow the [PocketJS setup](../README.md#build-the-application-packages).
Use ESP-IDF 6.0, 6.1 or 6.2 with the Xtensa Rust toolchain installed as
`esp`. The tested sources are ESP-IDF `188e3e55bb2` and
[the M5Stack StopWatch BSP](https://github.com/pocket-nexus/m5stack-firmware) `705564d`.
The BSP comes from `platforms/esp-idf/m5_bsp_stopwatch` in that checkout.
PocketJS components come from `POCKETJS_ROOT`. From the Mote root, run

```sh
source ~/export-esp.sh
source /path/to/esp-idf/export.sh
export POCKETJS_ROOT=/path/to/pocketjs
export M5STACK_ROOT=/path/to/m5stack-firmware
bash examples/pocketjs/stopwatch/build.sh
```

The output is `.pocket-build/pocketjs/stopwatch/idf/mote_stopwatch.bin`.

### Build Mote Dial (4-in-1 3D Watch Suite)

Pass `dial` to build the multi-app circular watch suite ([`dial/`](../dial/DialApp.tsx)):
- **CHRONO**: 3D mechanical tourbillon stopwatch synced to live milliseconds with lap splits and unwind reset.
- **FATE D20**: 3D jewel crystal polyhedron with flick physics, physical shake-to-roll (BMI270 IMU), D20/D6/D100 and Oracle modes.
- **ORBIT**: 3D solar orrery reflex timing game with an outer target lock arc aligned to the orbiting moon.
- **FOX PET**: Interactive 3D meadow fox companion with petting, treats, shake zoomies and a 4-4-4-4 Zen breathing pacer.

All four mini-apps support touch gestures, front buttons (`KEYA` primary, `KEYB` secondary), BMI270 tilt/shake, vibration feedback and speaker chimes.

```sh
bash examples/pocketjs/stopwatch/build.sh dial
```

The output is `.pocket-build/pocketjs/stopwatch-dial/idf/mote_stopwatch.bin`.
For a StopWatch with a matching [partition table](partitions.csv), a working
bootloader and a backup, select the USB Serial/JTAG port by MAC and write
the **factory application at 0x10000**. This leaves the bootloader, partition
table, NVS and FAT storage in place.

```sh
python -m serial.tools.list_ports -v
python -m esptool --chip esp32s3 -p "$PORT" read-mac
python -m esptool --chip esp32s3 -p "$PORT" -b 921600 write-flash 0x10000 \
  .pocket-build/pocketjs/stopwatch/idf/mote_stopwatch.bin
```

## Measure

Keep playback active and leave the touch surface clear for the sample.
Use the USB serial number in colon-separated MAC form.

```sh
python examples/pocketjs/stopwatch/verify.py "$MAC" --runs 5 --gestures
```

Each run drains the presenter and LCD DMA before starting and after the last
of **90 updates**. FPS counts completed LCD frames over wall time. A valid
active run has 90 scene draws and 90 LCD frames. The `ui`, `draw`, `upload`
and `present` values are mean microseconds on the app core. The last value
includes software composition and queue submission. LCD transfers overlap
work on the next frame. The driver reports `late` and `unsynced` per run.

The script exports one checksummed full repaint outside the timed loop.
`--gestures` injects contacts through the input API, checks that pause stops
both drawing and LCD output, compares reset and rotated frames, and resumes
playback. Logs and PNGs stay under `.pocket-build/validation/mote-stopwatch/`.
