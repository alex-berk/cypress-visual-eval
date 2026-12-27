# cypress-visual-eval

[![npm version](https://img.shields.io/npm/v/cypress-visual-eval?style=flat-square&color=blue)](https://www.npmjs.com/package/cypress-visual-eval)
[![CI](https://img.shields.io/github/actions/workflow/status/alex-berk/cypress-visual-eval/ci.yml?style=flat-square&label=CI)](https://github.com/alex-berk/cypress-visual-eval/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/cypress-visual-eval?style=flat-square)](LICENSE)

Visual regression testing for Cypress. `cy.visualTest()` compares a screenshot with a stored baseline using [pixelmatch](https://github.com/mapbox/pixelmatch). If more pixels changed than you allow, a vision model reviews the baseline, the screenshot and the diff image, and returns pass or fail with a reason.

![Three columns. Baseline: the stored screenshot of a card. Layout shift: the panel moved up 3 pixels, pixel diff 12,273. Bug: the card is clipped on the right, pixel diff 471. Under each change is its diff map.](docs/visual-diff-example.png)

Each screenshot is compared with the baseline at pixelmatch's default `threshold` of `0.1`. The diff map marks what changed: red pixels are counted, and yellow ones are treated as anti-aliasing and skipped. The picture shows one card, and the counts are for the full page. All three pages are in the [demo app](https://github.com/alex-berk/testing-demo-vue-dashboard), at `/baseline`, `/shift` and `/crop`.

The harmless shift changes more pixels than the bug, so no `pixelDiffThreshold` value passes the shift and fails the bug. The model review handles this case: in the demo app, `gpt-6-luna` accepts the shift and rejects the clipped card.

```js
it('renders the checkout page correctly', () => {
  cy.visit('/checkout')
  cy.visualTest('checkout-page')
})
```

## How it works

1. `cy.visualTest('name')` takes a screenshot with `cy.screenshot()`.
2. A Cypress task compares it with the baseline using pixelmatch and counts the changed pixels.
3. If the count is at or below `pixelDiffThreshold` (default `0`), the test passes without an AI call.
4. Otherwise the baseline, the screenshot and the diff image are sent to the model.
5. The model returns `{ pass: boolean, reason: string }`. `pass` decides the test, and `reason` is the assertion message.

## Design notes

- The pixel diff is the primary check and is deterministic. The model is a fallback, and a review takes [about 4,000 input and 300 output tokens](#token-usage).
- The built-in prompt tells the model to fail the test when it is unsure. A response that is not valid JSON in the expected shape also fails the test.
- Built-in providers have no default model, so a plugin update cannot change which model reviews your tests.
- `VISUAL_EVAL_AI_DISABLED=TRUE` skips the model and leaves a plain pixel diff.
- A [custom provider](#custom-provider), for example for a local model, is a class with a single `compare()` method.

## Testing

- Unit tests (Vitest) run on Node 18, 20, 22 and 24.
- The mutation score (Stryker) is about 90%. The provider SDK wrappers are excluded.
- On pull requests, CI packs the plugin, installs it in the demo app and runs it in Cypress against a live model. One test expects the model to accept the 3-pixel shift, another expects it to reject a page with missing content.
- Releases are published to npm from GitHub Actions with trusted publishing and provenance.

## Installation

```bash
npm install -D cypress-visual-eval
```

This plugin expects Cypress `15.10+`.

Then add the SDK of the provider you use. Each one is an optional peer dependency:

```bash
npm install -D @anthropic-ai/sdk      # claude
npm install -D openai                 # openai
npm install -D @google/genai          # gemini
```

## Setup

### 1. Register the plugin

In `cypress.config.js`:

```js
import { defineConfig } from 'cypress'
import { visualEvalPlugin } from 'cypress-visual-eval'

export default defineConfig({
  e2e: {
    setupNodeEvents(on, config) {
      visualEvalPlugin(on, config, {
        provider: 'claude',          // 'claude' | 'openai' | 'gemini'
        model: 'your-model-id',      // required for built-in providers, see Providers
        baselineDir: 'cypress/baseline', // optional, this is the default
        promptPath: 'cypress/prompts/visual-eval.md', // optional custom prompt file
      })
    }
  }
})
```

### 2. Import the command

In `cypress/support/e2e.js`:

```js
import 'cypress-visual-eval/commands'
```

TypeScript users get the `cy.visualTest(...)` command typing from that import automatically. No extra `declare global` block is needed.

The command runtime uses `Cypress.expose()` for flags such as baseline generation and AI-disable mode.

### 3. Add your API key

For local development, add to `cypress.env.json` (this file should be in `.gitignore`):

```json
{
  "AI_VISUAL_API_KEY": "your-api-key-here"
}
```

For CI, set it as an environment variable in your pipeline.

The plugin resolves credentials in this order:

- `apiKey` passed directly to `visualEvalPlugin(...)`
- `AI_VISUAL_API_KEY` from Cypress env (for example, from `cypress.env.json`)
- `AI_VISUAL_API_KEY` from the process environment
- provider-specific process env var (`ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `GEMINI_API_KEY`)
- throws a clear error if none are set

### 4. Add the scripts

In your project's `package.json`:

```json
"scripts": {
  "cy:generate-base": "cypress run -x GENERATE_BASELINE=TRUE",
  "cy:no-ai": "cypress run -x VISUAL_EVAL_AI_DISABLED=TRUE"
}
```

- `cy:generate-base` — run this first to create initial baseline images, and run it again after intentional UI changes. This overwrites baselines without comparing them. To update only some, run `npm run cy:generate-base -- --spec "path/to/spec.cy.js"`, and review the image diff before committing.
- `cy:no-ai` — run with pixel diff only, AI fallback disabled. Useful for fast local checks or when you want deterministic results only.

## Usage

### First run

Before normal visual assertions can pass, you need baseline images to compare against. Run your visual tests once in baseline-generation mode to create them:

```bash
npm run cy:generate-base
```

Commit the generated baseline images (usually `cypress/baseline/`) if you want the same reference set in CI and across your team. Font rendering can differ between operating systems (for example, macOS and Linux CI), so generate baselines in the same environment you compare in, especially when using `cy:no-ai`.

### Example

Once baselines exist, `cy.visualTest(...)` compares the current screenshot to the stored baseline:

```js
it('renders the checkout page correctly', () => {
  cy.visit('/checkout')
  cy.get('[data-cy=summary]').should('be.visible')
  cy.visualTest('checkout-page')
})
```

### Options

Pass one flat options object as the second argument to `cy.visualTest(...)`. Every option is optional.

| Option | Default | What it does |
|--------|---------|--------------|
| `pixelDiffThreshold` | `0` | The plugin's own threshold: how many changed pixels are allowed before the test fails or falls back to AI |
| Any [`cy.screenshot()` option](https://docs.cypress.io/api/commands/screenshot) | Cypress defaults | Passed to Cypress, for example `capture`, `clip` or `blackout` |
| `threshold`, `includeAA`, `alpha`, `aaColor`, `diffColor`, `diffColorAlt`, `diffMask` | pixelmatch defaults | Passed to [pixelmatch](https://github.com/mapbox/pixelmatch#api) |

```js
cy.visualTest('checkout-page', {
  pixelDiffThreshold: 8,
  capture: 'viewport',
  clip: { x: 0, y: 0, width: 400, height: 300 },
  blackout: ['[data-cy=clock]'],
  threshold: 0.2,
  includeAA: true,
  diffMask: true,
  diffColor: [0, 255, 0],
})
```

`overwrite` is always forced to `true` so repeated runs keep writing to deterministic screenshot paths.

Plugin setup can also define global defaults for `pixelDiffThreshold` and any supported `pixelmatch` options. Per-test command options override those defaults for that run.

## Providers

| Provider | Available models | Env variable |
|----------|------------------|--------------|
| `claude` | [Claude models](https://platform.claude.com/docs/en/models/overview) | `AI_VISUAL_API_KEY` or `ANTHROPIC_API_KEY` |
| `openai` | [OpenAI models](https://developers.openai.com/api/docs/models) | `AI_VISUAL_API_KEY` or `OPENAI_API_KEY` |
| `gemini` | [Gemini models](https://ai.google.dev/gemini-api/docs/models) | `AI_VISUAL_API_KEY` or `GEMINI_API_KEY` |

Built-in providers have no default model. Set `model` in plugin setup to a model that accepts image input:

```js
visualEvalPlugin(on, config, {
  provider: 'claude',
  model: 'your-model-id',
})
```

### Custom prompts

By default, the plugin uses its built-in visual evaluation guidance. To customize the AI reviewer, point `promptPath` at a `.md` or `.txt` file in plugin setup:

```js
visualEvalPlugin(on, config, {
  provider: 'openai',
  model: 'your-model-id',
  promptPath: 'cypress/prompts/checkout-review.md',
})
```

Your file replaces the built-in guidance. The plugin still adds the description of the three images and the JSON-only response rules, so your prompt should cover what to judge, not how to format the answer.

<details>
<summary>How <code>promptPath</code> works, an example prompt and writing tips</summary>

- Supports `.md` and `.txt` files only
- Relative paths resolve from the Cypress project root
- Absolute paths are also supported
- If `promptPath` is omitted, the built-in default prompt is used
- If the file is missing, unreadable, or uses the wrong extension, plugin setup fails immediately with a clear error

Example `cypress/prompts/checkout-review.md`:

```md
Review this UI diff like a strict product designer.

Fail when:
- typography or spacing changes are visible
- primary actions shift position or change emphasis
- icons, logos, or illustrations are missing or distorted
- content looks clipped, wrapped badly, or visually unbalanced

Pass only when the difference is clearly harmless rendering noise.

Prefer failing when the change might be user-noticeable.
```

Tips:

- Describe what kinds of regressions matter most for your product
- Explain when the model should be strict versus lenient
- Keep the instructions focused on visual judgment
- Do not include JSON schema or formatting instructions, because the plugin adds those automatically

</details>

### Custom provider

Pass your own class instance instead of a provider name (`model` is not needed):

```js
import { visualEvalPlugin } from 'cypress-visual-eval'
import { MyCustomProvider } from './myCustomProvider'

visualEvalPlugin(on, config, {
  provider: new MyCustomProvider(),
})
```

Custom provider instances are supported only in `visualEvalPlugin(...)`.

The interface your class must implement:

```ts
interface VisualEvalProvider {
  compare(
    baselineBase64: string,
    screenshotBase64: string,
    diffBase64?: string,  // only present when pixel diff > 0
  ): Promise<{ pass: boolean; reason: string }>
}
```

## Token usage

In our tests with OpenAI `gpt-6-luna`, an AI review averaged about 4,000 input and 300 output tokens with 1280×738 screenshots. Screenshots that match, or differ by no more than `pixelDiffThreshold`, make no AI call.

## Security

- Never commit `cypress.env.json` — add it to `.gitignore`
- Never put API keys in `cypress.config.js`
- In CI, always use secrets/environment variables

Baseline images (`cypress/baseline/`) should generally be committed to git — this ensures the whole team and CI share the same reference images. If you choose not to commit them, every environment will need to generate its own baselines before running tests.

## Contributing

```bash
git clone https://github.com/alex-berk/cypress-visual-eval.git
cd cypress-visual-eval
npm install
npm run build:watch
```

Mutation testing is configured with Stryker and the Vitest runner:

```bash
npm run test:coverage
npm run test:mutation:dry-run
npm run test:mutation
```

Vitest coverage reports are written to `coverage/`.
Stryker mutation reports are written to `reports/mutation/`.

## Credits

Pixel comparison is powered by [pixelmatch](https://github.com/mapbox/pixelmatch) by Mapbox. PNG image loading and writing is handled by [pngjs](https://github.com/pngjs/pngjs).

Built by [Alex Berkovich](https://www.linkedin.com/in/alex-berkovich), QA automation engineer.
