const CHUNK_SIZE = 0x8000

/**
 * Encodes bytes as base64, in the browser as well as in Node.
 *
 * Chunked rather than `String.fromCharCode(...bytes)`: spreading a multi-megabyte
 * array into an argument list overflows the call stack.
 */
export const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = ''

  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK_SIZE))
  }

  return btoa(binary)
}

/**
 * Encodes the UTF-8 bytes of `text` as base64. `btoa(text)` alone throws on
 * characters outside Latin-1 and encodes the Icelandic letters as Latin-1.
 */
export const textToBase64 = (text: string): string =>
  bytesToBase64(new TextEncoder().encode(text))
