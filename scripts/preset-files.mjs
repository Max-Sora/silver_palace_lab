import { buildSync } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

/** Compile only the public factory entry. A private catalogue is overlaid outside the repository. */
export function factoryFiles(rules) {
  const bundle = buildSync({
    entryPoints: [fileURLToPath(new URL('./preset-factory.ts', import.meta.url))],
    bundle: true, write: false, platform: 'node', target: 'node20', format: 'cjs',
    alias: { '@sp-lab/engine': fileURLToPath(new URL('../packages/engine/src/index.ts', import.meta.url)) },
  })
  const bytes = execFileSync(process.execPath, ['-', rules], {
    input: bundle.outputFiles[0].contents, maxBuffer: 8 * 1024 * 1024,
  })
  return JSON.parse(bytes.toString())
}
