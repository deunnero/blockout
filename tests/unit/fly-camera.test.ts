import { describe, expect, it } from 'vitest'
import {
  FLY_BOOST_MULTIPLIER,
  FLY_SPEED_MPS,
  applyFlyKeyDown,
  applyFlyKeyUp,
  createFlyState,
  flyActionFromKey,
  flyWishDirection,
  hasFlyModifier,
  isTypingTarget,
  shouldHandleFlyKey,
  stepFlyMove,
  translateCameraAndTarget
} from '../../src/renderer/viewport/fly-camera'

const LOOK_NEG_Z = { x: 0, y: 0, z: -1 }
const RIGHT_POS_X = { x: 1, y: 0, z: 0 }

describe('fly camera input guards', () => {
  it('treats input, textarea, select, and contentEditable as typing targets', () => {
    expect(isTypingTarget({ tagName: 'INPUT' })).toBe(true)
    expect(isTypingTarget({ tagName: 'TEXTAREA' })).toBe(true)
    expect(isTypingTarget({ tagName: 'SELECT' })).toBe(true)
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true)
    expect(isTypingTarget({ tagName: 'DIV' })).toBe(false)
    expect(isTypingTarget({ tagName: 'CANVAS' })).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
  })

  it('maps WASD and QE to fly actions and ignores other keys', () => {
    expect(flyActionFromKey('w')).toBe('forward')
    expect(flyActionFromKey('W')).toBe('forward')
    expect(flyActionFromKey('s')).toBe('back')
    expect(flyActionFromKey('a')).toBe('left')
    expect(flyActionFromKey('d')).toBe('right')
    expect(flyActionFromKey('q')).toBe('down')
    expect(flyActionFromKey('e')).toBe('up')
    expect(flyActionFromKey('g')).toBeNull()
    expect(flyActionFromKey('r')).toBeNull()
    expect(flyActionFromKey('c')).toBeNull()
  })

  it('ignores Ctrl / Cmd / Alt combos so save, undo, and duplicate keep working', () => {
    expect(hasFlyModifier({ key: 's', ctrlKey: true })).toBe(true)
    expect(hasFlyModifier({ key: 's', metaKey: true })).toBe(true)
    expect(hasFlyModifier({ key: 'd', altKey: true })).toBe(true)
    expect(hasFlyModifier({ key: 's' })).toBe(false)

    expect(shouldHandleFlyKey({ key: 's', ctrlKey: true }, { tagName: 'CANVAS' })).toBe(false)
    expect(shouldHandleFlyKey({ key: 'a', metaKey: true }, { tagName: 'CANVAS' })).toBe(false)
    expect(shouldHandleFlyKey({ key: 'd', ctrlKey: true }, { tagName: 'CANVAS' })).toBe(false)
    expect(shouldHandleFlyKey({ key: 'z', metaKey: true }, { tagName: 'CANVAS' })).toBe(false)
  })

  it('does not capture fly keys while typing in a field', () => {
    expect(shouldHandleFlyKey({ key: 'w' }, { tagName: 'INPUT' })).toBe(false)
    expect(shouldHandleFlyKey({ key: 'a' }, { tagName: 'TEXTAREA' })).toBe(false)
    expect(shouldHandleFlyKey({ key: 's' }, { tagName: 'SELECT' })).toBe(false)
    expect(shouldHandleFlyKey({ key: 'd' }, { tagName: 'DIV', isContentEditable: true })).toBe(false)
    expect(shouldHandleFlyKey({ key: 'w' }, { tagName: 'CANVAS' })).toBe(true)
    expect(shouldHandleFlyKey({ key: 'Shift' }, { tagName: 'CANVAS' })).toBe(true)
  })

  it('tracks key down/up including Shift boost', () => {
    const state = createFlyState()
    expect(applyFlyKeyDown(state, { key: 'w' })).toBe(true)
    expect(applyFlyKeyDown(state, { key: 'Shift' })).toBe(false)
    expect(state.held.has('forward')).toBe(true)
    expect(state.held.has('boost')).toBe(true)
    applyFlyKeyUp(state, { key: 'W' })
    applyFlyKeyUp(state, { key: 'Shift' })
    expect(state.held.has('forward')).toBe(false)
    expect(state.held.has('boost')).toBe(false)
  })
})

