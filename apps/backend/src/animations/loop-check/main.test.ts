import { afterEach, expect, it, vi } from 'vitest';

const { argv, exitCode } = process;

afterEach(() => {
  process.argv = argv;
  process.exitCode = exitCode;
  vi.restoreAllMocks();
});

it('ends with exit code 1 and says how to call it when the style is unknown', async () => {
  const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  process.argv = ['node', 'main.js', 'subtle_motion'];

  await import('./main.js');

  expect(process.exitCode).toBe(1);
  expect(write).toHaveBeenCalledWith('loop check: usage: main.js <slow_zoom|parallax>\n');
});
