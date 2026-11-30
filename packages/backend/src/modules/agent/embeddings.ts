/** Embeddings adapters for the GM Agent semantic retrieval layer. */
export type EmbeddingsClient = {
  embed(inputs: readonly string[], signal?: AbortSignal): Promise<number[][]>;
};

const unavailable = () =>
  Object.assign(new Error("embeddings_unavailable"), { code: "embeddings_unavailable" });
const invalid = () =>
  Object.assign(new Error("invalid_embedding_response"), { code: "invalid_embedding_response" });

/**
 * Corruption-layer client for embeddings APIs, mirroring the chat
 * provider: fetch-based, fixed diagnostic error codes, and never exposing
 * upstream response bodies. The response must carry exactly one nonempty,
 * finite, dimension-homogeneous vector per input, in input order.
 */
export function createMistralEmbeddings(model: string, key: string): EmbeddingsClient {
  return createEmbeddings("https://api.mistral.ai/v1/embeddings", model, key);
}

export function createOpenAIEmbeddings(
  model: string,
  key: string,
  dimensions: number,
): EmbeddingsClient {
  return createEmbeddings("https://api.openai.com/v1/embeddings", model, key, dimensions);
}

function createEmbeddings(
  url: string,
  model: string,
  key: string,
  dimensions?: number,
): EmbeddingsClient {
  return {
    async embed(inputs, signal) {
      const response = await fetch(url, {
        method: "POST",
        signal,
        redirect: "error",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify({ model, input: inputs, dimensions }),
      }).catch(() => {
        throw unavailable();
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw unavailable();
      }
      const data = await response.json().catch(() => {
        throw invalid();
      });
      if (!Array.isArray(data?.data) || data.data.length !== inputs.length) throw invalid();
      const vectors: number[][] = [];
      for (const [position, item] of data.data.entries()) {
        const embedding = item?.embedding;
        const index = dimensions === undefined ? position : item?.index;
        const expectedDimensions = dimensions ?? vectors[0]?.length;
        if (
          !Array.isArray(embedding) ||
          !embedding.length ||
          (expectedDimensions !== undefined && embedding.length !== expectedDimensions) ||
          embedding.some((value) => typeof value !== "number" || !Number.isFinite(value)) ||
          !Number.isInteger(index) ||
          index < 0 ||
          index >= inputs.length ||
          vectors[index]
        )
          throw invalid();
        vectors[index] = embedding.slice();
      }
      return vectors;
    },
  };
}
