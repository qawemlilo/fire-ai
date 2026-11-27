import type { ModelList, ModelOption, ProviderId } from '../../shared/types'
import { getSecret } from '../store/secrets'
import { getSettings } from '../store/settings'
import { DEEPSEEK_URL, PROVIDERS } from './providers'

async function getJson<T>(url: string, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) })
  if (!res.ok) {
    throw new Error(
      res.status === 401 || res.status === 403
        ? 'the API key was rejected'
        : `the provider returned ${res.status}`
    )
  }
  return res.json() as Promise<T>
}

type OpenAiStyle = { data: { id: string }[] }
const ids = (list: OpenAiStyle): ModelOption[] => list.data.map((m) => ({ id: m.id }))

// OpenAI's list mixes chat models with image, audio and embedding models; keep the chat ones.
const OPENAI_CHAT = /^(gpt-|o\d|chatgpt-)/
const OPENAI_NOT_CHAT = /audio|realtime|tts|transcribe|image|embedding|instruct|moderation|search/

/** Asks the provider which models this account can use. */
async function fetchModels(provider: ProviderId, apiKey: string): Promise<ModelOption[]> {
  switch (provider) {
    case 'anthropic': {
      const list = await getJson<{ data: { id: string; display_name: string }[] }>(
        'https://api.anthropic.com/v1/models?limit=100',
        { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
      )
      return list.data.map((m) => ({ id: m.id, name: m.display_name }))
    }
    case 'openai': {
      const list = await getJson<OpenAiStyle>('https://api.openai.com/v1/models', {
        Authorization: `Bearer ${apiKey}`
      })
      return ids(list).filter((m) => OPENAI_CHAT.test(m.id) && !OPENAI_NOT_CHAT.test(m.id))
    }
    case 'google': {
      const list = await getJson<{
        models: { name: string; displayName: string; supportedGenerationMethods?: string[] }[]
      }>('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
        'x-goog-api-key': apiKey
      })
      return list.models
        .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
        .filter((m) => m.name.includes('gemini'))
        .map((m) => ({ id: m.name.replace(/^models\//, ''), name: m.displayName }))
    }
    case 'deepseek':
      return ids(
        await getJson<OpenAiStyle>(`${DEEPSEEK_URL}/models`, { Authorization: `Bearer ${apiKey}` })
      )
    case 'ollama':
      // Lists the models installed on this machine.
      return ids(await getJson<OpenAiStyle>(`${getSettings().ollamaBaseUrl}/models`))
  }
}

/**
 * The models to offer in Settings: the provider's live list when it can be fetched,
 * otherwise a short built-in list with a note saying why.
 */
export async function listModels(provider: ProviderId): Promise<ModelList> {
  const { name, recommended, fallbackModels } = PROVIDERS[provider]
  const fallback = (note: string): ModelList => ({
    models: fallbackModels.map((id) => ({ id })),
    recommended,
    live: false,
    note
  })

  const apiKey = provider === 'ollama' ? '' : getSecret(`apiKey.${provider}`)
  if (provider !== 'ollama' && !apiKey) {
    return fallback(`Common ${name} models. Add your API key to see every model on your account.`)
  }
  try {
    const models = await fetchModels(provider, apiKey ?? '')
    models.sort((a, b) => a.id.localeCompare(b.id))
    if (provider === 'ollama' && models.length === 0) {
      return fallback('Ollama has no models installed. Run "ollama pull llama3.3" to add one.')
    }
    return { models, recommended, live: true }
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err)
    return fallback(
      provider === 'ollama'
        ? 'Could not reach Ollama at the address below. Is it running?'
        : `Could not load the list from ${name} (${why}). Showing common models.`
    )
  }
}
