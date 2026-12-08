// The bots' AI worker (viewer ai-worker.js) in a Node `worker_threads`
// Worker, for the headless runner (sim/ai-split-check.mjs `--worker`). The
// parent hands over a MessagePort and a shared flag; each message is answered
// on the port and the flag raised, so the parent can wait for the reply
// synchronously (`Atomics.wait`, `receiveMessageOnPort`) and step its match
// as it always does.

import { parentPort, workerData } from 'node:worker_threads';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { installModuleHooks, routeConsole } from './env.mjs';

installModuleHooks(workerData.viewer);
routeConsole(true);
const { handleAiMessage } = await import(pathToFileURL(path.join(workerData.viewer, 'ai-worker.js')).href);
const flag = new Int32Array(workerData.flag);

parentPort.once('message', ({ port }) => {
  port.on('message', (msg) => {
    let reply;
    try { reply = handleAiMessage(msg); } catch (error) { reply = { type: 'error', error: String(error?.stack ?? error) }; }
    port.postMessage(reply);
    Atomics.store(flag, 0, 1);
    Atomics.notify(flag, 0);
  });
  parentPort.postMessage('ready');
});
