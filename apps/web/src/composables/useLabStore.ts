import { computed, ref, shallowRef, watch } from 'vue'
import {
  ACTIONS_BY_CHAR,
  ACTION_MAP,
  CHARGE_SEGMENT_MAP,
  CHARGE_SEGMENTS_BY_ACTION,
  CHARACTERS,
  CHARACTER_MAP,
  ENEMY_MAP,
  alignCoaxialSwitches,
  analyzeRotationUltimateEfficiency,
  buildVisualTimeline,
  calculationTickFromVisual,
  clearUnsupportedRevelation,
  computeTeamStats,
  createDefaultTeam,
  createDefaultFormulaConfig,
  reviewRotation,
  measureInputs,
  fixedWindow,
  getDefaultEnemy,
  getComboActionDurationTicks,
  getFiniteEnemyHp,
  getHudStateAtTick,
  moveSelectedStepEarlier,
  normalizeRotationSteps,
  prepareInsertionTick,
  rankLoadoutForSlot,
  replayRotation,
  rotationSettingsForObjective,
  summarizeRotation,
  SWITCH_CHARACTER_ACTION_ID,
  configForRotation,
  simulateTimeline,
  mergeChargeSteps,
  toVisualRotationSteps,
  visualEndTickForBattleDuration,
} from '@sp-lab/engine'
import type {
  CatalystOptimizationRequest,
  CatalystRecommendation,
  CharacterLoadoutRankingResult,
  OptimizerRequest,
  OptimizerCandidate,
  OptimizerIdleReplacement,
  OptimizerProgress,
  OptimizerResult,
  OptimizerStandings,
  ReviewInput,
  RotationStep,
  RotationImprovementCandidate,
  RotationStatistics,
  RotationSearchMode,
  RotationSearchPolicy,
  RotationObjective,
  RotationSettings,
  TimelineOptimizationRequest,
  TeamMemberBuild,
  TimelineResult,
} from '@sp-lab/engine'
import { defaultKey, inspectReference, type Preset, type PresetCheck } from '../storage/presetCatalog'
import { shareKeyFromLocation } from '../storage/shareLocation'
import { storage, type PresetOrigin, type SavedRotationPlan } from '../storage/storageAdapter'
import { callWorker } from '../workers/engineClient'
import type { PlazaRotationItem } from '../storage/plazaAdapter'
import { usePlayerBoxStore } from './usePlayerBoxStore'
import { activePage, publicTeamsEnabled, setTheme, settingsOpen, theme, workspaceStorageKey, type NavPage } from './workspaceNavigation'

const {
  activeBox, activeBoxId, boxes, detectiveGender, hiddenDetectiveId, formulaConfig, optimizerOptions, optimizerRunning,
  initializePlayerBoxes, migrateBoxesDetective, persistActiveBox,
} = usePlayerBoxStore()
const authorSignatureKey = 'sp-lab-author-signature'

function loadAuthorSignature(): string {
  try {
    return (localStorage.getItem(authorSignatureKey) ?? '').trim().slice(0, 24)
  } catch {
    return ''
  }
}

const authorSignature = ref(loadAuthorSignature())
watch(authorSignature, (signature) => {
  try {
    if (signature) localStorage.setItem(authorSignatureKey, signature)
    else localStorage.removeItem(authorSignatureKey)
  } catch {
    // The signature remains available in this session.
  }
}, { flush: 'sync' })

const strategyModalOpen = ref(false)
const activePlanId = ref<string | null>(null)
let workspaceVersion = 0
const planTitle = ref('')
const planNote = ref('')
const clipboardSteps = ref<RotationStep[]>([])

const team = ref<TeamMemberBuild[]>(createDefaultTeam())
const initialForegroundSlot = computed(() => team.value.find(({ characterId }) => characterId)?.slot)
interface TeamHistoryEntry {
  teamJson: string
  slotMap?: Map<number, number>
}

const teamUndoStack = ref<TeamHistoryEntry[]>([])
const teamRedoStack = ref<TeamHistoryEntry[]>([])
let lastCommittedTeamJson = JSON.stringify(team.value)
let teamHistoryTimer: ReturnType<typeof setTimeout> | undefined

function recordTeamEdit(entry: TeamHistoryEntry) {
  teamUndoStack.value.push(entry)
  if (teamUndoStack.value.length > 50) teamUndoStack.value.shift()
  teamRedoStack.value = []
}

function commitPendingTeamEdit() {
  clearTimeout(teamHistoryTimer)
  teamHistoryTimer = undefined
  const currentJson = JSON.stringify(team.value)
  if (currentJson === lastCommittedTeamJson) return
  recordTeamEdit({ teamJson: lastCommittedTeamJson })
  lastCommittedTeamJson = currentJson
}

watch(
  team,
  () => {
    clearTimeout(teamHistoryTimer)
    if (JSON.stringify(team.value) !== lastCommittedTeamJson) {
      teamHistoryTimer = setTimeout(commitPendingTeamEdit, 180)
    }
  },
  { deep: true },
)

const enemyId = ref<string>('thought_exp_max')

const steps = ref<RotationStep[]>([])
const rotationEndTick = ref(0)
const rotationSettings = ref<RotationSettings>(rotationSettingsForObjective('repeatable'))
const canKillEnemy = computed(() => getFiniteEnemyHp(ENEMY_MAP.get(enemyId.value) ?? getDefaultEnemy()) !== undefined)
function setRotationObjective(objective: RotationObjective) {
  rotationSettings.value = rotationSettingsForObjective(objective === 'kill' && canKillEnemy.value ? 'kill' : 'repeatable')
}
function useLoadedSettings(settings?: RotationSettings) {
  if (settings && ['cycle', 'single', 'repeatable'].includes(settings.mode) && (!settings.stopAtKill || canKillEnemy.value)) {
    rotationSettings.value = JSON.parse(JSON.stringify(settings))
  } else setRotationObjective('repeatable')
}

const rotationObjective = computed<RotationObjective>({
  get: () => canKillEnemy.value && rotationSettings.value.stopAtKill ? 'kill' : 'repeatable',
  set: setRotationObjective,
})
watch(canKillEnemy, (canKill) => {
  if (!canKill && rotationSettings.value.stopAtKill) setRotationObjective('repeatable')
})
interface RotationUndoSnapshot {
  steps: RotationStep[]
  endTick: number
  settings: RotationSettings
  team?: TeamMemberBuild[]
  joint?: { expectedTeam: string; cursor: number; selected: string | null }
}
const undoStack = ref<RotationUndoSnapshot[]>([])
const redoStack = ref<RotationUndoSnapshot[]>([])
const cursorTick = ref<number>(0)
const selectedStepId = ref<string | null>(null)
let workspaceRankingInventory: OptimizerCandidate['rankingInventory']
let workspaceReady = false
const presetOrigin = shallowRef<PresetOrigin>()
const trial = shallowRef<{ title: string; driver: string; source: string } | null>(null)
const preferredDriver = computed(() => trial.value?.driver ?? presetOrigin.value?.driver)
let restoreDraft: (() => void) | undefined
const windowTicks = computed(() => rotationSettings.value.battleWindowTicks)
const fixedInput = computed<ReviewInput | null>(() => windowTicks.value ? {
  team: team.value, steps: steps.value, enemyId: enemyId.value, rotationSettings: rotationSettings.value,
  totalSeconds: windowTicks.value / 10,
} : null)
const jointUndo = computed(() => undoStack.value.at(-1)?.joint?.expectedTeam === JSON.stringify(team.value))
const jointRedo = computed(() => redoStack.value.at(-1)?.joint?.expectedTeam === JSON.stringify(team.value))

