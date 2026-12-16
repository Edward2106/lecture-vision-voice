import "@testing-library/jest-dom/vitest";

// Node 25+/26 exposes globalThis.localStorage = undefined without --localstorage-file,
// which shadows jsdom's Storage in Vitest workers. Provide an in-memory Storage shim in tests.
if (typeof window !== "undefined" && (!window.localStorage || typeof window.localStorage.getItem !== "function")) {
  class MemoryStorage implements Storage {
    private store = new Map<string, string>();
    get length(): number {
      return this.store.size;
    }
    clear(): void {
      this.store.clear();
    }
    getItem(key: string): string | null {
      return this.store.has(key) ? (this.store.get(key) ?? null) : null;
    }
    key(index: number): string | null {
      return Array.from(this.store.keys())[index] ?? null;
    }
    removeItem(key: string): void {
      this.store.delete(key);
    }
    setItem(key: string, value: string): void {
      this.store.set(String(key), String(value));
    }
  }
  const storage = new MemoryStorage();
  Object.defineProperty(window, "localStorage", { configurable: true, writable: true, value: storage });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: storage });
}

// jsdom has no native media decoder or resource selection algorithm.
HTMLMediaElement.prototype.load = () => {};

// Silence jsdom's unimplemented canvas stderr noise during axe-core icon-ligature checks.
if (typeof HTMLCanvasElement !== "undefined") {
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext;
}

Object.defineProperty(window, "scrollTo", {
  writable: true,
  value: () => {},
});

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});
