import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { LanguageModel, Tool } from 'ai'
import type { ProviderId } from '../../shared/types'
import { getSecret } from '../store/secrets'
import { getSettings } from '../store/settings'

export const DEEPSEEK_URL = 'https://api.deepseek.com'

interface ProviderInfo {
  name: string
  /** Highlighted in Settings and used as the default model. */
  recommended: string
  /** Shown when the provider's live model list cannot be fetched (no key yet, or offline). */
  fallbackModels: string[]
}

/**
 * Everything the app knows about each AI provider. To add one: add its id to ProviderId,
 * an entry here, a case in getModel() and in ai/models.ts, and a name in Settings.tsx.
 */
export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  anthropic: {
    name: 'Anthropic',
    recommended: 'claude-opus-5-5',
    fallbackModels: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2']
  },
  openai: {
    name: 'OpenAI',
    recommended: 'gpt-5',
    fallbackModels: ['gpt-5', 'gpt-5-mini']
  },
  google: {
    name: 'Google',
    recommended: 'gemini-2.5-pro',
    fallbackModels: ['gemini-2.5-pro', 'gemini-2.5-flash']
  },
  deepseek: {
    name: 'DeepSeek',
    recommended: 'deepseek-chat',
    fallbackModels: ['deepseek-chat', 'deepseek-reasoner']
  },
  ollama: {
    name: 'Ollama',
    recommended: 'llama3.3',
    fallbackModels: []
  }
}

export function getModel(): LanguageModel {
  const { provider, models, ollamaBaseUrl } = getSettings()
  const { name } = PROVIDERS[provider]
  const model = models[provider]
  if (!model) throw new Error(`Choose a model for ${name} in Settings.`)

  if (provider === 'ollama') {
    return createOpenAICompatible({ name: 'ollama', baseURL: ollamaBaseUrl })(model)
  }

  const apiKey = getSecret(`apiKey.${provider}`)
  if (!apiKey) throw new Error(`Add your ${name} API key in Settings to start chatting.`)

  switch (provider) {
    case 'anthropic':
      return createAnthropic({ apiKey })(model)
    case 'openai':
      return createOpenAI({ apiKey })(model)
    case 'google':
      return createGoogleGenerativeAI({ apiKey })(model)
    case 'deepseek':
      // DeepSeek's API follows the OpenAI format.
      return createOpenAICompatible({ name: 'deepseek', baseURL: DEEPSEEK_URL, apiKey })(model)
  }
}

/** Providers whose API can search the web itself, with the key the user already gave. */
const SEARCHES: ProviderId[] = ['anthropic', 'openai', 'google']

/** Whether the selected provider can search the web by itself right now. */
export function providerSearches(): boolean {
  const { provider } = getSettings()
  return SEARCHES.includes(provider) && Boolean(getSecret(`apiKey.${provider}`))
}

/**
 * The selected provider's own web search, which runs on the provider's side, or null if it
 * has none (DeepSeek, Ollama) or no key is set.
 */
export function providerSearchTool(): Tool | null {
  if (!providerSearches()) return null
  const { provider } = getSettings()
  const apiKey = getSecret(`apiKey.${provider}`)
  switch (provider) {
    case 'anthropic':
      return createAnthropic({ apiKey }).tools.webSearch_20250305({
        maxUses: 4,
        // Lets results favour shops and news where the user is.
        userLocation: {
          type: 'approximate',
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
        }
      })
    case 'openai':
      return createOpenAI({ apiKey }).tools.webSearch({})
    case 'google':
      return createGoogleGenerativeAI({ apiKey }).tools.googleSearch({})
    default:
      return null
  }
}
