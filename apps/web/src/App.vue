<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, type Component } from 'vue'
import meta from '../../../packages/engine/src/data/meta.json'
import { createPagePrefetcher } from './composables/pagePrefetch'
import { activePage, openSharedPage, publicTeamsEnabled, pageLoadingProgress, setTheme, settingsOpen, theme, type NavPage } from './composables/workspaceNavigation'
import PageLoadStatus from './components/PageLoadStatus.vue'
import { loadWithProgress, shellProgress } from './loadingProgress'
import { canPublish, publishDialog, refreshPublications } from './composables/plazaPublishing'

const loadWorkspace = () => import('./composables/useLabStore')
const updateDate = __SITE_BUILD_DATE__
const notesOpen = ref(false)
type PageModule = { default: Component }

const pageLoaders = {
  support: () => import('./components/SupportView.vue'),
  growth: () => import('./components/GrowthView.vue'),
  teams: publicTeamsEnabled ? () => import('./components/PublicTeamsView.vue') : () => import('./components/PlazaView.vue'),
  plaza: () => import('./components/PlazaView.vue'),
  optimizer: () => import('./components/OptimizerPage.vue'),
  build: () => import('./components/BuildWorkspaceView.vue'),
  timeline: () => import('./components/TimelineView.vue'),
  catalog: () => import('./components/CatalogView.vue'),
} satisfies Record<NavPage, () => Promise<PageModule>>

const pageModules = new Map<NavPage, Promise<PageModule>>()
const loadedPages = new Set<NavPage>()
const prefetchAttempts = new Set<NavPage>()
let firstPageLoad = true
const pagePrefetch = createPagePrefetcher(() => {
  if (activePage.value === 'optimizer' || !loadedPages.has(activePage.value)) return
  const next = navItems.find(({ id }) => !pageModules.has(id) && !prefetchAttempts.has(id))
  if (!next) return

  prefetchAttempts.add(next.id)
  return () => getPageModule(next.id)
})

function getPageModule(page: NavPage): Promise<PageModule> {
  const cached = pageModules.get(page)
  if (cached) return cached

  const request = pageLoaders[page]().then((view) => {
    loadedPages.add(page)
    return view
  }, (error) => {
    pageModules.delete(page)
    throw error
  })
  pageModules.set(page, request)
  return request
}

function loadPage(page: NavPage) {
  return defineAsyncComponent({
    loader: async () => {
      const start = firstPageLoad ? shellProgress : 0
      firstPageLoad = false
      pageLoadingProgress[page] = start
      await nextTick()
      return loadWithProgress(async () => {
        if (page === 'optimizer') return (await getPageModule(page)).default
        const [view, { useLabStore }] = await Promise.all([getPageModule(page), loadWorkspace()])
        const ready = useLabStore().initFromIndexedDb()
        if (page === 'teams') await ready
        pagePrefetch.schedule()
        return view.default
      }, (completed, total) => {
        pageLoadingProgress[page] = start + Math.floor(completed * (100 - start) / total)
      })
    },
    loadingComponent: PageLoadStatus,
    errorComponent: PageLoadStatus,
    delay: 0,
  })
}

const pages = {
  plaza: loadPage('plaza'),
  support: loadPage('support'),
  growth: loadPage('growth'),
  teams: loadPage('teams'),
  optimizer: loadPage('optimizer'),
  build: loadPage('build'),
  timeline: loadPage('timeline'),
  catalog: loadPage('catalog'),
} satisfies Record<NavPage, Component>
const currentPage = computed(() => pages[activePage.value])
const DeskView=defineAsyncComponent(()=>import('./components/TeamWorkspace.vue'))
const shelfSeen=ref(activePage.value==='teams')
import {watch} from 'vue'
watch(activePage,p=>{if(p==='teams')shelfSeen.value=true})
function home(){activePage.value='teams';window.dispatchEvent(new Event('sp-home'))}

const PublishPlazaModal = canPublish
  ? defineAsyncComponent(() => import('./components/PublishPlazaModal.vue'))
  : null
onMounted(() => { void refreshPublications() })
const TrialBar = defineAsyncComponent(() => import('./components/TrialBar.vue'))
const SettingsModal = defineAsyncComponent(() => import('./components/SettingsModal.vue'))
const MechanicsNotesDialog = defineAsyncComponent(() => import('./components/MechanicsNotesDialog.vue'))

