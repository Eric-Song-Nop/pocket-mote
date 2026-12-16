import { defineNativeModule } from "@pocketjs/targets/core";
import { m5stackStopwatchHost } from "@pocketjs/targets/m5stack-stopwatch";

/**
 * M5Stack StopWatch hardware services for Mote Dial:
 * core-0 BMI270 IMU + battery polling, haptic vibrator queue, ES8311 bell chime
 * synthesizer, KEYA/KEYB button polling, and `globalThis.__stopwatch` bindings.
 */
export const stopwatchDialModule = defineNativeModule({
  id: "stopwatch-dial-hardware",
  root: import.meta.dir,
  description: "M5Stack StopWatch IMU, battery, haptics, chime audio, and key bindings for Mote Dial",
  depends: [m5stackStopwatchHost],
  espIdf: {
    components: ["esp-idf/stopwatch_dial"],
    requires: ["stopwatch_dial"],
  },
  hooks: {
    headers: ["stopwatch_dial_plugin.h"],
    init: "stopwatch_dial_init",
    onGuestReady: "stopwatch_dial_on_guest_ready",
    buttons: "stopwatch_dial_buttons",
  },
});
