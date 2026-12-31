/** Turns the provider's base64 answer into a file that is then checked like any other upload. */
export function fileFromBase64({ mime, data }: { mime: string; data: string }): Blob {
  return new Blob([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], { type: mime });
}
