import { reactive, ref, watch } from 'vue'
import { shareKeyFromLocation } from '../storage/shareLocation'

export const publicTeamsEnabled = import.meta.env.VITE_PUBLIC_TEAMS !== '0'
const navPages = ['build', 'timeline', 'plaza', 'optimizer', 'catalog', 'teams', 'growth', 'support'] as const
export type NavPage = typeof navPages[number]

export const workSlot = ref<number | null>(null)
export const focusBuild=ref<'book'|'suit'|'motive'|null>(null)
const activePageKey = 'sp-lab-active-page'
export const workspaceStorageKey = 'sp-lab-last-workspace-v1'
export const plazaStartupQuery = ref('')
let plazaStartupSelection: string | undefined

export function selectPlazaStartupItem(id: string) {
  plazaStartupSelection = id
}

export function takePlazaStartupSelection() {
  const selected = plazaStartupSelection
  plazaStartupSelection = undefined
  return selected
}

function hasShareLink(): boolean {
  return typeof window !== 'undefined' && Boolean(shareKeyFromLocation(window.location))
}

function initialPage(): NavPage {
  if (hasShareLink()) return 'plaza'
  if(publicTeamsEnabled&&typeof location!=='undefined'&&(!location.hash||location.search.includes('lineup=')))return 'teams'
  if (publicTeamsEnabled && typeof location !== 'undefined' && (new URLSearchParams(location.search).has('preset') || new URLSearchParams(location.search).has('board'))) return 'teams'
  try {
    const saved = localStorage.getItem(activePageKey)
    if (saved === 'teams' && !publicTeamsEnabled) return 'plaza'
    return navPages.find((page) => page === saved) ?? (publicTeamsEnabled ? 'teams' : 'plaza')
  } catch {
    return 'plaza'
  }
}

export const activePage = ref<NavPage>(initialPage())
export const pageLoadingProgress = reactive<Partial<Record<NavPage, number>>>({})
let openingSharePage = false
watch(activePage, (page) => {
  if (openingSharePage) return
  try {
    localStorage.setItem(activePageKey, page)
  } catch {
    // The selected page still works when browser storage is unavailable.
  }
}, { flush: 'sync' })
export function openSharedPage() {
  if (!hasShareLink()) return
  openingSharePage = true
  activePage.value = 'plaza'
  openingSharePage = false
}

export const theme = ref<'light' | 'dark'>(
  typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
)
export const settingsOpen = ref(false)

export function setTheme(next: 'light' | 'dark') {
  theme.value = next
  document.documentElement.dataset.theme = next
  document.documentElement.style.colorScheme = next
  try {
    localStorage.setItem('sp-lab-theme', next)
  } catch {
    // ignore
  }
}
