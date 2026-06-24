export const projectName = 'edu-platform';

export function assertDefined<T>(value: T | null | undefined, name: string): T {
  if (value === null || value === undefined) {
    throw new Error(`${name} is required`);
  }
  return value;
}

export function asJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}
