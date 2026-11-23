import { PayloadError } from './errors'

type StreamPair = { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> }

/** Gzip tersedia di Chrome 80+, Safari 16.4+, Firefox 113+; di luar itu payload tidak dikompresi. */
export const isGzipAvailable = (): boolean =>
  typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined'

/**
 * Mengalirkan `input` lewat transformasi dan mengumpulkan keluarannya, berhenti begitu keluaran
 * melewati `maxOutput` (perlindungan terhadap bom kompresi). Tidak memakai Blob/Response.
 */
async function pump(
  stream: StreamPair,
  input: Uint8Array,
  maxOutput: number,
  failure: 'too-large' | 'decompress-failed',
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = stream.writable.getWriter()
  const reader = stream.readable.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  // Penulisan berjalan bersamaan dengan pembacaan agar tidak buntu oleh backpressure.
  const writing = writer.write(new Uint8Array(input)).then(() => writer.close())
  writing.catch(() => undefined)

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.length
      if (total > maxOutput) {
        await reader.cancel().catch(() => undefined)
        throw new PayloadError('too-large')
      }
      chunks.push(value)
    }
    await writing
  } catch (error) {
    if (error instanceof PayloadError) throw error
    throw new PayloadError(failure)
  }

  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

export async function gzipBytes(
  input: Uint8Array,
  maxOutput: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!isGzipAvailable()) throw new PayloadError('compression-unavailable')
  return pump(new CompressionStream('gzip') as StreamPair, input, maxOutput, 'decompress-failed')
}

export async function gunzipBytes(
  input: Uint8Array,
  maxOutput: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!isGzipAvailable()) throw new PayloadError('compression-unavailable')
  return pump(new DecompressionStream('gzip') as StreamPair, input, maxOutput, 'decompress-failed')
}
