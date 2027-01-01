export class TimeoutError extends Error {}
export function within<T>(p: Promise<T>, ms: number, what = 'timeout'): Promise<T> {
  let t: NodeJS.Timeout;
  return Promise.race([p, new Promise<never>((_, rej) => { t = setTimeout(() => rej(new TimeoutError(what)), ms); })]).finally(() => clearTimeout(t));
}
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
