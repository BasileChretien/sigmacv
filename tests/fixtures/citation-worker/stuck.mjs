// Stops answering for good at the first job in the locale "stuck".
import { parentPort } from "node:worker_threads";
let stuck = false;
parentPort.on("message", ({ id, job }) => {
  stuck ||= job.locale === "stuck";
  if (!stuck) parentPort.postMessage({ id, entries: [{ id: "ok", content: job.locale }] });
});
