/** Pause interrompue par une annulation : un lot annulé ne reste pas bloqué cinq minutes. */
export async function attendre(ms: number, state: { cancelled: boolean }) {
  const fin = Date.now() + ms;
  while (!state.cancelled && Date.now() < fin) {
    await new Promise((r) => setTimeout(r, Math.min(250, fin - Date.now())));
  }
}
