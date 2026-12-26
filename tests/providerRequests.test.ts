import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ClaudeProvider } from '../src/providers/claude'
import { OpenAIProvider } from '../src/providers/openai'

const { claudeCreate, openaiCreate } = vi.hoisted(() => ({
  claudeCreate: vi.fn(),
  openaiCreate: vi.fn(),
}))

vi.mock('@anthropic-ai/sdk', () => ({
  default: class { messages = { create: claudeCreate } },
}))
vi.mock('openai', () => ({
  default: class { chat = { completions: { create: openaiCreate } } },
}))

const answer = '{"pass": true, "reason": "ok"}'

beforeEach(() => {
  vi.resetAllMocks()
})

describe('ClaudeProvider', () => {
  const compare = () => new ClaudeProvider('key', undefined, 'test-model').compare('base', 'current', 'diff')

  it('reads the answer when a thinking block comes first', async () => {
    claudeCreate.mockResolvedValue({
      content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: answer }],
    })

    expect(await compare()).toEqual({ pass: true, reason: 'ok' })
  })

  it('reads the answer when there is no thinking block', async () => {
    claudeCreate.mockResolvedValue({ content: [{ type: 'text', text: answer }] })

    expect(await compare()).toEqual({ pass: true, reason: 'ok' })
  })

  it('fails the comparison when the response has no text', async () => {
    claudeCreate.mockResolvedValue({ content: [{ type: 'thinking', thinking: '' }] })

    const result = await compare()
    expect(result.pass).toBe(false)
    expect(result.reason).toContain('Could not parse AI response')
  })

  it('leaves room for thinking in the token limit', async () => {
    claudeCreate.mockResolvedValue({ content: [{ type: 'text', text: answer }] })
    await compare()

    expect(claudeCreate).toHaveBeenCalledWith(expect.objectContaining({ model: 'test-model', max_tokens: 16000 }))
  })
})

describe('OpenAIProvider', () => {
  it('sends max_completion_tokens instead of the deprecated max_tokens', async () => {
    openaiCreate.mockResolvedValue({ choices: [{ message: { content: answer } }] })
    const result = await new OpenAIProvider('key', undefined, 'test-model').compare('base', 'current', 'diff')

    expect(result).toEqual({ pass: true, reason: 'ok' })
    const request = openaiCreate.mock.calls[0][0]
    expect(request).toMatchObject({ model: 'test-model', max_completion_tokens: 16000 })
    expect(request).not.toHaveProperty('max_tokens')
  })
})
