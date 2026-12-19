/**
 * Headless project/export path helpers. Pure string logic so the renderer,
 * main process, and unit tests can share the same create/open/save rules.
 * Blockout projects are folders named `*.blockout` that contain project.json.
 */

export interface CreateProjectSpec {
  path?: string
  dir?: string
  name?: string
}

export interface ResolvedProjectTarget {
  folder: string
  name: string
}

export function isAbsoluteFsPath(input: string): boolean {
  if (!input) return false
  return input.startsWith('/') || /^[A-Za-z]:[\\/]/.test(input) || input.startsWith('\\\\')
}

function sepOf(input: string): '/' | '\\' {
  return input.includes('\\') && !input.includes('/') ? '\\' : '/'
}

function trimTrailingSep(input: string): string {
  if (input === '/' || /^[A-Za-z]:[\\/]$/.test(input)) return input
  return input.replace(/[\\/]+$/, '')
}

function basenameFs(input: string): string {
  const trimmed = trimTrailingSep(input.replace(/\\/g, '/'))
  const parts = trimmed.split('/').filter(Boolean)
  return parts[parts.length - 1] ?? ''
}

function dirnameFs(input: string): string {
  const sep = sepOf(input)
  const trimmed = trimTrailingSep(input)
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  if (idx <= 0) return trimmed.startsWith('/') ? '/' : trimmed
  return trimmed.slice(0, idx) || sep
}

function joinFs(base: string, child: string): string {
  const sep = sepOf(base)
  return `${trimTrailingSep(base)}${sep}${child.replace(/^[\\/]+/, '')}`
}

/** Resolve `.` / `..` without touching the filesystem. */
export function normalizeFsPath(input: string): string {
  const sep = sepOf(input)
  const unc = input.startsWith('\\\\') || input.startsWith('//')
  const drive = input.match(/^([A-Za-z]:)[\\/]/)
  const rooted = input.startsWith('/') || input.startsWith('\\') || !!drive
  const raw = input.replace(/\\/g, '/').split('/')
  const parts: string[] = []
  for (const part of raw) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop()
      else if (!rooted) parts.push('..')
      continue
    }
    parts.push(part)
  }
  if (drive) {
    const rest = parts[0]?.endsWith(':') ? parts.slice(1) : parts
    return `${drive[1]}${sep}${rest.join(sep)}`
  }
  if (unc) return `${sep}${sep}${parts.join(sep)}`
  if (input.startsWith('/')) return `/${parts.join('/')}`
  return parts.join(sep) || '.'
}

export function resolveFsPath(input: string, cwd: string): string {
  const trimmed = input.trim()
  if (!trimmed) throw new Error('path is required.')
  if (trimmed.includes('\0')) throw new Error('path contains an invalid character.')
  if (isAbsoluteFsPath(trimmed)) return normalizeFsPath(trimmed)
  return normalizeFsPath(joinFs(cwd, trimmed))
}

export function projectNameFromFolder(folder: string): string {
  const base = basenameFs(folder).replace(/\.blockout$/i, '')
  return base || 'Untitled'
}

/** Accept a `.blockout` folder, a bare name, or a path to project.json. */
export function asBlockoutFolder(input: string): string {
  const trimmed = trimTrailingSep(input.trim())
  if (/[\\/]project\.json$/i.test(trimmed) || /^project\.json$/i.test(trimmed)) {
    return dirnameFs(trimmed)
  }
  if (/\.blockout$/i.test(basenameFs(trimmed))) return trimmed
  return `${trimmed}.blockout`
}

export function resolveCreateProjectTarget(spec: CreateProjectSpec, cwd: string): ResolvedProjectTarget {
  const path = spec.path?.trim()
  const dir = spec.dir?.trim()
  const name = spec.name?.trim()
  if (path) {
    const folder = asBlockoutFolder(resolveFsPath(path, cwd))
    return { folder, name: projectNameFromFolder(folder) }
  }
  if (dir && name) {
    const cleanName = name.replace(/\.blockout$/i, '')
    if (!cleanName) throw new Error('name is required.')
    const folder = asBlockoutFolder(joinFs(resolveFsPath(dir, cwd), cleanName))
    return { folder, name: projectNameFromFolder(folder) }
  }
  throw new Error('create_project requires { path } or { dir, name }.')
}

export function resolveOpenProjectFolder(path: string, cwd: string): string {
  if (!path?.trim()) throw new Error('path is required.')
  return asBlockoutFolder(resolveFsPath(path, cwd))
}

export function resolveSaveProjectFolder(path: string | undefined, currentFolder: string | null, cwd: string): string {
  if (path?.trim()) return asBlockoutFolder(resolveFsPath(path, cwd))
  if (currentFolder) return currentFolder
  throw new Error('No project open — create or open a project in the app first.')
}

export function defaultExportDir(projectFolder: string, shotName: string, stamp: string): string {
  const safe = shotName
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^[-.]+|[. -]+$/g, '') || 'shot'
  return joinFs(joinFs(projectFolder, 'exports'), `${safe}-${stamp}`)
}

export function exportStamp(date = new Date()): string {
  return date.toISOString().slice(0, 19).replace(/[:T]/g, '-')
}

export function timeoutForControlAction(action: string): number {
  if (action === 'export_shot') return 600_000
  if (action === 'screenshot') return 120_000
  return 30_000
}
