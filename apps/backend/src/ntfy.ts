/**
 * Sends a message to the user's phone through ntfy, at the address with its topic that `NTFY_URL` names, and
 * prints it. With no address it only prints it, as not sent. It throws when ntfy can't be reached or doesn't
 * take the message.
 */
export async function sendToNtfy(url: string | undefined, message: string): Promise<void> {
  if (!url) return void console.log(`Not sent, as NTFY_URL is not set: ${message}`)
  const response = await fetch(url, { method: 'POST', body: message, signal: AbortSignal.timeout(10_000) }).catch(
    (error: Error) => {
      throw new Error(`ntfy can't be reached: ${error.cause instanceof Error ? error.cause.message : error.message}`)
    },
  )
  if (!response.ok) throw new Error(`ntfy answered with ${response.status}: ${await response.text()}`)
  console.log(`Sent to ntfy: ${message}`)
}
