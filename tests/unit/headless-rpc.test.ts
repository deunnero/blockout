import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  asBlockoutFolder,
  defaultExportDir,
  resolveCreateProjectTarget,
  resolveOpenProjectFolder,
  resolveSaveProjectFolder,
  timeoutForControlAction
} from '../../src/shared/project-paths'
import {
  createProjectAt,
  listExportFiles,
  resolveOpenProjectAt
} from '../../src/main/headless-project'
import { createProject, serializeProject } from '@engine/schema'

describe('headless project paths', () => {
  it('resolves create_project from path or dir+name and appends .blockout', () => {
    expect(resolveCreateProjectTarget({ path: '/tmp/MyFilm' }, '/work')).toEqual({
      folder: '/tmp/MyFilm.blockout',
      name: 'MyFilm'
    })
    expect(resolveCreateProjectTarget({ path: '/tmp/MyFilm.blockout' }, '/work')).toEqual({
      folder: '/tmp/MyFilm.blockout',
      name: 'MyFilm'
    })
    expect(resolveCreateProjectTarget({ dir: '/shows', name: 'Pilot' }, '/work')).toEqual({
      folder: '/shows/Pilot.blockout',
      name: 'Pilot'
    })
    expect(resolveCreateProjectTarget({ path: 'reel' }, '/work')).toEqual({
      folder: '/work/reel.blockout',
      name: 'reel'
    })
  })

  it('rejects create_project without a usable target', () => {
    expect(() => resolveCreateProjectTarget({}, '/work')).toThrow(/path.*dir, name/)
    expect(() => resolveCreateProjectTarget({ dir: '/shows' }, '/work')).toThrow(/path.*dir, name/)
  })

  it('opens a .blockout folder or its project.json', () => {
    expect(resolveOpenProjectFolder('/tmp/MyFilm.blockout', '/work')).toBe('/tmp/MyFilm.blockout')
    expect(resolveOpenProjectFolder('/tmp/MyFilm.blockout/project.json', '/work')).toBe(
      '/tmp/MyFilm.blockout'
    )
    expect(asBlockoutFolder('/tmp/MyFilm')).toBe('/tmp/MyFilm.blockout')
  })

  it('defaults save_project to the open folder and accepts Save As', () => {
    expect(resolveSaveProjectFolder(undefined, '/tmp/Open.blockout', '/work')).toBe('/tmp/Open.blockout')
    expect(resolveSaveProjectFolder('/tmp/Copy', '/tmp/Open.blockout', '/work')).toBe('/tmp/Copy.blockout')
    expect(() => resolveSaveProjectFolder(undefined, null, '/work')).toThrow(/No project open/)
  })

  it('builds a default export directory under the project exports folder', () => {
    expect(defaultExportDir('/tmp/MyFilm.blockout', '1A', '2026-12-19-18-00-00')).toBe(
      '/tmp/MyFilm.blockout/exports/1A-2026-12-19-18-00-00'
    )
  })

  it('gives export_shot a 10-minute control timeout', () => {
    expect(timeoutForControlAction('export_shot')).toBe(600_000)
    expect(timeoutForControlAction('screenshot')).toBe(120_000)
    expect(timeoutForControlAction('get_state')).toBe(30_000)
  })
})

describe('headless project filesystem', () => {
  it('creates a project folder, refuses a second create, and opens the saved project', async () => {
    const root = await mkdtemp(join(tmpdir(), 'blockout-headless-'))
    const created = await createProjectAt({ dir: root, name: 'Night Shoot' })
    expect(created.name).toBe('Night-Shoot')
    expect(created.folder).toBe(join(root, 'Night-Shoot.blockout'))

    const doc = createProject(created.name)
    await writeFile(join(created.folder, 'project.json'), serializeProject(doc), 'utf-8')

    await expect(createProjectAt({ path: created.folder })).rejects.toThrow(/already exists/)
    await expect(resolveOpenProjectAt(created.folder)).resolves.toEqual({ folder: created.folder })
    await expect(resolveOpenProjectAt(join(root, 'missing.blockout'))).rejects.toThrow(/No .blockout project/)
  })

  it('lists exported files as absolute paths', async () => {
    const root = await mkdtemp(join(tmpdir(), 'blockout-export-list-'))
    await mkdir(join(root, 'stills'), { recursive: true })
    await writeFile(join(root, '1A_reference.mp4'), 'video')
    await writeFile(join(root, '1A_depth.mp4'), 'depth')
    await writeFile(join(root, 'prompt.txt'), 'prompt')
    await writeFile(join(root, 'stills', '1A_first.png'), 'png')
    const files = await listExportFiles(root)
    expect(files.every((f) => f.startsWith(root))).toBe(true)
    expect(files).toEqual(
      expect.arrayContaining([
        join(root, '1A_reference.mp4'),
        join(root, '1A_depth.mp4'),
        join(root, 'prompt.txt'),
        join(root, 'stills', '1A_first.png')
      ])
    )
  })
})

describe('bundled MCP server', () => {
  it('lists the five headless project/shot/export tools', async () => {
    const child = spawn(process.execPath, [join(process.cwd(), 'mcp/blockout-mcp.mjs')], {
      stdio: ['pipe', 'pipe', 'pipe']
    })
    const replies: unknown[] = []
    let buf = ''
    child.stdout.setEncoding('utf-8')
    child.stdout.on('data', (chunk: string) => {
      buf += chunk
      let idx
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).trim()
        buf = buf.slice(idx + 1)
        if (line) replies.push(JSON.parse(line))
      }
    })
    const send = (msg: unknown): void => {
      child.stdin.write(JSON.stringify(msg) + '\n')
    }
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })

    const listed = await new Promise<{ tools: { name: string; inputSchema: unknown }[] }>((resolve, reject) => {
      const start = Date.now()
      const tick = (): void => {
        const hit = replies.find(
          (r): r is { id: number; result: { tools: { name: string; inputSchema: unknown }[] } } =>
            !!r && typeof r === 'object' && (r as { id?: number }).id === 2
        )
        if (hit?.result?.tools) {
          resolve(hit.result)
          return
        }
        if (Date.now() - start > 5000) {
          reject(new Error('MCP tools/list timed out'))
          return
        }
        setTimeout(tick, 20)
      }
      tick()
    })
    child.kill()

    const names = listed.tools.map((t) => t.name)
    for (const name of ['create_project', 'open_project', 'save_project', 'select_shot', 'export_shot']) {
      expect(names).toContain(name)
      const tool = listed.tools.find((t) => t.name === name)
      expect(tool?.inputSchema).toMatchObject({ type: 'object' })
    }
  })

  it('gives export_shot a 10-minute MCP timeout', async () => {
    const src = await readFile(join(process.cwd(), 'mcp/blockout-mcp.mjs'), 'utf-8')
    expect(src).toMatch(/action === 'export_shot' \? 600_000/)
  })
})
