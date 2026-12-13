/// <reference lib="webworker" />
import { sunHours, type SunHoursInput } from "./sunhours";

/** Runs the sun-hours map off the main thread, so the 3D view keeps moving meanwhile. */
const ctx = self as unknown as DedicatedWorkerGlobalScope;
ctx.onmessage = (e: MessageEvent<SunHoursInput>) => {
  const res = sunHours(e.data);
  ctx.postMessage(res, [res.hours.buffer]);
};