function availableSteps(steps: RotationStep[]): RotationStep[] {
  return steps.filter(({ actionId }) => ACTION_MAP.has(actionId))
}

function prepareLoadedSteps(imported: RotationStep[]) {
  const config = formulaConfig.value
  const visual = toVisualRotationSteps(mergeChargeSteps(availableSteps(imported)), config)
  return alignCoaxialSwitches(visual, config, initialForegroundSlot.value)
}

function persistWorkspace() {
  if (!workspaceReady || trial.value) return
  try {
    localStorage.setItem(workspaceStorageKey, JSON.stringify({
      planId: activePlanId.value, preset: presetOrigin.value, title: planTitle.value, note: planNote.value, enemyId: enemyId.value,
      team: team.value, steps: steps.value, endTick: rotationEndTick.value, rotationSettings: rotationSettings.value, cursor: cursorTick.value, selected: selectedStepId.value,
      previewNames: team.value.flatMap(({ characterId }) => {
        const character = CHARACTER_MAP.get(characterId ?? '')
        return character ? [character.name] : []
      }),
      rankingInventory: workspaceRankingInventory,
    }))
  } catch {
    // The workspace remains available for the current session.
  }
}
watch([activePlanId, planTitle, planNote, enemyId, team, steps, rotationEndTick, rotationSettings, cursorTick, selectedStepId],
  persistWorkspace, { deep: true, flush: 'post' })

function restoreWorkspace() {
  try {
    const saved = JSON.parse(localStorage.getItem(workspaceStorageKey) ?? 'null')
    if (!saved || !Array.isArray(saved.team) || !Array.isArray(saved.steps) || !ENEMY_MAP.has(saved.enemyId)) return
    presetOrigin.value = saved.preset
    const rankingInventory = saved.rankingInventory
    if (typeof rankingInventory?.boxId === 'string') {
      workspaceRankingInventory = { boxId: rankingInventory.boxId }
    }
    activePlanId.value = savedPlans.value.some(({ id }) => id === saved.planId) ? saved.planId : null
    planTitle.value = typeof saved.title === 'string' ? saved.title : ''
    planNote.value = typeof saved.note === 'string' ? saved.note : ''
    enemyId.value = saved.enemyId
    team.value = saved.team.map(clearUnsupportedRevelation)
    lastCommittedTeamJson = JSON.stringify(team.value)
    const aligned = saved.preset || saved.rotationSettings?.battleWindowTicks ? { steps: saved.steps, delay: 0 } : prepareLoadedSteps(saved.steps)
    steps.value = aligned.steps
    useLoadedSettings(saved.rotationSettings)
    rotationEndTick.value = Number.isFinite(saved.endTick) && saved.endTick > 0 ? saved.endTick + aligned.delay : 0
    selectedStepId.value = steps.value.find(({ id }) => id === saved.selected)?.id ?? steps.value[0]?.id ?? null
    const cursorWasAtSelection = saved.steps.find((step: RotationStep) => step.id === saved.selected)?.startTick === saved.cursor
    cursorTick.value = cursorWasAtSelection ? steps.value.find(({ id }) => id === saved.selected)?.startTick ?? 0
      : Number.isFinite(saved.cursor) ? Math.max(0, saved.cursor) : 0
  } catch {
    // A fresh workspace starts with no rotation.
  }
}

interface ComparisonSnapshot {
  savedAt: number
  statistics: RotationStatistics
}

const comparisonStorageKey = 'sp-lab-rotation-comparison-v1'
const baselineSnapshot = ref<ComparisonSnapshot | null>(null)
try {
  const saved = JSON.parse(localStorage.getItem(comparisonStorageKey) ?? 'null') as ComparisonSnapshot | null
  if (saved && Number.isFinite(saved.savedAt) && Array.isArray(saved.statistics?.members)) {
    baselineSnapshot.value = saved
  }
} catch {
  // The comparison can still be used in memory.
}
const ignoreStunWindowForEfficiency = ref(true)

// Strategy state
const strategyResults = ref<ReturnType<typeof import('../../../../packages/engine/src/optimizer').optimizeTimeline> | null>(null)
const strategyRunning = ref<boolean>(false)
let strategyVersion = 0
watch([team, steps, rotationEndTick, formulaConfig, enemyId, rotationObjective, rotationSettings], () => {
  strategyResults.value = null
  strategyVersion += 1
}, { deep: true, flush: 'sync' })

// Local Player Box & Optimizer state
const savedPlans = ref<SavedRotationPlan[]>([])
const optimizerProgress = ref<OptimizerProgress | null>(null)
const optimizerError = ref('')
const optimizerResult = ref<OptimizerResult | null>(null)
const optimizerStandings = shallowRef<OptimizerStandings | null>(null)
let simulationVersion = 0
watch([enemyId, rotationObjective, formulaConfig, activeBox, optimizerOptions], () => {
  optimizerResult.value = null
  optimizerStandings.value = null
  optimizerError.value = ''
  simulationVersion += 1
}, { deep: true, flush: 'sync' })

function endTrial(destination?: NavPage) {
  if (!trial.value || !restoreDraft) return
  workspaceVersion++
  restoreDraft()
  restoreDraft = undefined
  trial.value = null
  if (destination) activePage.value = destination
}

// Never persist an ephemeral trial over the player's draft, even when navigating via the main tabs.
watch(activePage, page => {
  if (trial.value && page !== 'build' && page !== 'timeline' && page!=='growth' && page!=='support') endTrial()
}, { flush: 'sync' })

const initialized = ref(false)

