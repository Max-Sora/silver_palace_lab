import { Worker } from 'node:worker_threads'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { onTestFinished } from 'vitest'
import type { optimizeFromPlayerBox, optimizeTimeline, findRotationImprovements, retryRepeatableRotations, searchTeamRotations, OptimizerProgress } from '../src'

type Jobs = {
  search: (args: Parameters<typeof searchTeamRotations>) => ReturnType<typeof searchTeamRotations>
  retry: (args: Parameters<typeof retryRepeatableRotations>) => ReturnType<typeof retryRepeatableRotations>
  findRotationImprovements: typeof findRotationImprovements
  optimizeTimeline: typeof optimizeTimeline
  optimizeFromPlayerBox: typeof optimizeFromPlayerBox
}
let bundle: string | undefined

// CPU-bound warehouse searches can block the Vitest worker long enough for
// task-report RPCs to expire. Keep assertions and the event loop in Vitest,
// and run the actual engine, with the same input, on a disposable thread.
export function runSearch<K extends keyof Jobs>(job: K, input: Parameters<Jobs[K]>[0],
  onProgress?: (p: OptimizerProgress) => void,
): Promise<ReturnType<Jobs[K]>> {
  bundle ??= buildSync({
    stdin: {
      contents: `import { parentPort, workerData } from 'node:worker_threads'
        import { optimizeTimeline, optimizeFromPlayerBox, findRotationImprovements, retryRepeatableRotations, searchTeamRotations } from './index'
        const { job, input, progress } = workerData
        const result = job === 'search' ? searchTeamRotations(...input)
          : job === 'retry' ? retryRepeatableRotations(...input)
          : job === 'optimizeTimeline' ? optimizeTimeline(input)
          : job === 'findRotationImprovements' ? findRotationImprovements(input)
          : optimizeFromPlayerBox(input, progress ? update => parentPort.postMessage({ update }) : undefined)
        parentPort.postMessage({ result })`,
      resolveDir: fileURLToPath(new URL('../src/', import.meta.url)), loader: 'ts',
    }, platform: 'node', format: 'cjs', bundle: true, write: false,
  }).outputFiles[0].text
  const worker = new Worker(bundle, { eval: true, workerData: { job, input, progress: !!onProgress } })
  onTestFinished(async () => { await worker.terminate() })
  return new Promise((resolve, reject) => {
    worker.on('message', msg => {
      if ('update' in msg) {
        try { onProgress?.(msg.update) } catch (error) { reject(error) }
      } else resolve(msg.result)
    })
    worker.on('error', reject)
    worker.on('exit', code => reject(new Error(`Search worker exited without a result (${code})`)))
  })
}
