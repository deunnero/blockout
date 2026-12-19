/**
 * Filesystem side of the headless project/export control actions.
 * Dialog-based New/Open stay in index.ts; these helpers create, locate,
 * and list paths the renderer then loads through the existing IPC.
 */

import { mkdir, readdir, stat } from 'fs/promises'
import { dirname, join, resolve } from 'path'
import { sanitizeName } from '../engine/strings'
import {
  resolveCreateProjectTarget,
  resolveOpenProjectFolder,
  type CreateProjectSpec
} from '../shared/project-paths'

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

export async function createProjectAt(
  spec: CreateProjectSpec,
  cwd = process.cwd()
): Promise<{ folder: string; name: string }> {
  const resolved = resolveCreateProjectTarget(spec, cwd)
  const name = sanitizeName(resolved.name)
  const folder = join(dirname(resolved.folder), `${name}.blockout`)
  if (await exists(join(folder, 'project.json'))) {
    throw new Error(`A project already exists at ${folder}`)
  }
  await mkdir(join(folder, 'assets'), { recursive: true })
  await mkdir(join(folder, 'exports'), { recursive: true })
  return { folder, name }
}

export async function resolveOpenProjectAt(
  path: string,
  cwd = process.cwd()
): Promise<{ folder: string }> {
  const folder = resolveOpenProjectFolder(path, cwd)
  let info
  try {
    info = await stat(folder)
  } catch {
    throw new Error(`No .blockout project at ${folder}`)
  }
  if (!info.isDirectory()) throw new Error(`No .blockout project at ${folder}`)
  const hasMain = await exists(join(folder, 'project.json'))
  const hasBackup = await exists(join(folder, '.autosave', 'project.autosave.json'))
  if (!hasMain && !hasBackup) throw new Error(`No project.json found in ${folder}`)
  return { folder }
}

export async function prepareProjectFolder(
  folder: string
): Promise<{ folder: string }> {
  await mkdir(join(folder, 'assets'), { recursive: true })
  await mkdir(join(folder, 'exports'), { recursive: true })
  return { folder }
}

export async function prepareSaveFolder(
  path: string,
  cwd = process.cwd()
): Promise<{ folder: string }> {
  const folder = resolveOpenProjectFolder(path, cwd)
  return prepareProjectFolder(folder)
}

export async function ensureExportDir(dir: string): Promise<string> {
  if (!dir.trim()) throw new Error('outputDir is required.')
  const resolved = resolve(dir)
  await mkdir(resolved, { recursive: true })
  return resolved
}

export async function listExportFiles(dir: string): Promise<string[]> {
  const root = resolve(dir)
  const out: string[] = []
  async function walk(current: string): Promise<void> {
    let entries
    try {
      entries = await readdir(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = join(current, entry.name)
      if (entry.isDirectory()) await walk(full)
      else if (entry.isFile()) out.push(full)
    }
  }
  await walk(root)
  out.sort()
  return out
}
