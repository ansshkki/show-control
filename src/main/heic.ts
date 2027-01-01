import { promises as fs } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import convert from 'heic-convert';
void (async () => {
  try {
    const { from, to } = workerData as { from: string; to: string };
    await fs.writeFile(to, Buffer.from(await convert({ buffer: await fs.readFile(from) as unknown as ArrayBuffer, format: 'JPEG', quality: 0.95 })));
    parentPort!.postMessage('ok');
  } catch { parentPort!.postMessage('failed'); }
})();
