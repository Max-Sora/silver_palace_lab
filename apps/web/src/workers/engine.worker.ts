import '../storage/legacyEquipment'
import {runStudy,type WireInput} from '../storage/localStudy'
import {mixWindow,type MixRequest} from '../storage/mixedGear'
import {
  ENEMY_MAP,
  getDefaultEnemy,
  optimizeFromPlayerBox,
  optimizeTeamCatalysts,
  optimizeTimeline,
  rankLoadoutForSlot,
  rankWindowGear,
  searchBattleWindow, withoutOutgoing,
  optimizeWindowGear,
} from '@sp-lab/engine'
import type {
  CatalystOptimizationRequest,
  FormulaConfig,
  JointRequest,
  CharacterLoadoutRankingResult,
  WindowGearInput,
  WindowRequest,
  OptimizerRequest,
  OwnedMotiveItem,
  OwnedRevelationItem,
  RotationSettings,
  RotationStep,
  SuitRankingInventory,
  TeamMemberBuild,
  TimelineOptimizationRequest,
} from '@sp-lab/engine'

export type WorkerRequest =
  | { id: number; type:'joint_study'; payload:WireInput }
  | { id: number; type: 'window_loadout'; payload: WindowGearInput }
  | { id: number; type: 'window_gear'; payload: { request: JointRequest; rank?: CharacterLoadoutRankingResult } }
  | { id: number; type:'mixed_gear';payload:MixRequest }
  | { id: number; type:'support_control';payload:{slot:number;effect?:string;request:WindowRequest} }
  | { id: number; type: 'window_search'; payload: WindowRequest }
  | {
      id: number
      type: 'evaluate_strategies'
      payload: TimelineOptimizationRequest
    }
  | {
      id: number
      type: 'optimize_box'
      payload: OptimizerRequest
    }
  | {
      id: number
      type: 'optimize_catalysts'
      payload: CatalystOptimizationRequest
    }
  | {
      id: number
      type: 'rank_loadout'
      payload: {
        team: TeamMemberBuild[]
        slot: number
        steps: RotationStep[]
        endTick: number
        rotationSettings?: RotationSettings
        enemyId: string
        formulaConfig: FormulaConfig
        ownedMotives?: OwnedMotiveItem[]
        ownedRevelations?: OwnedRevelationItem[]
        warehouseResearchLevel?: number | null
        suitInventory?: SuitRankingInventory
      }
    }

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data
  try {
    if(req.type==='joint_study'){
      const result=runStudy(req.payload,progress=>self.postMessage({id:req.id,progress}))
      self.postMessage({id:req.id,ok:true,result})
      return
    }
    if(req.type==='mixed_gear'){
      self.postMessage({id:req.id,ok:true,result:mixWindow(req.payload)})
      return
    }
    if(req.type==='support_control'){
      const {slot,effect,request}=req.payload
      const result=withoutOutgoing(slot,effect,()=>searchBattleWindow(request))
      self.postMessage({id:req.id,ok:true,result})
      return
    }
    if (req.type === 'window_loadout' || req.type === 'window_gear' || req.type === 'window_search') {
      const result = req.type === 'window_loadout' ? rankWindowGear(req.payload)
        : req.type === 'window_search' ? searchBattleWindow(req.payload)
        : optimizeWindowGear(req.payload.request, req.payload.rank)
      self.postMessage({ id: req.id, ok: true, result })
      return
    }
    if (req.type === 'evaluate_strategies') {
      const result = optimizeTimeline(req.payload)
      self.postMessage({ id: req.id, ok: true, result })
      return
    }
    if (req.type === 'optimize_box') {
      let lastEnumerationUpdate = -Infinity
      const result = optimizeFromPlayerBox(req.payload, (progress) => {
        if (progress.phase === 'matching') {
          const now = performance.now()
          const intermediate = progress.completed > 0 && progress.completed < progress.total
          if (intermediate && now - lastEnumerationUpdate < 75) return
          lastEnumerationUpdate = now
        }
        self.postMessage({ id: req.id, progress })
      }, (standings) => self.postMessage({ id: req.id, standings }))
      self.postMessage({ id: req.id, ok: true, result })
      return
    }
    if (req.type === 'optimize_catalysts') {
      self.postMessage({ id: req.id, ok: true, result: optimizeTeamCatalysts(req.payload) })
      return
    }
    if (req.type === 'rank_loadout') {
      const { enemyId, ...request } = req.payload
      const enemy = ENEMY_MAP.get(enemyId) ?? getDefaultEnemy()
      const result = rankLoadoutForSlot({ ...request, enemy })
      self.postMessage({ id: req.id, ok: true, result })
      return
    }
  } catch (err) {
    self.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    })
  }
}

self.postMessage({ ready: true })
