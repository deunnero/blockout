/**
 * Smooth WASD fly-camera helpers for the editor viewport.
 *
 * Pure math + input guards so unit tests can cover movement and typing
 * conflicts without spinning up WebGL. SceneManager owns the live key
 * state and applies the resulting translation to both the free camera
 * and the OrbitControls target.
 */

export interface Vec3 {
  x: number
  y: number
  z: number
}

export type FlyAction = 'forward' | 'back' | 'left' | 'right' | 'down' | 'up' | 'boost'

export interface FlyState {
  held: Set<FlyAction>
  velocity: Vec3
}

export interface TypingTargetLike {
  tagName?: string
  isContentEditable?: boolean
}

export interface FlyKeyEventLike {
  key: string
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
}

/** Cruise speed in metres per second. */
export const FLY_SPEED_MPS = 8
/** Multiplier while Shift is held. */
export const FLY_BOOST_MULTIPLIER = 3
/**
 * Exponential approach rate (1/s) toward the wished velocity. Higher is
 * snappier; this value eases in/out without feeling laggy.
 */
export const FLY_ACCEL = 14

const FLY_KEY_ACTIONS: Record<string, FlyAction> = {
  w: 'forward',
  s: 'back',
  a: 'left',
  d: 'right',
  q: 'down',
  e: 'up'
}

export function createFlyState(): FlyState {
  return { held: new Set(), velocity: { x: 0, y: 0, z: 0 } }
}

export function clearFlyHeld(state: FlyState): void {
  state.held.clear()
}

export function resetFlyVelocity(state: FlyState): void {
  state.velocity.x = 0
  state.velocity.y = 0
  state.velocity.z = 0
}

export function flyActionFromKey(key: string): FlyAction | null {
  return FLY_KEY_ACTIONS[key.toLowerCase()] ?? null
}

/** True when the focused node is a text field the user may be typing in. */
export function isTypingTarget(el: EventTarget | TypingTargetLike | null | undefined): boolean {
  if (!el || typeof el !== 'object') return false
  const node = el as TypingTargetLike
  const tag = typeof node.tagName === 'string' ? node.tagName.toUpperCase() : ''
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return node.isContentEditable === true
}

/** Ctrl / Cmd / Alt combos belong to existing shortcuts (save, undo, …). */
export function hasFlyModifier(e: FlyKeyEventLike): boolean {
  return !!(e.ctrlKey || e.metaKey || e.altKey)
}

/**
 * Whether this key event should start/stop fly movement. Shift is allowed
 * (speed boost). Typing targets and Ctrl/Cmd/Alt combos are ignored.
 */
export function shouldHandleFlyKey(
  e: FlyKeyEventLike,
  active: EventTarget | TypingTargetLike | null | undefined
): boolean {
  if (isTypingTarget(active)) return false
  if (hasFlyModifier(e)) return false
  return flyActionFromKey(e.key) !== null || e.key === 'Shift'
}

export function applyFlyKeyDown(state: FlyState, e: FlyKeyEventLike): boolean {
  if (e.key === 'Shift') {
    state.held.add('boost')
    return false
  }
  const action = flyActionFromKey(e.key)
  if (!action) return false
  state.held.add(action)
  return true
}

export function applyFlyKeyUp(state: FlyState, e: FlyKeyEventLike): void {
  if (e.key === 'Shift') {
    state.held.delete('boost')
    return
  }
  const action = flyActionFromKey(e.key)
  if (action) state.held.delete(action)
}

function hypot3(x: number, y: number, z: number): number {
  return Math.hypot(x, y, z)
}

function normalizeXZ(x: number, z: number): { x: number; z: number } {
  const len = Math.hypot(x, z)
  if (len < 1e-8) return { x: 0, z: -1 }
  return { x: x / len, z: z / len }
}

/**
 * Horizontal forward/right from the camera look and local-X axes.
 * Looking straight up or down falls back to a stable heading so WASD
 * never NaNs.
 */
export function flyBasis(look: Vec3, camRight: Vec3): { forward: Vec3; right: Vec3 } {
  let forward = normalizeXZ(look.x, look.z)
  if (Math.hypot(look.x, look.z) < 1e-6) {
    // Degenerate pitch: use the camera's right vector to recover a heading.
    forward = normalizeXZ(-camRight.z, camRight.x)
  }
  let right = normalizeXZ(camRight.x, camRight.z)
  if (Math.hypot(camRight.x, camRight.z) < 1e-6) {
    right = { x: forward.z, z: -forward.x }
  }
  return {
    forward: { x: forward.x, y: 0, z: forward.z },
    right: { x: right.x, y: 0, z: right.z }
  }
}

/** Unit wish direction from currently held keys (diagonals stay length 1). */
export function flyWishDirection(
  held: ReadonlySet<FlyAction>,
  look: Vec3,
  camRight: Vec3
): Vec3 {
  const { forward, right } = flyBasis(look, camRight)
  let x = 0
  let y = 0
  let z = 0
  if (held.has('forward')) {
    x += forward.x
    z += forward.z
  }
  if (held.has('back')) {
    x -= forward.x
    z -= forward.z
  }
  if (held.has('right')) {
    x += right.x
    z += right.z
  }
  if (held.has('left')) {
    x -= right.x
    z -= right.z
  }
  if (held.has('up')) y += 1
  if (held.has('down')) y -= 1
  const len = hypot3(x, y, z)
  if (len < 1e-8) return { x: 0, y: 0, z: 0 }
  return { x: x / len, y: y / len, z: z / len }
}

export function flySpeedMps(held: ReadonlySet<FlyAction>): number {
  return held.has('boost') ? FLY_SPEED_MPS * FLY_BOOST_MULTIPLIER : FLY_SPEED_MPS
}

/**
 * Advance smoothed velocity by `dt` seconds and return the translation to
 * apply this frame. Frame-rate independent: speed is metres/second and the
 * ease uses `1 - exp(-k dt)`.
 */
export function stepFlyMove(
  state: FlyState,
  look: Vec3,
  camRight: Vec3,
  dt: number
): Vec3 {
  const clampedDt = Math.min(0.1, Math.max(0, dt))
  const wish = flyWishDirection(state.held, look, camRight)
  const speed = flySpeedMps(state.held)
  const k = 1 - Math.exp(-FLY_ACCEL * clampedDt)
  state.velocity.x += (wish.x * speed - state.velocity.x) * k
  state.velocity.y += (wish.y * speed - state.velocity.y) * k
  state.velocity.z += (wish.z * speed - state.velocity.z) * k
  // Snap tiny residuals to rest so the camera doesn't creep after key-up.
  if (
    wish.x === 0 &&
    wish.y === 0 &&
    wish.z === 0 &&
    hypot3(state.velocity.x, state.velocity.y, state.velocity.z) < 0.01
  ) {
    resetFlyVelocity(state)
  }
  return {
    x: state.velocity.x * clampedDt,
    y: state.velocity.y * clampedDt,
    z: state.velocity.z * clampedDt
  }
}

/** Translate camera and orbit target together so later orbiting doesn't snap. */
export function translateCameraAndTarget(camera: Vec3, target: Vec3, delta: Vec3): void {
  camera.x += delta.x
  camera.y += delta.y
  camera.z += delta.z
  target.x += delta.x
  target.y += delta.y
  target.z += delta.z
}
