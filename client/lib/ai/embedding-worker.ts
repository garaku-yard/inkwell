/** Runs the embedding model off the main thread, so indexing a note never
 *  holds up typing. Talks to `./embeddings`; nothing else should import it. */

import { env, pipeline } from "@huggingface/transformers"

export interface EmbedRequest {
  id: number
  texts: string[]
}

/** `stage` says what failed: getting the model ready, or running it. */
export type EmbedReply =
  | { id: number; vectors: number[][] }
  | { id: number; error: string; stage: "load" | "run" }

/** HuggingFace model id. all-MiniLM-L6-v2 emits 384-dim normalised vectors. */
const MODEL_ID = "Xenova/all-MiniLM-L6-v2"

/** Passages per model run. A long note in one run would need memory for all of
 *  it at once. */
const BATCH = 16

type Extractor = (
  texts: string[],
  opts: { pooling: "mean"; normalize: boolean },
) => Promise<{ tolist(): number[][] }>

let loading: Promise<Extractor> | null = null

function getExtractor(): Promise<Extractor> {
  loading ??= (async () => {
    // Models come from the HuggingFace hub; there are no app-bundled ones.
    env.allowLocalModels = false
    // The library points the ONNX engine at a CDN, which the desktop security
    // policy blocks. Without a path it uses the copy the app ships.
    if (env.backends.onnx.wasm) env.backends.onnx.wasm.wasmPaths = undefined
    return (await pipeline("feature-extraction", MODEL_ID)) as unknown as Extractor
  })()
  // A failed load, such as a dropped download, must not stick.
  loading.catch(() => { loading = null })
  return loading
}

const reply = (message: EmbedReply) => self.postMessage(message)
const reason = (err: unknown) => (err instanceof Error ? err.message : String(err))

self.onmessage = async ({ data: { id, texts } }: MessageEvent<EmbedRequest>) => {
  let extractor: Extractor
  try {
    extractor = await getExtractor()
  } catch (err) {
    return reply({ id, error: reason(err), stage: "load" })
  }
  try {
    const vectors: number[][] = []
    for (let i = 0; i < texts.length; i += BATCH) {
      const output = await extractor(texts.slice(i, i + BATCH), { pooling: "mean", normalize: true })
      vectors.push(...output.tolist())
    }
    reply({ id, vectors })
  } catch (err) {
    reply({ id, error: reason(err), stage: "run" })
  }
}
