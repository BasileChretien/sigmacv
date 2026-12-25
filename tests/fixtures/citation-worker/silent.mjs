// A worker that never answers: what a citation style with an endless loop looks like.
import { parentPort } from "node:worker_threads";
parentPort.on("message", () => {});
