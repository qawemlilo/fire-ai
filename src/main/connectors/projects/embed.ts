import { app } from 'electron'
import { join } from 'path'

// Turns text into vectors that are close together when the texts mean much the same, with a
// small model that runs on this machine: nothing of a file leaves it. The model's files (about
// 35 MB) are fetched once from Hugging Face, the first time something is embedded, and kept in
// the app's data folder.

/** The model, also stored with every vector: vectors of different models cannot be compared. */
export const EMBED_MODEL = 'Xenova/bge-small-en-v1.5'

/** What this model wants in front of a question, though not in front of the passages searched. */
const QUERY_PREFIX = 'Represent this sentence for searching relevant passages: '

type Extractor = (
  texts: string[],
  options: { pooling: 'cls'; normalize: boolean }
) => Promise<{ data: Float32Array; dims: number[] }>

let loading: Promise<Extractor> | null = null

function extractor(): Promise<Extractor> {
  loading ??= (async () => {
    // The library is an ES module, so it is loaded on first use rather than at start-up.
    const { env, pipeline } = await import('@huggingface/transformers')
    env.cacheDir = join(app.getPath('userData'), 'models')
    const pipe = await pipeline('feature-extraction', EMBED_MODEL, { dtype: 'q8' })
    return pipe as unknown as Extractor
  })().catch((err) => {
    // Tried again the next time it is needed, e.g. once there is a connection to fetch it.
    loading = null
    throw err
  })
  return loading
}

/** One vector of unit length per text, in order. Throws if the model cannot be loaded. */
export async function embed(texts: string[], kind: 'passage' | 'query'): Promise<Float32Array[]> {
  const run = await extractor()
  const out: Float32Array[] = []
  // A few at a time, so a long file does not hold a great deal of memory at once.
  for (let at = 0; at < texts.length; at += 8) {
    const batch = texts.slice(at, at + 8).map((t) => (kind === 'query' ? QUERY_PREFIX + t : t))
    const res = await run(batch, { pooling: 'cls', normalize: true })
    const size = res.dims[res.dims.length - 1]
    for (let n = 0; n < batch.length; n++) out.push(res.data.slice(n * size, (n + 1) * size))
  }
  return out
}
