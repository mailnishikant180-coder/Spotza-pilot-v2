declare module 'bun:test' {
  export const describe: {
    (name: string, fn: () => void): void;
    skipIf(condition: boolean): (name: string, fn: () => void) => void;
  };
  export function it(name: string, fn: () => void | Promise<void>): void;
  export function test(name: string, fn: () => void | Promise<void>): void;
  export function expect<T>(actual: T): {
    toBe(expected: unknown): void;
    toEqual(expected: unknown): void;
    toContain(expected: unknown): void;
    toBeGreaterThan(expected: number): void;
    toBeGreaterThanOrEqual(expected: number): void;
    toBeLessThanOrEqual(expected: number): void;
    toBeNull(): void;
    toMatch(expected: RegExp | string): void;
    toHaveLength(expected: number): void;
    toThrow(expected?: RegExp | string): void;
    not: {
      toContain(expected: unknown): void;
      toBe(expected: unknown): void;
      toBeNull(): void;
      toMatch(expected: RegExp | string): void;
    };
  };
}

declare module 'node:fs' {
  export function readdirSync(path: string): string[];
  export function readFileSync(path: string, encoding: 'utf8'): string;
}

declare module 'node:path' {
  export function join(...paths: string[]): string;
}

declare const process: {
  cwd(): string;
};
