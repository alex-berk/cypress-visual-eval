import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('visualTest command', () => {
  const originalCypress = globalThis.Cypress
  const originalCy = (globalThis as any).cy
  const originalExpect = (globalThis as any).expect

  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(() => {
    if (originalCypress === undefined) {
      delete (globalThis as any).Cypress
    } else {
      globalThis.Cypress = originalCypress
    }

    if (originalCy === undefined) {
      delete (globalThis as any).cy
    } else {
      ;(globalThis as any).cy = originalCy
    }

    if (originalExpect === undefined) {
      delete (globalThis as any).expect
    } else {
      ;(globalThis as any).expect = originalExpect
    }
  })

  async function loadCommand({
    screenshotPath = '/screenshots/spec.cy.ts/shot.png',
    globalOnAfterScreenshot,
    generateBaseline = 'FALSE',
    aiDisabled = 'FALSE',
    taskResult = { pass: true, reason: 'ok' },
  }: {
    screenshotPath?: string
    globalOnAfterScreenshot?: (...args: unknown[]) => void
    generateBaseline?: string
    aiDisabled?: string
    taskResult?: { pass: boolean; reason: string }
  } = {}) {
    let visualTest: ((name: string, options?: Record<string, unknown>) => void) | undefined
    const screenshot = vi.fn((_name: string, options: any) => {
      options.onAfterScreenshot('element', { path: screenshotPath })
    })
    const then = vi.fn((cb: () => void) => cb())
    const task = vi.fn(() => ({
      then(cb: (value: { pass: boolean; reason: string }) => void) {
        cb(taskResult)
      },
    }))

    const cypressStub = {
      Screenshot: { getConfig: () => ({ onAfterScreenshot: globalOnAfterScreenshot }) },
      expose: vi.fn((key: string) => {
        if (key === 'GENERATE_BASELINE') return generateBaseline
        if (key === 'VISUAL_EVAL_AI_DISABLED') return aiDisabled
        return undefined
      }),
      Commands: {
        add: vi.fn((name: string, fn: (name: string, options?: Record<string, unknown>) => void) => {
          if (name === 'visualTest') {
            visualTest = fn
          }
        }),
      },
    }

    globalThis.Cypress = cypressStub as any
    ;(globalThis as any).cy = { screenshot, task, then }
    ;(globalThis as any).expect = (value: boolean, _message?: string) => ({
      to: {
        be: {
          get true() {
            expect(value).toBe(true)
            return true
          },
        },
      },
    })

    await import('../src/commands')

    expect(visualTest).toBeDefined()
    return { visualTest: visualTest!, screenshot, task, cypressStub }
  }

  it('uses the nested screenshot name for compare-mode screenshots', async () => {
    const { visualTest, screenshot, task } = await loadCommand({
      screenshotPath: '/screenshots/nested/spec.cy.ts/ve-auth/login/form.png',
    })

    visualTest('auth/login/form', {
      capture: 'viewport',
      pixelDiffThreshold: 7,
      threshold: 0.2,
      includeAA: true,
      diffMask: true,
    })

    expect(screenshot).toHaveBeenCalledWith('ve-auth/login/form', {
      capture: 'viewport',
      overwrite: true,
      onAfterScreenshot: expect.any(Function),
    })
    expect(task).toHaveBeenCalledWith('visualEvalCompareScreenshots', {
      name: 'auth/login/form',
      screenshotPath: '/screenshots/nested/spec.cy.ts/ve-auth/login/form.png',
      aiEnabled: true,
      options: {
        pixelDiffThreshold: 7,
        threshold: 0.2,
        includeAA: true,
        diffMask: true,
      },
    })
  })

  it('passes aiEnabled=false to the compare task when AI is disabled', async () => {
    const { visualTest, screenshot, task, cypressStub } = await loadCommand({
      aiDisabled: 'TRUE',
    })

    visualTest('dashboard/summary')

    expect(cypressStub.expose).toHaveBeenCalledWith('VISUAL_EVAL_AI_DISABLED')
    expect(screenshot).toHaveBeenCalledWith('ve-dashboard/summary', { overwrite: true, onAfterScreenshot: expect.any(Function) })
    expect(task).toHaveBeenCalledWith('visualEvalCompareScreenshots', {
      name: 'dashboard/summary',
      screenshotPath: '/screenshots/spec.cy.ts/shot.png',
      aiEnabled: false,
      options: {},
    })
  })

  it('uses baseline-generation mode when GENERATE_BASELINE is enabled', async () => {
    const { visualTest, screenshot, task, cypressStub } = await loadCommand({
      generateBaseline: 'TRUE',
    })

    visualTest('landing-page', { capture: 'runner' })

    expect(cypressStub.expose).toHaveBeenCalledWith('GENERATE_BASELINE')
    expect(screenshot).toHaveBeenCalledWith('landing-page', {
      capture: 'runner',
      overwrite: true,
      onAfterScreenshot: expect.any(Function),
    })
    expect(task).toHaveBeenCalledWith('visualEvalGenerateBase', {
      name: 'landing-page',
      screenshotPath: '/screenshots/spec.cy.ts/shot.png',
    })
  })

  it('passes default compare-mode options through when no custom options are provided', async () => {
    const { visualTest, screenshot, task } = await loadCommand()

    visualTest('checkout')

    expect(screenshot).toHaveBeenCalledWith('ve-checkout', { overwrite: true, onAfterScreenshot: expect.any(Function) })
    expect(task).toHaveBeenCalledWith('visualEvalCompareScreenshots', {
      name: 'checkout',
      screenshotPath: '/screenshots/spec.cy.ts/shot.png',
      aiEnabled: true,
      options: {},
    })
  })

  it('always forces overwrite=true even if it is passed manually', async () => {
    const { visualTest, screenshot, task } = await loadCommand()

    visualTest('checkout', {
      capture: 'viewport',
      overwrite: false,
    } as any)

    expect(screenshot).toHaveBeenCalledWith('ve-checkout', {
      capture: 'viewport',
      overwrite: true,
      onAfterScreenshot: expect.any(Function),
    })
    expect(task).toHaveBeenCalledWith('visualEvalCompareScreenshots', {
      name: 'checkout',
      screenshotPath: '/screenshots/spec.cy.ts/shot.png',
      aiEnabled: true,
      options: {},
    })
  })

  it('still calls an onAfterScreenshot passed to the command', async () => {
    const globalOnAfterScreenshot = vi.fn()
    const onAfterScreenshot = vi.fn()
    const { visualTest } = await loadCommand({ globalOnAfterScreenshot })

    visualTest('checkout', { onAfterScreenshot })

    expect(onAfterScreenshot).toHaveBeenCalledWith('element', { path: '/screenshots/spec.cy.ts/shot.png' })
    expect(globalOnAfterScreenshot).not.toHaveBeenCalled()
  })

  it('still calls an onAfterScreenshot set through Cypress.Screenshot.defaults', async () => {
    const globalOnAfterScreenshot = vi.fn()
    const { visualTest } = await loadCommand({ globalOnAfterScreenshot })

    visualTest('checkout')

    expect(globalOnAfterScreenshot).toHaveBeenCalledWith('element', { path: '/screenshots/spec.cy.ts/shot.png' })
  })

  it('surfaces the compare failure reason through the command assertion', async () => {
    const { visualTest } = await loadCommand({
      taskResult: { pass: false, reason: 'Visual regression detected' },
    })

    expect(() => visualTest('profile')).toThrow('expected false to be true')
  })
})
