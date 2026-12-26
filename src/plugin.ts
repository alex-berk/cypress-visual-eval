/// <reference types="cypress" />
import fs from 'fs'
import path from 'path'
import { mergeVisualDiffOptions, toPixelmatchOptions } from './options'
import { moveScreenshot } from "./tasks/moveScreenshot"
import { imgDiff } from "./tasks/imgDiff"
import { createProvider } from './providers/factory'
import { buildSystemPrompt } from './providers/prompt'
import type { CompareResult, VisualEvalProvider } from './providers/types'
import type { VisualDiffOptions, VisualEvalPluginOptions } from './types'

type VisualEvalNodeGenerateBaseTaskPayload = {
  name: string
  screenshotPath: string
}

type VisualEvalNodeCompareTaskPayload = {
  name: string
  screenshotPath: string
  aiEnabled: boolean
  options?: VisualDiffOptions
}

export function visualEvalPlugin(
  on: Cypress.PluginEvents,
  config: Cypress.PluginConfigOptions,
  options: VisualEvalPluginOptions = {}
) {
  const cypressScreenshotsFolder = config.screenshotsFolder as string
  const projectRoot = config.projectRoot || process.cwd()
  const resolvedPluginDefaults = resolvePluginDefaults(options, config, projectRoot)
  const screenshotsBaseFolder = path.resolve(projectRoot, options.baselineDir ?? path.join('cypress', 'baseline'))
  const screenshotsEvalFolder = path.resolve(projectRoot, options.screenshotsDir ?? path.join(cypressScreenshotsFolder, 'visualEval'))
  let providerPromise: Promise<VisualEvalProvider | null> | undefined

  function getProvider(): Promise<VisualEvalProvider | null> {
    providerPromise ??= createProvider({
      provider: resolvedPluginDefaults.provider,
      model: resolvedPluginDefaults.model,
      apiKey: resolvedPluginDefaults.apiKey,
      systemPrompt: resolvedPluginDefaults.systemPrompt,
    })

    return providerPromise
  }

  on('task', {
    visualEvalGenerateBase({ name, screenshotPath }: VisualEvalNodeGenerateBaseTaskPayload): string {
      return moveScreenshot(screenshotPath, name, screenshotsBaseFolder)
    },
    async visualEvalCompareScreenshots({ name, screenshotPath, aiEnabled, options: diffOptions }: VisualEvalNodeCompareTaskPayload): Promise<CompareResult> {
      const resolvedDiffOptions = mergeVisualDiffOptions(resolvedPluginDefaults, diffOptions)
      const pixelDiffThreshold = resolvedDiffOptions.pixelDiffThreshold ?? 0
      const pixelmatchOptions = toPixelmatchOptions(resolvedDiffOptions)

      moveScreenshot(screenshotPath, name, screenshotsEvalFolder)
      const { pixelCount, baselineBase64, evalBase64, diffBase64 } =
        imgDiff(name, screenshotsBaseFolder, screenshotsEvalFolder, pixelmatchOptions)
      if (resolvedPluginDefaults.debug) {
        console.log(`[cypress-visual-eval] Detected diff: ${pixelCount}, threshold: ${pixelDiffThreshold}`)
      }
      if (pixelCount === 0) {
        return { pass: true, reason: 'Images are identical' }
      }
      if (pixelCount <= pixelDiffThreshold) {
        return { pass: true, reason: `Detected diff: ${pixelCount} <= threshold ${pixelDiffThreshold}` }
      }
      if (aiEnabled) {
        const provider = await getProvider()
        if (!provider) {
          return { pass: false, reason: 'Difference detected, AI fallback is not configured' }
        }
        const result = await provider.compare(baselineBase64, evalBase64, diffBase64)
        if (resolvedPluginDefaults.debug) {
          console.log(`[cypress-visual-eval] "${name}" — pass: ${result.pass}, reason: ${result.reason}`)
        }
        return result
      }
      return { pass: false, reason: `Diff of ${pixelCount} pixels exceeds threshold of ${pixelDiffThreshold}, AI fallback disabled` }
    }
  })
}

function resolvePluginDefaults(
  options: VisualEvalPluginOptions,
  config: Cypress.PluginConfigOptions,
  projectRoot: string
) {
  const apiKey = options.apiKey || config.env?.AI_VISUAL_API_KEY
  const customPrompt = options.promptPath ? readPromptFile(options.promptPath, projectRoot) : undefined

  return {
    ...options,
    apiKey,
    systemPrompt: buildSystemPrompt(customPrompt),
  }
}

function readPromptFile(promptPath: string, projectRoot: string): string {
  const resolvedPath = path.isAbsolute(promptPath) ? promptPath : path.resolve(projectRoot, promptPath)
  const extension = path.extname(resolvedPath).toLowerCase()

  if (extension !== '.md' && extension !== '.txt') {
    throw new Error(
      `[cypress-visual-eval] Unsupported prompt file "${promptPath}". Only .md and .txt files are supported.`
    )
  }

  try {
    return fs.readFileSync(resolvedPath, 'utf8')
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`[cypress-visual-eval] Failed to read prompt file "${promptPath}": ${message}`)
  }
}
