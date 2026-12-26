import "./cypress"
import { splitVisualTestOptions } from './options'
import type { VisualScreenshotOptions, VisualTestOptions } from "./types"

// Cypress decides the folder from the set of specs being run, so use the path it reports.
function takeScreenshot(name: string, options: VisualScreenshotOptions, onSaved: (screenshotPath: string) => void) {
  // A per-call callback replaces the one from Cypress.Screenshot.defaults(), so call it ourselves.
  const userCallback = options.onAfterScreenshot ?? (Cypress.Screenshot as any).getConfig?.().onAfterScreenshot
  let screenshotPath = ''

  cy.screenshot(name, {
    ...options,
    overwrite: true,
    onAfterScreenshot($el, details) {
      screenshotPath = details.path
      userCallback?.($el, details)
    },
  })
  cy.then(() => onSaved(screenshotPath))
}

Cypress.Commands.add('visualTest', (name: string, options?: VisualTestOptions) => {
  const { diffOptions, screenshotOptions } = splitVisualTestOptions(options)
  const generateBaseline = Cypress.expose('GENERATE_BASELINE') === 'TRUE'
  const aiEnabled = Cypress.expose('VISUAL_EVAL_AI_DISABLED') !== 'TRUE'

  if (generateBaseline) {
    takeScreenshot(name, screenshotOptions, (screenshotPath) => {
      cy.task('visualEvalGenerateBase', { name, screenshotPath })
    })
  } else {
    takeScreenshot(`ve-${name}`, screenshotOptions, (screenshotPath) => {
      cy.task<{ pass: boolean; reason: string }>('visualEvalCompareScreenshots', { name, screenshotPath, aiEnabled, options: diffOptions })
        .then(({ pass, reason }) => {
          expect(pass, reason + '\n').to.be.true
        })
    })
  }
})

export { }