const navItems: Array<{ id: NavPage; label: string }> = [
  ...(publicTeamsEnabled ? [{ id: 'teams' as const, label: '配队排行榜' }] : []),
  ...(publicTeamsEnabled ? [{ id:'support' as const, label:'辅助榜' }] : []),
  { id: 'growth',label:'角色养成' },
  { id: 'optimizer', label: '仓库与寻优' },
  { id: 'timeline', label: '配装与排轴' },
  { id: 'plaza', label: '轴广场' },
  { id: 'catalog', label: '图鉴与连招' },
]

onMounted(() => window.addEventListener('hashchange', openSharedPage))
onUnmounted(() => {
  pagePrefetch.stop()
  window.removeEventListener('hashchange', openSharedPage)
})
</script>

<template>
  <div class="app-shell" :class="{'player-space':activePage==='timeline'||activePage==='build'}">
    <header class="topbar">
      <div class="brand" role="button" tabindex="0" @click="home" @keydown.enter="home" style="cursor:pointer">
        <span class="brand-name">白银之城<wbr>排轴实验室</span>
        <span class="brand-badge">
          {{ meta.gameVersion }} · <time :datetime="updateDate" title="网站更新日期（北京时间）">{{ updateDate }}</time>
        </span>
      </div>

      <nav class="nav-tabs" aria-label="主导航">
        <button
          v-for="item in navItems"
          :key="item.id"
          type="button"
          class="nav-tab"
          :class="{ active: activePage === item.id }"
          :aria-current="activePage === item.id ? 'page' : undefined"
          @click="activePage = item.id"
        >
          <span>{{ item.label }}</span>
        </button>
      </nav>

      <div class="topbar-actions">
        <button
          type="button"
          class="btn btn-sm"
          @click="setTheme(theme === 'light' ? 'dark' : 'light')"
        >
          {{ theme === 'light' ? '夜间模式' : '浅色模式' }}
        </button>
        <button type="button" class="btn btn-sm" @click="settingsOpen = true">设置</button>
        <button type="button" class="btn btn-sm btn-danger" aria-haspopup="dialog" @click="notesOpen = true">待确认机制</button>
      </div>
    </header>

    <main class="main-container">
      <div v-if="shelfSeen&&publicTeamsEnabled" v-show="activePage==='teams'" class="team-list-page">
        <component :is="pages.teams" />
      </div>
      <DeskView v-if="activePage==='timeline'||activePage==='build'"/>
      <component v-else-if="activePage!=='teams'||!publicTeamsEnabled" :is="currentPage" />
    </main>

    <SettingsModal v-if="settingsOpen" />
    <PublishPlazaModal v-if="PublishPlazaModal && publishDialog" />
    <MechanicsNotesDialog v-if="notesOpen" @close="notesOpen = false" />
  </div>
</template>

<style scoped>
@media (max-width: 960px) {
  .topbar {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 6px 10px;
    height: auto;
    padding: 8px 12px;
  }
  .topbar .brand { grid-row: 1; grid-column: 1; min-width: 0; }
  .topbar-actions { grid-row: 1; grid-column: 2; justify-content: flex-end; }
  .topbar-actions .btn { white-space: nowrap; }
  .nav-tabs { grid-row: 2; grid-column: 1 / -1; min-width: 0; }
}

@media (max-width: 540px) {
  .topbar .brand { flex-wrap: wrap; gap: 3px; white-space: normal; font-size: 13px; }
  .brand-badge time { white-space: nowrap; }
}
@media(max-width:1380px) {
 .topbar{gap:8px}
 .brand-badge{display:none}
 .nav-tab{padding-inline:10px}
}
@media(max-width:1120px) {
 .main-container{padding:10px 12px 24px}
 .nav-tab,.topbar-actions button{min-height:44px;font-size:.875rem}
 .brand-badge{display:none}
}
@media(max-width:720px) {
 .main-container{padding-inline:8px;padding-bottom:max(24px,env(safe-area-inset-bottom))}
 .topbar{padding:4px 8px;gap:1px}
 .topbar-actions{gap:4px}
 .topbar-actions button{padding:4px 6px}
 .nav-tabs{scrollbar-width:none}
 .brand{font-size:.875rem!important;line-height:1.3}
 .brand-name{word-break:keep-all;overflow-wrap:anywhere}
}
.player-space .topbar{position:static}
.player-space .main-container{padding-top:0}
@media(max-width:1040px){
 .player-space .topbar{position:static}
 .player-space .main-container{padding-top:0}
}
</style>
