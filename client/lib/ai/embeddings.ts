/** Local sentence embeddings for vault-as-knowledge retrieval.
 *
 *  Runs all-MiniLM-L6-v2 in a web worker (`./embedding-worker`). Inference is
 *  local: note text and chat queries are embedded on this machine. The worker
 *  starts on first use, so users who never wire a vault as knowledge pay
 *  nothing.
 *
 *  The engine ships with the app. The ~22MB model does not: it is fetched from
 *  the HuggingFace hub (`huggingface.co`) the first time {@link embed} runs and
 *  cached after that, so only the first index build needs a connection. */

import type { EmbedReply, EmbedRequest } from "./embedding-worker"

/** Output dimensionality of the embedding model. */
export const EMBED_DIM = 384

/** The model could not be made ready. The message is fit to show a writer. */
export class EmbeddingModelError extends Error {
  constructor(options?: ErrorOptions) {
    super(
      "Couldn't load the model that indexes your notes. It downloads the first time, so check your connection and try again.",
      options,
    )
    this.name = "EmbeddingModelError"
  }
}

interface Waiting {
  resolve: (vectors: number[][]) => void
  reject: (err: Error) => void
}

let worker: Worker | null = null
let nextId = 0
const waiting = new Map<number, Waiting>()

function getWorker(): Worker {
  if (worker) return worker
  const started = new Worker(new URL("./embedding-worker.ts", import.meta.url), { type: "module" })
  started.onmessage = ({ data }: MessageEvent<EmbedReply>) => {
    const request = waiting.get(data.id)
    waiting.delete(data.id)
    if (!request) return
    if ("vectors" in data) return request.resolve(data.vectors)
    const cause = new Error(data.error)
    console.error(`Embedding failed (${data.stage}):`, data.error)
    request.reject(data.stage === "load" ? new EmbeddingModelError({ cause }) : cause)
  }
  // The worker itself failed to start or crashed: fail what is waiting, and
  // start a fresh one next time.
  started.onerror = (event) => {
    console.error("Embedding worker failed:", event.message)
    started.terminate()
    worker = null
    for (const request of waiting.values()) request.reject(new EmbeddingModelError({ cause: event.message }))
    waiting.clear()
  }
  worker = started
  return started
}

/** Embeds a batch of texts into normalised 384-dim vectors.
 *
 *  @param texts - Strings to embed (chunks, or a single query).
 *  @returns One {@link Float32Array} per input, in the same order. Empty input
 *    returns an empty array without loading the model.
 *  @throws {@link EmbeddingModelError} when the model can't be loaded. */
export async function embed(texts: string[]): Promise<Float32Array[]> {
  if (texts.length === 0) return []
  const vectors = await new Promise<number[][]>((resolve, reject) => {
    const id = nextId++
    waiting.set(id, { resolve, reject })
    getWorker().postMessage({ id, texts } satisfies EmbedRequest)
  })
  return vectors.map((row) => Float32Array.from(row))
}

/** Embeds a single text and returns its vector. Convenience over {@link embed}
 *  for the retrieval query path. */
export async function embedOne(text: string): Promise<Float32Array> {
  const [vec] = await embed([text])
  return vec
}

/** Serialises a vector to base64 of its little-endian Float32 buffer, for the
 *  `note_embeddings.vector` TEXT column. */
export function serializeVec(v: Float32Array): string {
  const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength)
  let binary = ""
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}

/** Inverse of {@link serializeVec}: decodes a base64 string back into a
 *  Float32Array. */
export function deserializeVec(s: string): Float32Array {
  const binary = atob(s)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Float32Array(bytes.buffer)
}
