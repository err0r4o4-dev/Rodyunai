// On Windows, a lowercase drive letter (common in IDE terminals) makes Vitest load itself twice
// and fail with "failed to find the current suite". Start it from a normalized path instead.
import { spawnSync } from 'node:child_process'

const cwd = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase())
const { status } = spawnSync(
  process.execPath,
  [`${cwd}/node_modules/vitest/vitest.mjs`, 'run', ...process.argv.slice(2)],
  { cwd, stdio: 'inherit' },
)
process.exit(status ?? 1)
