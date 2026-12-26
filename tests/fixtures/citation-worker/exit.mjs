// A worker that stops without an error.
import { parentPort } from "node:worker_threads";
parentPort.on("message", () => process.exit(0));
