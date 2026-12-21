import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'

/** Only transitively used scoring code, active catalogues and defaults. No git, UI, local notes or clock time. */
export function reviewVersion() {
  const result = buildSync({
    absWorkingDir: fileURLToPath(new URL('../packages/engine/src/', import.meta.url)),
    stdin: { contents: [
      "export { reviewRotation } from './rotationReview'",
      "export { describeWindow } from './windowMetrics'",
      "export { createDefaultFormulaConfig } from './equipmentCatalog'",
    ].join('\n'), loader: 'ts', resolveDir: fileURLToPath(new URL('../packages/engine/src/', import.meta.url)) },
    target: 'es2022', platform: 'browser', format: 'esm', bundle: true, minify: true, write: false, legalComments: 'none',
  })
  return createHash('sha256').update(result.outputFiles[0].contents).digest('hex')
}