export function useLabStore() {
  const enemy = computed(() => ENEMY_MAP.get(enemyId.value) ?? getDefaultEnemy())

  const teamStats = computed(() => computeTeamStats(team.value, enemy.value, { withStatSources: true }))

  const timelineResult = computed<TimelineResult>(() =>
    replayRotation(team.value, steps.value, enemy.value,
      activePage.value === 'timeline' ? { ...formulaConfig.value, captureActionDetails: true } : formulaConfig.value,
      rotationEndTick.value, rotationSettings.value),
  )
  const rotationStatistics = computed(() => {
    const timeline = timelineResult.value
    const efficiencies = analyzeRotationUltimateEfficiency(team.value, steps.value, enemy.value,
      formulaConfig.value, rotationEndTick.value, rotationSettings.value, timeline)
    return summarizeRotation(team.value, timeline, efficiencies)
  })

  function setComparisonSnapshot(snapshot: ComparisonSnapshot | null) {
    baselineSnapshot.value = snapshot
    try {
      if (snapshot) localStorage.setItem(comparisonStorageKey, JSON.stringify(snapshot))
      else localStorage.removeItem(comparisonStorageKey)
    } catch {
      // The current in-memory snapshot remains available.
    }
  }

  function saveComparisonSnapshot() {
    setComparisonSnapshot({ savedAt: Date.now(), statistics: rotationStatistics.value })
  }

  function clearComparisonSnapshot() {
    setComparisonSnapshot(null)
  }

  const cursorHud = computed(() => getHudStateAtTick(timelineResult.value,
    calculationTickFromVisual(cursorTick.value, timelineResult.value.timeStopIntervals), cursorTick.value))

  const activeDetectiveId = computed(() => (detectiveGender.value === 'male' ? '1002' : '1001'))
  const visibleCharacters = computed(() => CHARACTERS.filter((c) => c.id !== hiddenDetectiveId.value))

  function remapDetectiveActionId(actionId: string, oldCharId: string, newCharId: string): string {
    const segment = CHARGE_SEGMENT_MAP.get(actionId)
    const oldAct = segment?.source ?? ACTION_MAP.get(actionId)
    if (!oldAct || oldAct.characterId !== oldCharId) return actionId
    const targetActs = ACTIONS_BY_CHAR.get(newCharId) ?? []
    const matched =
      targetActs.find((a) => a.skillType === oldAct.skillType && a.name === oldAct.name) ??
      targetActs.find((a) => a.skillType === oldAct.skillType && a.shortName === oldAct.shortName) ??
      targetActs.find((a) => a.skillType === oldAct.skillType)
    if (!matched) return actionId
    return segment ? CHARGE_SEGMENTS_BY_ACTION.get(matched.id)?.[segment.index]?.action.id ?? actionId : matched.id
  }

  async function setDetectiveGender(next: 'female' | 'male') {
    const oldId = next === 'male' ? '1001' : '1002'
    const newId = next === 'male' ? '1002' : '1001'
    detectiveGender.value = next
    try {
      localStorage.setItem('sp-lab-detective-gender', next)
    } catch {
      // ignore
    }
    // Migrate current team
    for (const m of team.value) {
      if (m.characterId === oldId) {
        m.characterId = newId
      }
    }
    // Migrate current rotation steps
    if (steps.value.some((s) => ACTION_MAP.get(s.actionId)?.characterId === oldId)) {
      steps.value = steps.value.map((s) => ({
        ...s,
        actionId: remapDetectiveActionId(s.actionId, oldId, newId),
      }))
    }
    await initializePlayerBoxes()
    await migrateBoxesDetective(oldId, newId)
    // Migrate optimizer locked/banned lists
    optimizerOptions.lockedCharacterIds = optimizerOptions.lockedCharacterIds.map((id) =>
      id === oldId ? newId : id,
    )
    optimizerOptions.bannedCharacterIds = optimizerOptions.bannedCharacterIds.map((id) =>
      id === oldId ? newId : id,
    )
  }

  // Detached references stay private to this tab, just like the pre-trial draft.
  function suspendTrial(){
    const t=team.value,s=steps.value,r=rotationSettings.value,end=rotationEndTick.value,u=undoStack.value,d=redoStack.value,
      bu=teamUndoStack.value,br=teamRedoStack.value,c=cursorTick.value,a=selectedStepId.value,title=planTitle.value,note=planNote.value,
      enemy=enemyId.value,f=formulaConfig.value,origin=presetOrigin.value
    return ()=>{
      workspaceVersion++
      settleTeam(t);steps.value=s;rotationSettings.value=r;rotationEndTick.value=end
      cursorTick.value=c;selectedStepId.value=a;planTitle.value=title;planNote.value=note
      enemyId.value=enemy;formulaConfig.value=f;presetOrigin.value=origin
      undoStack.value=u;redoStack.value=d;teamUndoStack.value=bu;teamRedoStack.value=br
    }
  }
  function openTrial(input: ReviewInput, info: NonNullable<typeof trial.value>, destination: 'build' | 'timeline') {
    const config = createDefaultFormulaConfig()
    const checked = reviewRotation(input, config)
    if (!input.rotationSettings.battleWindowTicks) {
      inspectReference(input, input.team.findIndex(m => m.characterId === info.driver))
    }
    if (!checked.summary) throw new Error(checked.issue?.message ?? '排轴校验失败')
    endTrial()
    commitPendingTeamEdit()
    persistWorkspace()
    const draft = {
      preset: presetOrigin.value, title: planTitle.value, note: planNote.value, plan: activePlanId.value, enemy: enemyId.value,
      team: team.value, steps: steps.value, settings: rotationSettings.value, end: rotationEndTick.value,
      cursor: cursorTick.value, selected: selectedStepId.value, clipboard: clipboardSteps.value, config: formulaConfig.value,
      undo: undoStack.value, redo: redoStack.value, builds: teamUndoStack.value, loadouts: teamRedoStack.value,
      inventory: workspaceRankingInventory, strategy: strategyResults.value,
      optimization: optimizerResult.value, standings: optimizerStandings.value, error: optimizerError.value,
      box: JSON.stringify(activeBox.value), options: JSON.stringify(optimizerOptions),
    }
    restoreDraft = () => {
      presetOrigin.value = draft.preset
      planTitle.value = draft.title
      planNote.value = draft.note
      activePlanId.value = draft.plan
      enemyId.value = draft.enemy
      settleTeam(draft.team)
      steps.value = draft.steps
      rotationSettings.value = draft.settings
      rotationEndTick.value = draft.end
      cursorTick.value = draft.cursor
      selectedStepId.value = draft.selected
      clipboardSteps.value = draft.clipboard
      formulaConfig.value = draft.config
      undoStack.value = draft.undo
      redoStack.value = draft.redo
      teamUndoStack.value = draft.builds
      teamRedoStack.value = draft.loadouts
      workspaceRankingInventory = draft.inventory
      strategyResults.value = draft.strategy
      if (JSON.stringify(activeBox.value) === draft.box && JSON.stringify(optimizerOptions) === draft.options) {
        optimizerResult.value = draft.optimization
        optimizerStandings.value = draft.standings
        optimizerError.value = draft.error
      }
    }
    const copy = JSON.parse(JSON.stringify(input)) as ReviewInput
    // A share code preserves the formation. The first slot need not be the driver.
    const { field } = measureInputs(checked.timeline)
    const driver = copy.team[field.indexOf(Math.max(...field))]?.characterId
    presetOrigin.value = undefined
    trial.value = { ...info, driver: info.driver || driver || '' }
    workspaceVersion++
    activePlanId.value = null
    workspaceRankingInventory = undefined
    planTitle.value = info.title
    planNote.value = ''
    enemyId.value = copy.enemyId
    formulaConfig.value = config
    settleTeam(copy.team)
    steps.value = copy.steps
    rotationSettings.value = copy.rotationSettings
    rotationEndTick.value = checked.end
    cursorTick.value = 0
    selectedStepId.value = steps.value[0]?.id ?? null
    undoStack.value = []
    redoStack.value = []
    teamUndoStack.value = []
    teamRedoStack.value = []
    clipboardSteps.value = []
    activePage.value = destination
  }

  function changeWindow(ticks: number | undefined) {
    const settings = ticks === undefined ? rotationSettingsForObjective('repeatable') :
      fixedWindow(ticks, rotationSettings.value.startResources)
    pushUndo()
    rotationSettings.value = settings
    rotationEndTick.value = ticks ? visualEndTickForBattleDuration(steps.value, formulaConfig.value, ticks, true) : 0
  }

  function snapshotRotation(includeTeam = false): RotationUndoSnapshot {
    return {
      steps: JSON.parse(JSON.stringify(steps.value)) as RotationStep[],
      endTick: rotationEndTick.value,
      settings: JSON.parse(JSON.stringify(rotationSettings.value)) as RotationSettings,
      ...(includeTeam && { team: JSON.parse(JSON.stringify(team.value)) as TeamMemberBuild[] }),
    }
  }

  function pushUndo(includeTeam = false) {
    undoStack.value.push(snapshotRotation(includeTeam))
    if (undoStack.value.length > 40) undoStack.value.shift()
    redoStack.value = []
  }

  /** One entry on the existing rotation stack protects both sides of a joint edit. */
  function jointMarker() {
    return { expectedTeam: JSON.stringify(team.value), cursor: cursorTick.value, selected: selectedStepId.value }
  }

  function settleTeam(next: TeamMemberBuild[]) {
    clearTimeout(teamHistoryTimer)
    teamHistoryTimer = undefined
    team.value = next
    lastCommittedTeamJson = JSON.stringify(next)
  }

  function applyWindowPlan(input: ReviewInput, expectedDamage: number) {
    const result = reviewRotation(input, formulaConfig.value)
    if (!input.rotationSettings.battleWindowTicks || input.enemyId !== enemyId.value ||
        !result.summary || result.summary.totalDamage !== expectedDamage) {
      throw new Error(result.issue?.message ?? '复算结果已过期，请重新对比')
    }
    commitPendingTeamEdit()
    const previous = jointMarker()
    const next = JSON.parse(JSON.stringify(input)) as ReviewInput
    pushUndo(true)
    workspaceVersion++
    settleTeam(next.team)
    steps.value = next.steps
    rotationSettings.value = next.rotationSettings
    rotationEndTick.value = result.end
    cursorTick.value = Math.min(cursorTick.value,result.end)
    const same=steps.value.find(s=>s.id===selectedStepId.value)
    const near=steps.value.reduce<typeof same>((best,s)=>!best||Math.abs(s.startTick-cursorTick.value)<Math.abs(best.startTick-cursorTick.value)?s:best,undefined)
    selectedStepId.value=(same??near)?.id??null
    teamRedoStack.value = []
    undoStack.value.at(-1)!.joint = { ...previous, expectedTeam: lastCommittedTeamJson }
  }

  function exchangeRotation(prev: RotationUndoSnapshot, destination: RotationUndoSnapshot[]) {
    const counter = snapshotRotation(Boolean(prev.team))
    if (prev.joint && prev.team) {
      counter.joint = { ...jointMarker(), expectedTeam: JSON.stringify(prev.team) }
      settleTeam(prev.team)
      selectedStepId.value = prev.joint.selected
      cursorTick.value = prev.joint.cursor
    } else if (prev.team) team.value = prev.team
    destination.push(counter)
    steps.value = prev.steps
    rotationEndTick.value = prev.endTick
    rotationSettings.value = prev.settings
  }

  function undo() {
    if (undoStack.value.at(-1)?.joint && !jointUndo.value) { undoTeam(); return }
    const prev = undoStack.value.pop()
    if (prev) exchangeRotation(prev, redoStack.value)
  }

  function redo() {
    if (redoStack.value.at(-1)?.joint && !jointRedo.value) return
    const next = redoStack.value.pop()
    if (next) exchangeRotation(next, undoStack.value)
  }

  function remapRotationSlots(slotMap: Map<number, number>) {
    const remap = (entries: RotationStep[]) => entries.map((step) => {
      const slot = slotMap.get(step.slot)
      return slot === undefined || slot === step.slot ? step : { ...step, slot }
    })
    steps.value = remap(steps.value)
    clipboardSteps.value = remap(clipboardSteps.value)
    // Each team snapshot marks the boundary of the current lineup's timeline history.
    for (const history of [undoStack.value, redoStack.value]) {
      for (let index = history.length - 1; index >= 0; index--) {
        const snapshot = history[index]
        if (snapshot.team) break
        snapshot.steps = remap(snapshot.steps)
      }
    }
  }

  function reorderTeamMember(fromSlot: number, toSlot: number): boolean {
    const ordered = [...team.value]
    const from = ordered.findIndex(({ slot }) => slot === fromSlot)
    const to = ordered.findIndex(({ slot }) => slot === toSlot)
    if (from < 0 || to < 0 || from === to) return false
    commitPendingTeamEdit()
    const [member] = ordered.splice(from, 1)
    ordered.splice(to, 0, member)
    const slotMap = new Map(ordered.map(({ slot }, index) => [slot, index]))
    recordTeamEdit({ teamJson: lastCommittedTeamJson, slotMap: invertSlotMap(slotMap) })
    team.value = ordered.map((build, slot) => ({ ...build, slot }))
    lastCommittedTeamJson = JSON.stringify(team.value)
    remapRotationSlots(slotMap)
    return true
  }

  function invertSlotMap(slotMap: Map<number, number>) {
    return new Map(Array.from(slotMap, ([from, to]) => [to, from]))
  }

  function restoreTeamEdit(entry: TeamHistoryEntry, destination: TeamHistoryEntry[]) {
    destination.push({
      teamJson: lastCommittedTeamJson,
      slotMap: entry.slotMap && invertSlotMap(entry.slotMap),
    })
    team.value = JSON.parse(entry.teamJson)
    lastCommittedTeamJson = entry.teamJson
    if (entry.slotMap) remapRotationSlots(entry.slotMap)
  }

  function undoTeam(): boolean {
    commitPendingTeamEdit()
    if (jointUndo.value) { undo(); return true }
    const entry = teamUndoStack.value.pop()
    if (!entry) return false
    restoreTeamEdit(entry, teamRedoStack.value)
    return true
  }

  function redoTeam(): boolean {
    commitPendingTeamEdit()
    if (jointRedo.value) { redo(); return true }
    const entry = teamRedoStack.value.pop()
    if (!entry) return false
    restoreTeamEdit(entry, teamUndoStack.value)
    return true
  }

  function insertActionAtCursor(slot: number, actionId: string, afterUltimateId?: string) {
    const act = ACTION_MAP.get(actionId)
    if (!act) return
    pushUndo()
    const id = `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const cursor = cursorTick.value
    let existing = steps.value
    if (act.gunaPractice || act.id === '1505_15051051_BasicAttack') {
      const previous = [...existing].sort((a, b) => b.startTick - a.startTick).find((step) => step.startTick < cursor)
      const window = previous && ACTION_MAP.get(previous.actionId)?.gunaPracticeWindow
      const releaseRoll = act.id === '1505_15051051_BasicAttack' && previous?.actionId === '1505_15051041_BasicAttack'
      if (previous?.slot === slot && (window || releaseRoll)) {
        const offset = cursor - previous.startTick
        const span = buildVisualTimeline(existing, formulaConfig.value).spans.get(previous.id)
        const canShorten = releaseRoll || (act.gunaPractice && window && offset >= window.startTick && offset < window.endTick)
        if (canShorten && span && cursor < span.endTick) {
          existing = existing.map((step) => step.id === previous.id ? { ...step, durationTicksOverride: offset } : step)
        }
      }
    }
    const insertionPrefix = afterUltimateId
      ? existing.filter((step) => step.id === afterUltimateId || step.startTick < cursor)
      : existing
    const startTick = prepareInsertionTick(insertionPrefix, formulaConfig.value, slot, cursor, actionId, initialForegroundSlot.value)
    const inserted = { id, slot, actionId, startTick, timeBasis: 'display' as const }
    const normalized = normalizeRotationSteps(
      afterUltimateId
        ? [...insertionPrefix, inserted, ...existing.filter((step) => !insertionPrefix.includes(step))]
        : [...existing, inserted],
      formulaConfig.value,
      [id],
      initialForegroundSlot.value,
      Boolean(afterUltimateId),
    )
    steps.value = normalized
    selectedStepId.value = id
    cursorTick.value = buildVisualTimeline(normalized, formulaConfig.value).spans.get(id)?.endTick ?? startTick
  }

  function insertComboAtCursor(slot: number, actionIds: string[]) {
    if (!actionIds.length) return
    pushUndo()
    let tick = prepareInsertionTick(steps.value, formulaConfig.value, slot, cursorTick.value, actionIds[0], initialForegroundSlot.value)
    const added: RotationStep[] = []
    for (const [index, actionId] of actionIds.entries()) {
      const act = ACTION_MAP.get(actionId)
      if (!act) continue
      const dur = getComboActionDurationTicks(act, formulaConfig.value, ACTION_MAP.get(actionIds[index + 1]))
      const id = `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
      added.push({ id, slot, actionId, startTick: tick, timeBasis: 'display' })
      tick += dur
    }
    const addedIds = added.map((a) => a.id)
    const normalized = normalizeRotationSteps([...steps.value, ...added], formulaConfig.value, addedIds, initialForegroundSlot.value)
    steps.value = normalized
    if (added.length) {
      selectedStepId.value = added[added.length - 1].id
      cursorTick.value = buildVisualTimeline(normalized, formulaConfig.value).spans.get(selectedStepId.value)?.endTick ?? tick
    }
  }

  function applyEditedSteps(nextSteps: RotationStep[], endShift = 0) {
    if (windowTicks.value) {
      rotationEndTick.value = visualEndTickForBattleDuration(nextSteps, formulaConfig.value, windowTicks.value, true)
    } else if (rotationEndTick.value > 0) {
      const visualEnd = (rows: RotationStep[]) => {
        const { spans } = buildVisualTimeline(rows, formulaConfig.value, initialForegroundSlot.value)
        let end = 0
        for (const span of spans.values()) end = Math.max(end, span.endTick)
        return end
      }
      // A shorter action tail invalidates the previous search or import's replay boundary.
      // The simulator will still include any necessary recovery for the edited rotation.
      rotationEndTick.value = !nextSteps.length || visualEnd(nextSteps) < visualEnd(steps.value)
        ? 0 : rotationEndTick.value + endShift
    }
    steps.value = nextSteps
  }

  function manualSwitchWarning(slot: number, tick: number): string | undefined {
    if (!Number.isSafeInteger(tick) || tick < 0) return '切人时点无效'
    if (windowTicks.value && tick >= visualEndTickForBattleDuration(steps.value, formulaConfig.value, windowTicks.value, true)) {
      return '切人时点超出战斗窗口'
    }
    if (!team.value[slot]?.characterId) return '该位置没有角色'
    if (steps.value.some((step) => step.startTick === tick && step.slot !== slot)) {
      return '该刻度已有其他角色的输入'
    }
    const marker: RotationStep = { id: 'manual_switch_preview', slot, actionId: SWITCH_CHARACTER_ACTION_ID,
      startTick: tick, timeBasis: 'display' }
    const before = steps.value.filter((step) => step.startTick < tick)
    const sim = simulateTimeline(team.value, [...before, marker], enemy.value,
      configForRotation(formulaConfig.value, rotationSettings.value))
    return sim.events.at(-1)?.warnings[0]
  }

  function insertManualSwitch(slot: number, tick: number) {
    if (manualSwitchWarning(slot, tick) || steps.value.some((step) =>
      step.slot === slot && step.startTick === tick && step.actionId === SWITCH_CHARACTER_ACTION_ID)) return
    pushUndo()
    const marker: RotationStep = { id: `switch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, slot, actionId: SWITCH_CHARACTER_ACTION_ID,
      startTick: tick, timeBasis: 'display' }
    const insertion = steps.value.findIndex((step) => step.startTick >= tick)
    const next = [...steps.value]
    next.splice(insertion < 0 ? next.length : insertion, 0, marker)
    const aligned = alignCoaxialSwitches(next, formulaConfig.value, initialForegroundSlot.value)
    applyEditedSteps(aligned.steps, aligned.delay)
    cursorTick.value = tick
  }

  function deleteSteps(stepIds: readonly string[]) {
    if (!stepIds.length) return
    const removed = new Set(stepIds)
    pushUndo()
    const aligned = alignCoaxialSwitches(steps.value.filter((s) => !removed.has(s.id)), formulaConfig.value, initialForegroundSlot.value)
    applyEditedSteps(aligned.steps, aligned.delay)
    if (selectedStepId.value !== null && removed.has(selectedStepId.value)) selectedStepId.value = steps.value[0]?.id ?? null
  }

  function updateStep(stepId: string, patch: Partial<RotationStep>) {
    pushUndo()
    applyEditedSteps(normalizeRotationSteps(
      steps.value.map((s) => (s.id === stepId ? { ...s, ...patch } : s)),
      formulaConfig.value,
      [stepId],
      initialForegroundSlot.value,
    ))
  }

  function previewStepMove(stepIds: readonly string[], delta: number): RotationStep[] | undefined {
    const selected = new Set(stepIds)
    const moving = steps.value.filter((step) => selected.has(step.id))
    if (!moving.length) return
    const shift = Math.max(Math.round(delta), -Math.min(...moving.map(({ startTick }) => startTick)))
    if (shift === 0) return steps.value
    const translated = steps.value.map((step) => selected.has(step.id) ? { ...step, startTick: step.startTick + shift } : step)
    return normalizeRotationSteps(translated, formulaConfig.value, [...stepIds], initialForegroundSlot.value, moving.length > 1)
  }

  function moveSelectedSteps(stepIds: readonly string[], delta: number, anchorId = stepIds[0]): boolean {
    const moved = previewStepMove(stepIds, delta)
    if (!moved) return false
    if (moved === steps.value) return true
    pushUndo()
    applyEditedSteps(moved)
    cursorTick.value = moved.find(({ id }) => id === anchorId)?.startTick ?? cursorTick.value
    return true
  }

  function copySteps(stepIds: readonly string[]): boolean {
    const selected = new Set(stepIds)
    const found = steps.value.filter((step) => selected.has(step.id)).sort((a, b) => a.startTick - b.startTick)
    if (!found.length) return false
    clipboardSteps.value = found.map((step) => ({ ...step }))
    return true
  }

  function pasteStepsAtCursor(): boolean {
    const [first] = clipboardSteps.value
    if (!first) return false
    pushUndo()
    const startTick = prepareInsertionTick(
      steps.value,
      formulaConfig.value,
      first.slot,
      cursorTick.value,
      first.actionId,
      initialForegroundSlot.value,
    )
    const prefix = `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const pasted = mergeChargeSteps(clipboardSteps.value).map((step, index): RotationStep => ({
      ...step, id: `${prefix}_${index}`, startTick: startTick + step.startTick - first.startTick, timeBasis: 'display',
    }))
    const normalized = normalizeRotationSteps([...steps.value, ...pasted], formulaConfig.value,
      pasted.map(({ id }) => id), initialForegroundSlot.value)
    const id = pasted.at(-1)!.id
    steps.value = normalized
    selectedStepId.value = id
    cursorTick.value = buildVisualTimeline(normalized, formulaConfig.value).spans.get(id)?.endTick ?? startTick
    return true
  }

  async function runLoadoutRankingForSlot(slot: number): Promise<CharacterLoadoutRankingResult | null> {
    const { id, mode, availableSuitIds, exactGears, motives, revelations, revelationResearchLevel } = activeBox.value
    const inventory = workspaceRankingInventory?.boxId === id ? workspaceRankingInventory : undefined
    const request = {
      team: team.value,
      slot,
      steps: steps.value,
      endTick: rotationEndTick.value,
      rotationSettings: rotationSettings.value,
      formulaConfig: formulaConfig.value,
      ownedMotives: motives,
      ownedRevelations: revelations,
      warehouseResearchLevel: inventory ? revelationResearchLevel ?? null : undefined,
      suitInventory: { mode, availableSuitIds, exactGears },
    }
    return callWorker<CharacterLoadoutRankingResult | null>(
      'rank_loadout',
      { ...request, enemyId: enemyId.value },
      () => rankLoadoutForSlot({ ...request, enemy: enemy.value }),
    )
  }

  function importPlazaRotation(item: Pick<PlazaRotationItem, 'rotationSettings'|'team'|'enemyId'|'steps'|'title'|'description'|'presetDriver'|'totalSeconds'>, goTo: NavPage = 'timeline') {
    if (publicTeamsEnabled && item.rotationSettings && (item.rotationSettings.battleWindowTicks ||
      item.presetDriver && item.rotationSettings.mode === 'repeatable') && (goTo === 'build' || goTo === 'timeline')) {
      const { team, steps, enemyId, rotationSettings, totalSeconds } = item
      return openTrial({ team, steps, enemyId, rotationSettings, totalSeconds },
        { title: item.title, source: '分享码', driver: item.presetDriver ?? '' }, goTo)
    }
    endTrial()
    presetOrigin.value = undefined
    const exact = item.rotationSettings?.battleWindowTicks
    const wantDet = activeDetectiveId.value
    const otherDet = hiddenDetectiveId.value
    workspaceVersion += 1
    workspaceRankingInventory = undefined
    activePlanId.value = null
    planTitle.value = item.title
    planNote.value = item.description
    enemyId.value = item.enemyId
    const importedTeam: TeamMemberBuild[] = JSON.parse(JSON.stringify(item.team))
    for (const m of importedTeam) {
      if (!exact && m.characterId === otherDet) m.characterId = wantDet
    }
    team.value = importedTeam.map(clearUnsupportedRevelation)
    pushUndo()
    useLoadedSettings(item.rotationSettings)
    const importedSteps: RotationStep[] = JSON.parse(JSON.stringify(item.steps))
    const aligned = exact ? { steps: importedSteps, delay: 0 } : prepareLoadedSteps(importedSteps.map((s) => ({
      ...s,
      actionId: remapDetectiveActionId(s.actionId, otherDet, wantDet),
    })))
    steps.value = aligned.steps
    rotationEndTick.value = visualEndTickForBattleDuration(steps.value, formulaConfig.value, Math.round(item.totalSeconds * 10)) + aligned.delay
    cursorTick.value = 0
    selectedStepId.value = steps.value[0]?.id ?? null
    activePage.value = goTo
  }

  function compactSteps(): boolean {
    const result = moveSelectedStepEarlier(steps.value, formulaConfig.value, selectedStepId.value, initialForegroundSlot.value)
    if (!result) return false
    pushUndo()
    const selected = steps.value.find((step) => step.id === selectedStepId.value)!
    applyEditedSteps(result.steps, rotationEndTick.value >= selected.startTick ? result.endShift : 0)
    cursorTick.value = result.startTick
    return true
  }

  function clearSteps() {
    pushUndo()
    steps.value = []
    rotationEndTick.value = 0
    cursorTick.value = 0
    selectedStepId.value = null
  }

  async function runCatalystOptimizer(): Promise<CatalystRecommendation | null> {
    const request: CatalystOptimizationRequest = JSON.parse(JSON.stringify({
      team: team.value, steps: steps.value, enemy: enemy.value,
      formulaConfig: formulaConfig.value, endTick: rotationEndTick.value, rotationSettings: rotationSettings.value,
    }))
    const version = workspaceVersion
    const result = await callWorker<CatalystRecommendation>('optimize_catalysts', request, async () => {
      const { optimizeTeamCatalysts } = await import('../../../../packages/engine/src/catalystOptimizer')
      return optimizeTeamCatalysts(request)
    })
    if (workspaceVersion !== version || JSON.stringify(request) !== JSON.stringify({
      team: team.value, steps: steps.value, enemy: enemy.value,
      formulaConfig: formulaConfig.value, endTick: rotationEndTick.value, rotationSettings: rotationSettings.value,
    })) return null
    team.value = team.value.map((member, index) => ({ ...member, catalystIds: result.idsByMember[index] }))
    return result
  }

  function openStrategySettings() {
    strategyResults.value = null
    strategyVersion++
    strategyModalOpen.value = true
  }

  async function runAllStrategies(
    preferredPolicy: RotationSearchPolicy, holdResourcesForStun: boolean, allowComboResumes: boolean, searchMode: RotationSearchMode,
  ) {
    if (strategyRunning.value) return
    strategyRunning.value = true
    strategyResults.value = null
    const version = strategyVersion
    const request: TimelineOptimizationRequest = {
      team: team.value, enemy: enemy.value, formulaConfig: formulaConfig.value,
      objective: rotationObjective.value, steps: steps.value, endTick: rotationEndTick.value,
      preferredPolicy, holdResourcesForStun, allowComboResumes, searchMode,
      loadoutInventory: {
        box: activeBox.value,
        enforceUniqueGear: false,
        disallowDuplicateMotives: optimizerOptions.disallowDuplicateMotives,
      },
    }
    try {
      const res = await callWorker<ReturnType<typeof import('../../../../packages/engine/src/optimizer').optimizeTimeline>>(
        'evaluate_strategies',
        request,
        async () => {
          const { optimizeTimeline } = await import('../../../../packages/engine/src/optimizer')
          return optimizeTimeline(request)
        },
      )
      if (version === strategyVersion) strategyResults.value = res
    } finally {
      strategyRunning.value = false
    }
  }

  function applyStrategyToManualTimeline(sim: RotationImprovementCandidate, destination: 'build' | 'timeline' = 'timeline') {
    if (!strategyResults.value?.candidates.includes(sim)) return
    pushUndo(Boolean(sim.team))
    if (sim.team) {
      const builds: TeamMemberBuild[] = JSON.parse(JSON.stringify(sim.team))
      team.value = builds.map(clearUnsupportedRevelation)
    }
    const aligned = sim.rotationSettings?.battleWindowTicks ? { steps: sim.steps, delay: 0 } : prepareLoadedSteps(sim.steps)
    steps.value = aligned.steps
    useLoadedSettings(sim.rotationSettings)
    rotationEndTick.value = visualEndTickForBattleDuration(steps.value, formulaConfig.value, sim.timeline.totalTicks) + aligned.delay
    cursorTick.value = 0
    selectedStepId.value = steps.value[0]?.id ?? null
    strategyModalOpen.value = false
    activePage.value = destination
  }

  async function runBoxOptimizer(searchScope: NonNullable<OptimizerRequest['searchScope']> = 'templates') {
    if (optimizerRunning.value || (searchScope === 'other' && !optimizerResult.value?.canSearchMore)) return
    optimizerRunning.value = true
    optimizerResult.value = null
    optimizerStandings.value = null
    optimizerError.value = ''
    optimizerProgress.value = null
    const version = simulationVersion
    const updateProgress = (progress: OptimizerProgress) => {
      optimizerProgress.value = progress
    }
    const updateStandings = (standings: OptimizerStandings) => {
      if (version === simulationVersion) optimizerStandings.value = standings
    }
    try {
      const req: OptimizerRequest = {
        box: activeBox.value,
        enemyId: enemyId.value,
        lockedCharacterIds: optimizerOptions.lockedCharacterIds,
        bannedCharacterIds: optimizerOptions.bannedCharacterIds,
        duration: rotationObjective.value,
        enforceUniqueGear: false,
        disallowDuplicateMotives: optimizerOptions.disallowDuplicateMotives,
        twoTeams: optimizerOptions.twoTeams,
        requireSurvivalSlot: optimizerOptions.requireSurvivalSlot,
        searchScope,
        rotationPolicy: optimizerOptions.rotationPolicy,
        searchMode: optimizerOptions.searchMode,
        holdResourcesForStun: optimizerOptions.holdResourcesForStun,
        allowComboResumes: optimizerOptions.allowComboResumes,
        topK: optimizerOptions.topK,
        formulaConfig: formulaConfig.value,
      }
      const result = await callWorker<OptimizerResult>('optimize_box', req,
        async () => {
          const { optimizeFromPlayerBox } = await import('../../../../packages/engine/src/optimizer')
          return optimizeFromPlayerBox(req, updateProgress, updateStandings)
        },
        { onProgress: updateProgress, onStandings: updateStandings })
      if (version === simulationVersion) {
        optimizerResult.value = result
        optimizerStandings.value = null
      }
    } catch {
      if (version === simulationVersion) optimizerError.value = '寻优计算中断，请重新开始寻优。'
    } finally {
      optimizerProgress.value = null
      optimizerRunning.value = false
    }
  }

  function loadCandidateIntoWorkspace(
    cand: OptimizerCandidate, goTo: 'build' | 'timeline' = 'timeline', replacement?: OptimizerIdleReplacement,
  ) {
    workspaceVersion += 1
    endTrial()
    presetOrigin.value = undefined
    workspaceRankingInventory = cand.rankingInventory
    activePlanId.value = null
    const roster = replacement
      ? cand.team.map((member) => member.slot === replacement.member.slot ? replacement.member : member)
      : cand.team
    planTitle.value = roster.map(({ characterId }) => CHARACTER_MAP.get(characterId ?? '')?.name ?? '-').join(' / ')
    planNote.value = ''
    team.value = JSON.parse(JSON.stringify(roster.map(clearUnsupportedRevelation)))
    pushUndo()
    const aligned = cand.rotationSettings?.battleWindowTicks ? { steps: replacement?.steps ?? cand.steps, delay: 0 } : prepareLoadedSteps(replacement?.steps ?? cand.steps)
    steps.value = aligned.steps
    useLoadedSettings(cand.rotationSettings)
    rotationEndTick.value = visualEndTickForBattleDuration(steps.value, formulaConfig.value,
      replacement?.totalTicks ?? cand.timeline.totalTicks) + aligned.delay
    cursorTick.value = 0
    selectedStepId.value = steps.value[0]?.id ?? null
    activePage.value = goTo
  }

  function snapshotWorkspace(title: string, note: string): SavedRotationPlan {
    const newId = () => {
      const suffix = crypto.getRandomValues(new Uint32Array(2)).join('-')
      return `plan_${Date.now()}_${suffix}`
    }
    return {
      id: activePlanId.value || newId(),
      title: title.trim() || '未命名排轴方案',
      note: note.trim(),
      preset: presetOrigin.value && { ...presetOrigin.value },
      enemyId: enemyId.value,
      team: JSON.parse(JSON.stringify(team.value)),
      steps: JSON.parse(JSON.stringify(steps.value)),
      endTick: rotationEndTick.value,
      dps: timelineResult.value.dps,
      totalDamage: timelineResult.value.totalDamage,
      rotationSettings: JSON.parse(JSON.stringify(rotationSettings.value)),
      updatedAt: new Date().toISOString(),
    }
  }

  async function saveCurrentPlan(title: string, note = '', asCopy = false) {
    const version = workspaceVersion
    const plan = snapshotWorkspace(title, note)
    if (asCopy || trial.value) plan.id = 'plan_' + Date.now() + '_' + crypto.getRandomValues(new Uint32Array(2)).join('-')
    await storage.savePlan(plan)
    savedPlans.value = await storage.loadPlans()
    if (workspaceVersion === version && !asCopy) {
      activePlanId.value = plan.id
      if (planTitle.value === title) planTitle.value = plan.title
      if (planNote.value.trim() === note.trim()) planNote.value = plan.note
    }
    return plan
  }

  async function savePlanCopy(input: ReviewInput, damage: number, title: string, preset?: PresetOrigin) {
    const replay = reviewRotation(input, preset ? createDefaultFormulaConfig() : formulaConfig.value)
    if (!replay.summary || replay.summary.totalDamage !== damage) throw new Error('方案条件已变更，请重新试算')
    const id = 'plan_' + Date.now() + '_' + crypto.getRandomValues(new Uint32Array(2)).join('-')
    const plan: SavedRotationPlan = {
      ...snapshotWorkspace(title, ''), id, preset: preset ?? presetOrigin.value, steps: input.steps, team: input.team, enemyId: input.enemyId, endTick: replay.end,
      rotationSettings: input.rotationSettings, dps: replay.summary.dps, totalDamage: replay.summary.totalDamage,
    }
    await storage.savePlan(JSON.parse(JSON.stringify(plan)))
    savedPlans.value = await storage.loadPlans()
    const stored = savedPlans.value.find(p => p.id === id)
    if (!stored) throw Error('副本保存后无法读回')
    return stored
  }

  async function usePreset(p: Preset, data: PresetCheck, action: 'trial' | 'save' | 'load' | 'default', current: () => boolean) {
    if (!current()) return
    const origin = { id: p.id, rules: __REVIEW_RULES__, key: p.row.key, driver: p.row.members[p.row.driver].id }
    const title = p.title + ' · ' + p.row.method
    if (action === 'trial') {
      openTrial(data.input, { title, source: p.row.source, driver: origin.driver }, 'timeline')
      presetOrigin.value = origin
      return
    }
    const copy = await savePlanCopy(data.input, data.summary.totalDamage, title, origin)
    if (!current() || action === 'save') return
    if (action === 'default') localStorage.setItem(defaultKey, copy.id)
    loadSavedPlan(copy, 'build')
    persistWorkspace()
  }

  async function savePublicationPlan(plan: SavedRotationPlan, fromWorkspace: boolean) {
    const version = workspaceVersion
    const old = savedPlans.value.find(p => p.id === plan.id)
    await storage.savePlan(plan)
    savedPlans.value = await storage.loadPlans()
    if (version !== workspaceVersion) return
    if (fromWorkspace) activePlanId.value = plan.id
    if (activePlanId.value === plan.id) {
      if (fromWorkspace || planTitle.value === old?.title) planTitle.value = plan.title
      if (fromWorkspace || planNote.value === old?.note) planNote.value = plan.note
    }
  }

  function loadSavedPlan(plan: SavedRotationPlan, destination: 'build' | 'timeline' = 'timeline') {
    workspaceVersion += 1
    workspaceRankingInventory = undefined
    endTrial()
    presetOrigin.value = plan.preset
    if (plan.preset) {
      formulaConfig.value = createDefaultFormulaConfig()
      activePlanId.value = plan.id
      planTitle.value = plan.title
      planNote.value = plan.note
      enemyId.value = plan.enemyId
      settleTeam(JSON.parse(JSON.stringify(plan.team)))
      steps.value = JSON.parse(JSON.stringify(plan.steps))
      useLoadedSettings(plan.rotationSettings)
      rotationEndTick.value = plan.endTick ?? 0
      cursorTick.value = 0
      selectedStepId.value = steps.value[0]?.id ?? null
      undoStack.value = []
      redoStack.value = []
      teamUndoStack.value = []
      teamRedoStack.value = []
      clipboardSteps.value = []
      activePage.value = destination
      persistWorkspace()
      return
    }
    activePlanId.value = plan.id
    planTitle.value = plan.title
    planNote.value = plan.note
    enemyId.value = plan.enemyId
    team.value = JSON.parse(JSON.stringify(plan.team.map(clearUnsupportedRevelation)))
    pushUndo()
    useLoadedSettings(plan.rotationSettings)
    const aligned = windowTicks.value ? { steps: plan.steps, delay: 0 } : prepareLoadedSteps(plan.steps)
    steps.value = aligned.steps
    const visualSteps = availableSteps(plan.steps).filter((step) => step.timeBasis)
    const battleEnd = calculationTickFromVisual(plan.endTick ?? 0, buildVisualTimeline(visualSteps, formulaConfig.value).intervals)
    rotationEndTick.value = battleEnd > 0 ? visualEndTickForBattleDuration(steps.value, formulaConfig.value, battleEnd) + aligned.delay : 0
    cursorTick.value = 0
    selectedStepId.value = steps.value[0]?.id ?? null
    activePage.value = destination
  }

  async function deleteSavedPlan(id: string) {
    await storage.deletePlan(id)
    if (activePlanId.value === id) {
      activePlanId.value = null
      workspaceVersion += 1
    }
    savedPlans.value = await storage.loadPlans()
  }

  async function persistFormulaConfig() {
    if (!trial.value) await storage.saveFormulaConfig(formulaConfig.value)
  }

  async function initFromIndexedDb() {
    if (initialized.value) return
    initialized.value = true
    const version = workspaceVersion
    const [loadedPlans] = await Promise.all([storage.loadPlans(), initializePlayerBoxes()])
    savedPlans.value = loadedPlans
    if (workspaceVersion === version && !steps.value.length) restoreWorkspace()
    workspaceReady = true
    // Sync Detective gender preference on startup (e.g. if user chose Male Detective)
    if (publicTeamsEnabled && workspaceVersion === version && typeof window !== 'undefined' &&
        !steps.value.length && !activePlanId.value && !shareKeyFromLocation(location) &&
        !new URLSearchParams(location.search).has('preset')) {
      try {
        const start = savedPlans.value.find(p => p.id === localStorage.getItem(defaultKey))
        const draft = JSON.parse(localStorage.getItem(workspaceStorageKey) ?? 'null')
        if (!draft && start?.preset?.rules === __REVIEW_RULES__) loadSavedPlan(start, 'build')
      } catch { /* storage may be disabled */ }
    }
    if (detectiveGender.value === 'male' && !windowTicks.value && !presetOrigin.value) {
      await setDetectiveGender('male')
    }
    persistWorkspace()
  }

  return {
    activePage,
    theme,
    setTheme,
    detectiveGender,
    activeDetectiveId,
    hiddenDetectiveId,
    visibleCharacters,
    setDetectiveGender,
    settingsOpen,
    authorSignature,
    strategyModalOpen,
    activePlanId,
    planTitle,
    planNote,
    clipboardSteps,
    trial, suspendTrial, openTrial, endTrial, usePreset, presetOrigin, preferredDriver, windowTicks, fixedInput, applyWindowPlan, jointUndo, jointRedo, changeWindow,
    runLoadoutRankingForSlot,
    importPlazaRotation,
    team,
    teamUndoStack,
    teamRedoStack,
    reorderTeamMember,
    undoTeam,
    redoTeam,
    enemyId,
    enemy,
    formulaConfig,
    teamStats,
    steps,
    undoStack,
    redoStack,
    undo,
    redo,
    cursorTick,
    selectedStepId,
    initialForegroundSlot,
    timelineResult,
    rotationSettings,
    rotationObjective,
    canKillEnemy,
    rotationEndTick,
    cursorHud,
    baselineSnapshot,
    rotationStatistics,
    ignoreStunWindowForEfficiency,
    saveComparisonSnapshot,
    clearComparisonSnapshot,
    insertActionAtCursor,
    insertComboAtCursor,
    deleteSteps,
    manualSwitchWarning,
    insertManualSwitch,
    updateStep,
    moveSelectedSteps,
    previewStepMove,
    copySteps,
    pasteStepsAtCursor,
    compactSteps,
    clearSteps,
    runCatalystOptimizer,
    strategyResults,
    strategyRunning,
    openStrategySettings,
    runAllStrategies,
    applyStrategyToManualTimeline,
    boxes,
    activeBoxId,
    activeBox,
    persistActiveBox,
    savedPlans,
    saveCurrentPlan,
    savePlanCopy,
    snapshotWorkspace,
    savePublicationPlan,
    loadSavedPlan,
    deleteSavedPlan,
    optimizerOptions,
    optimizerRunning,
    optimizerProgress,
    optimizerError,
    optimizerResult,
    optimizerStandings,
    runBoxOptimizer,
    loadCandidateIntoWorkspace,
    persistFormulaConfig,
    initFromIndexedDb,
    CHARACTER_MAP,
  }
}
