import { factoryFiles } from '../../scripts/preset-files.mjs'
import { reviewVersion, loadoutVersion } from '../../scripts/review-version.mjs'
import { defineConfig, normalizePath, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'node:path'
import { createReadStream, existsSync } from 'node:fs'

const engineData = normalizePath(resolve(__dirname, '../../packages/engine/src/data')) + '/'
const actionData = new Set(['actions.json', 'execution-damage.json', 'release-action-resources.json', 'release-new-characters.json'])
const warehouseData = new Set([
  'characterBanners.json', 'characters.json', 'limitedCharacterReleaseOrder.json', 'release-new-character-stats.json',
  'release-roster.json', 'release-catalysts.json', 'release-equipment.json', 'release-motives.json', 'release-suits.json',
])

function engineWorkerEntry(): Plugin {
  const virtualId = 'virtual:engine-worker-url'
  const resolvedId = '\0' + virtualId
  const source = 'src/workers/engine.worker.ts'
  let devUrl: string | undefined

  return {
    name: 'engine-worker-entry',
    configResolved(config) {
      if (config.command === 'serve') devUrl = config.base + source
    },
    resolveId(id) {
      if (id === virtualId) return resolvedId
    },
    load(id) {
      if (id !== resolvedId) return
      if (devUrl) return `export default ${JSON.stringify(devUrl)}`
      // Use the main build graph so the page and the worker import the same cacheable modules.
      const worker = this.emitFile({ type: 'chunk', id: resolve(__dirname, source), name: 'engine.worker' })
      return `export default import.meta.ROLLUP_FILE_URL_${worker}`
    },
  }
}

function manualChunks(id: string) {
  if (/\/node_modules\/(?:vue|@vue)\//.test(id)) return 'vue'
  if (!id.startsWith(engineData) || !id.endsWith('.json')) return
  const file = id.slice(engineData.length)
  if (file === 'meta.json') return
  if (warehouseData.has(file)) return 'warehouse-data'
  return actionData.has(file) ? 'action-data' : 'game-data'
}

function factoryPlugin(rules: string): Plugin {
  let files: Record<string, unknown> | undefined
  function built() {
    return files ??= factoryFiles(rules)
  }
  return {
    name: 'factory-presets',
    configureServer(server) {
      server.middlewares.use('/presets/', (req, res, next) => {
        const path = (req.url || '').split('?')[0].replace(/^\//, '')
        // Development only. Never bundle a private workspace or proxy arbitrary paths.
        const source = process.env.SP_PREVIEW_PRESETS
        if (source && /^(?:(?:index|home)\.json|(?:team|roster|clock|original|quick|recommend)\/(?:[0-9a-f]{64}\.(?:bin|json)|keys\.json))$/.test(path)) {
          const file = resolve(source, path)
          if (!existsSync(file)) { res.statusCode = 404; return res.end() }
          res.setHeader('Cache-Control', 'no-store')
          res.setHeader('Content-Type', path.endsWith('.bin') ? 'application/octet-stream' : 'application/json')
          createReadStream(file).on('error', next).pipe(res)
          return
        }
        if (!Object.hasOwn(built(), path)) return next()
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(built()[path]))
      })
    },
    generateBundle() {
      for (const [path, value] of Object.entries(built())) {
        this.emitFile({ type: 'asset', fileName: 'presets/' + path, source: JSON.stringify(value) })
      }
    },
  }
}
const presetRules = process.env.VITE_PUBLIC_TEAMS !== '0' ? reviewVersion() : ''

export default defineConfig({
  base: './',
  define: {
    __REVIEW_RULES__: JSON.stringify(presetRules),
    __LOADOUT_RULES__: JSON.stringify(loadoutVersion()),
    __SITE_BUILD_DATE__: JSON.stringify(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date())),
  },
  plugins: [presetRules && factoryPlugin(presetRules), vue(), engineWorkerEntry(), process.env.VITE_ONLINE_PLAZA === 'toy-structured' && {
    name: 'bilibili-toy-sdk',
    transformIndexHtml: () => [{
      tag: 'script',
      attrs: { src: 'https://s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js', defer: true },
      injectTo: 'head',
    }],
  }, {
    name: 'relative-engine-icons',
    enforce: 'pre',
    transform(code, id) {
      // The engine and its generated catalogs use site-root paths outside Vite.
      if (normalizePath(id).startsWith(normalizePath(resolve(__dirname, '../../packages/engine/src')) + '/')) {
        return code.replace(/(["'])\/game-icons\//g, '$1./game-icons/')
      }
    },
  }],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
      '@sp-lab/engine': resolve(__dirname, '../../packages/engine/src/index.ts'),
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks,
      },
    },
  },
})
