import { describe, expect, it } from 'vitest'
import {
  controlSelectionSnapshot,
  selectedEntityIds,
  type Selection
} from '../../src/renderer/store'

const entities = [
  { id: 'e_hero', name: 'Man', assetId: 'person.man', label: { text: 'HERO', color: '#3b82f6' } },
  { id: 'e_car', name: 'SUV', assetId: 'vehicle.suv' },
  { id: 'e_thief', name: 'Woman', assetId: 'person.woman', label: { text: 'THIEF', color: '#e5484d' } }
]

describe('selectedEntityIds', () => {
  it('returns the single entity id', () => {
    expect(selectedEntityIds({ kind: 'entity', entityId: 'e_hero' })).toEqual(['e_hero'])
  })

  it('returns every id in a multi-selection', () => {
    expect(selectedEntityIds({ kind: 'entities', entityIds: ['e_hero', 'e_thief'] })).toEqual([
      'e_hero',
      'e_thief'
    ])
  })

  it('returns [] for empty, camera, scan, and mark selections', () => {
    const nonEntities: Selection[] = [
      null,
      { kind: 'camera' },
      { kind: 'scan', scanId: 'scan_1' },
      { kind: 'mark', entityId: 'e_hero', markId: 'm_1' },
      { kind: 'marks', entityId: 'camera', markIds: ['m_1', 'm_2'] }
    ]
    for (const sel of nonEntities) expect(selectedEntityIds(sel)).toEqual([])
  })
})

describe('controlSelectionSnapshot', () => {
  it('reports null / [] when nothing is selected', () => {
    expect(controlSelectionSnapshot(null, entities)).toEqual({
      selectedEntityId: null,
      selectedEntityIds: [],
      selectedEntities: [],
      selection: null
    })
  })

  it('reports the single selected entity with name and label', () => {
    const snap = controlSelectionSnapshot({ kind: 'entity', entityId: 'e_hero' }, entities)
    expect(snap.selectedEntityId).toBe('e_hero')
    expect(snap.selectedEntityIds).toEqual(['e_hero'])
    expect(snap.selectedEntities).toEqual([
      { id: 'e_hero', name: 'Man', assetId: 'person.man', label: 'HERO' }
    ])
    expect(snap.selection).toEqual({ kind: 'entity', entityId: 'e_hero' })
  })

  it('reports every multi-selected entity and leaves selectedEntityId null', () => {
    const snap = controlSelectionSnapshot(
      { kind: 'entities', entityIds: ['e_thief', 'e_car'] },
      entities
    )
    expect(snap.selectedEntityId).toBeNull()
    expect(snap.selectedEntityIds).toEqual(['e_thief', 'e_car'])
    expect(snap.selectedEntities).toEqual([
      { id: 'e_thief', name: 'Woman', assetId: 'person.woman', label: 'THIEF' },
      { id: 'e_car', name: 'SUV', assetId: 'vehicle.suv', label: null }
    ])
  })

  it('drops stale ids that are no longer in the scene', () => {
    const snap = controlSelectionSnapshot(
      { kind: 'entities', entityIds: ['e_hero', 'e_gone'] },
      entities
    )
    expect(snap.selectedEntityId).toBe('e_hero')
    expect(snap.selectedEntityIds).toEqual(['e_hero'])
  })

  it('keeps camera / scan / mark selection without inventing entity ids', () => {
    expect(controlSelectionSnapshot({ kind: 'camera' }, entities)).toMatchObject({
      selectedEntityId: null,
      selectedEntityIds: [],
      selectedEntities: [],
      selection: { kind: 'camera' }
    })
    expect(
      controlSelectionSnapshot({ kind: 'scan', scanId: 'scan_1' }, entities).selectedEntityIds
    ).toEqual([])
    expect(
      controlSelectionSnapshot({ kind: 'mark', entityId: 'e_hero', markId: 'm_1' }, entities)
        .selectedEntityId
    ).toBeNull()
  })
})
