/** Lit une réponse NDJSON (une ligne JSON par évènement) au fil de l'eau. */
export async function readNdjson<T>(body: ReadableStream<Uint8Array>, onEvent: (evt: T) => void): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let tampon = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    tampon += decoder.decode(value, { stream: true });
    let i: number;
    while ((i = tampon.indexOf("\n")) >= 0) {
      const ligne = tampon.slice(0, i).trim();
      tampon = tampon.slice(i + 1);
      if (ligne) onEvent(JSON.parse(ligne) as T);
    }
  }
  if (tampon.trim()) onEvent(JSON.parse(tampon) as T);
}
