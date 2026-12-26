import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'fs'
import path from 'path'
import os from 'os'
import { moveScreenshot } from '../src/tasks/moveScreenshot'

describe('moveScreenshot', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 've-test-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  function createSource(spec: string, name: string) {
    const specDir = path.join(tmpDir, 'from', spec)
    fs.mkdirSync(specDir, { recursive: true })
    const filePath = path.join(specDir, `${name}.png`)
    fs.writeFileSync(filePath, 'fake-png')
    return filePath
  }

  it('moves file from source to destination', () => {
    const src = createSource('spec.cy.ts', 'button')
    const dest = moveScreenshot(src, 'button', path.join(tmpDir, 'to'))

    expect(dest).toBe(path.join(tmpDir, 'to', 'button.png'))
    expect(fs.existsSync(dest)).toBe(true)
    expect(fs.readFileSync(dest, 'utf-8')).toBe('fake-png')
  })

  it('creates destination directory if it does not exist', () => {
    const src = createSource('spec.cy.ts', 'hero')
    const destDir = path.join(tmpDir, 'deep', 'nested', 'dir')
    const dest = moveScreenshot(src, 'hero', destDir)

    expect(fs.existsSync(dest)).toBe(true)
  })

  it('removes file from source after move', () => {
    const src = createSource('spec.cy.ts', 'card')
    moveScreenshot(src, 'card', path.join(tmpDir, 'to'))

    expect(fs.existsSync(src)).toBe(false)
  })

  it('names the destination after the screenshot name, not the source file', () => {
    const src = createSource('auth/spec.cy.ts', 've-login')
    const dest = moveScreenshot(src, 'auth/login', path.join(tmpDir, 'to'))

    expect(dest).toBe(path.join(tmpDir, 'to', 'auth', 'login.png'))
    expect(fs.existsSync(dest)).toBe(true)
  })

  it('throws when source file does not exist', () => {
    expect(() =>
      moveScreenshot(path.join(tmpDir, 'from', 'missing.png'), 'missing', path.join(tmpDir, 'to'))
    ).toThrow()
  })
})