describe('fly camera movement', () => {
  it('W moves along the camera forward axis and S reverses it', () => {
    const held = new Set(['forward'] as const)
    const wish = flyWishDirection(held, LOOK_NEG_Z, RIGHT_POS_X)
    expect(wish.x).toBeCloseTo(0, 6)
    expect(wish.y).toBeCloseTo(0, 6)
    expect(wish.z).toBeCloseTo(-1, 6)

    const back = flyWishDirection(new Set(['back'] as const), LOOK_NEG_Z, RIGHT_POS_X)
    expect(back.z).toBeCloseTo(1, 6)
  })

  it('A strafes left and D strafes right', () => {
    const left = flyWishDirection(new Set(['left'] as const), LOOK_NEG_Z, RIGHT_POS_X)
    expect(left.x).toBeCloseTo(-1, 6)
    const right = flyWishDirection(new Set(['right'] as const), LOOK_NEG_Z, RIGHT_POS_X)
    expect(right.x).toBeCloseTo(1, 6)
  })

  it('Q flies down and E flies up', () => {
    expect(flyWishDirection(new Set(['down'] as const), LOOK_NEG_Z, RIGHT_POS_X).y).toBeCloseTo(-1, 6)
    expect(flyWishDirection(new Set(['up'] as const), LOOK_NEG_Z, RIGHT_POS_X).y).toBeCloseTo(1, 6)
  })

  it('normalizes diagonal movement so W+D is not faster than W', () => {
    const wish = flyWishDirection(new Set(['forward', 'right'] as const), LOOK_NEG_Z, RIGHT_POS_X)
    expect(Math.hypot(wish.x, wish.y, wish.z)).toBeCloseTo(1, 6)
  })

  it('keeps a usable heading when the camera looks straight down', () => {
    const wish = flyWishDirection(
      new Set(['forward'] as const),
      { x: 0, y: -1, z: 0 },
      RIGHT_POS_X
    )
    expect(Math.hypot(wish.x, wish.z)).toBeCloseTo(1, 6)
    expect(Number.isFinite(wish.x) && Number.isFinite(wish.z)).toBe(true)
  })

  it('moves the camera and orbit target by the same delta', () => {
    const camera = { x: 9, y: 7, z: 9 }
    const target = { x: 0, y: 1, z: 0 }
    const offset = {
      x: camera.x - target.x,
      y: camera.y - target.y,
      z: camera.z - target.z
    }
    translateCameraAndTarget(camera, target, { x: 1.5, y: -0.25, z: 2 })
    expect(camera.x - target.x).toBeCloseTo(offset.x, 8)
    expect(camera.y - target.y).toBeCloseTo(offset.y, 8)
    expect(camera.z - target.z).toBeCloseTo(offset.z, 8)
    expect(camera).toEqual({ x: 10.5, y: 6.75, z: 11 })
    expect(target).toEqual({ x: 1.5, y: 0.75, z: 2 })
  })

  it('is frame-rate independent: 30 fps and 60 fps cover similar distance', () => {
    const travel = (fps: number, seconds: number): number => {
      const state = createFlyState()
      state.held.add('forward')
      const dt = 1 / fps
      let dist = 0
      for (let t = 0; t < seconds - 1e-9; t += dt) {
        const delta = stepFlyMove(state, LOOK_NEG_Z, RIGHT_POS_X, dt)
        dist += Math.hypot(delta.x, delta.y, delta.z)
      }
      return dist
    }
    const at30 = travel(30, 1)
    const at60 = travel(60, 1)
    expect(at30).toBeGreaterThan(FLY_SPEED_MPS * 0.7)
    expect(Math.abs(at30 - at60) / at60).toBeLessThan(0.05)
  })

  it('Shift boosts cruise speed', () => {
    const cruise = createFlyState()
    cruise.held.add('forward')
    const boosted = createFlyState()
    boosted.held.add('forward')
    boosted.held.add('boost')
    // Warm up so velocity has reached cruise.
    for (let i = 0; i < 30; i++) {
      stepFlyMove(cruise, LOOK_NEG_Z, RIGHT_POS_X, 1 / 60)
      stepFlyMove(boosted, LOOK_NEG_Z, RIGHT_POS_X, 1 / 60)
    }
    const cruiseStep = stepFlyMove(cruise, LOOK_NEG_Z, RIGHT_POS_X, 1 / 60)
    const boostStep = stepFlyMove(boosted, LOOK_NEG_Z, RIGHT_POS_X, 1 / 60)
    const cruiseDist = Math.hypot(cruiseStep.x, cruiseStep.y, cruiseStep.z)
    const boostDist = Math.hypot(boostStep.x, boostStep.y, boostStep.z)
    expect(boostDist / cruiseDist).toBeCloseTo(FLY_BOOST_MULTIPLIER, 1)
  })

  it('eases to a stop after keys are released', () => {
    const state = createFlyState()
    state.held.add('forward')
    for (let i = 0; i < 20; i++) stepFlyMove(state, LOOK_NEG_Z, RIGHT_POS_X, 1 / 60)
    expect(Math.hypot(state.velocity.x, state.velocity.y, state.velocity.z)).toBeGreaterThan(1)
    state.held.delete('forward')
    for (let i = 0; i < 45; i++) stepFlyMove(state, LOOK_NEG_Z, RIGHT_POS_X, 1 / 60)
    expect(Math.hypot(state.velocity.x, state.velocity.y, state.velocity.z)).toBeLessThan(0.05)
  })
})
