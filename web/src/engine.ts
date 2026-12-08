import type { Operations, Reply } from './contracts';
import { maxReportBytes, maxScenarioBytes } from './scenarios';

export class Cancelled extends Error {}
type Pending = { id: string; resolve: (value: unknown) => void; reject: (error: Error) => void };

export class Engine {
  private worker?: Worker;
  private epoch = 0;
  private nextId = 0;
  private ready?: Promise<void>;
  private pending?: Pending;
  private loadingReject?: (error: Error) => void;
  private timer?: number;

  get initialized() { return this.worker !== undefined && this.loadingReject === undefined; }

  boot(): Promise<void> {
    if (this.ready) return this.ready;
    const epoch = ++this.epoch;
    this.ready = new Promise((resolve, reject) => {
      this.loadingReject = reject;
      const fail = (message: string) => {
        if (epoch === this.epoch) this.stop(new Error(message));
      };
      this.timer = window.setTimeout(() => fail('Runtime startup timed out. Retry or use the native CLI.'), 45000);
      try {
        this.worker = new Worker(new URL('runtime/worker.js', document.baseURI), { type: 'module' });
      } catch {
        queueMicrotask(() => fail('This browser could not start the engine worker.'));
        return;
      }

      this.worker.addEventListener('error', () => fail('Runtime asset could not load. Retry or use the native CLI.'));
      this.worker.addEventListener('messageerror', () => fail('The worker returned unreadable data.'));
      this.worker.addEventListener('message', ({ data }) => {
        if (epoch !== this.epoch) return;
        if (data?.kind === 'ready') {
          window.clearTimeout(this.timer);
          this.loadingReject = undefined;
          resolve();
        } else if (data?.kind === 'startupError') {
          fail(typeof data.message === 'string' ? data.message : 'Runtime startup failed.');
        } else if (data?.kind === 'response') {
          this.receive(data.json);
        }
      });
    });
    return this.ready;
  }

  async request<K extends keyof Operations>(op: K, input: Operations[K]['input']): Promise<Operations[K]['output']> {
    const ready = this.boot();
    const epoch = this.epoch;
    await ready;
    if (epoch !== this.epoch || !this.worker) throw new Cancelled();
    if (this.pending) throw new Error('An engine request is already in progress.');

    const id = `web-${++this.nextId}`;
    const json = JSON.stringify({ schemaVersion: 1, requestId: id, op, payload: input });
    if (new TextEncoder().encode(json).length > (op === 'verify' ? maxReportBytes : maxScenarioBytes))
      throw new Error('The combined request exceeds the engine size limit.');
    return new Promise((resolve, reject) => {
      this.pending = { id, resolve: value => resolve(value as Operations[K]['output']), reject };
      this.worker?.postMessage({ kind: 'request', json });
    });
  }

  cancel() { this.stop(new Cancelled()); }

  private receive(source: unknown) {
    let reply: Reply<unknown>;
    try {
      if (typeof source !== 'string') throw new Error();
      reply = JSON.parse(source) as Reply<unknown>;
      if (reply.schemaVersion !== 1) throw new Error();
    } catch {
      this.stop(new Error('The engine returned an unreadable response.'));
      return;
    }

    const pending = this.pending;
    if (!pending || (reply.requestId !== pending.id && (reply.ok || reply.requestId !== 'invalid-request'))) return;
    this.pending = undefined;
    if (reply.ok) pending.resolve(reply.result);
    else pending.reject(new Error(`${reply.error.path ? reply.error.path + ' · ' : ''}${reply.error.message}`));
  }

  private stop(error: Error) {
    this.epoch++;
    window.clearTimeout(this.timer);
    this.worker?.terminate();
    this.pending?.reject(error);
    this.loadingReject?.(error);
    this.worker = undefined;
    this.pending = undefined;
    this.loadingReject = undefined;
    this.ready = undefined;
  }
}
