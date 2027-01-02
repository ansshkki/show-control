export {};
declare global {
  interface Window { bridge: { testing: boolean; send(ch: string, data?: unknown): void; call<T = unknown>(ch: string, data?: unknown): Promise<T>; on(ch: string, fn: (data: any) => void): () => void; pathOf(f: File): string } }
}
