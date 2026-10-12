import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { onTestFinished } from 'vitest'

/**
 * A stand-in for ntfy, on a free local port until the test finishes. `url` is its address with a topic, as
 * `NTFY_URL` names ntfy's, and `messages` takes each message posted to that topic. It answers with `status`.
 */
export async function ntfyStandIn({ status = 200 } = {}): Promise<{ url: string; messages: string[] }> {
  const topic = '/ring-test'
  const messages: string[] = []
  const server = createServer((request, response) => {
    let body = ''
    request.setEncoding('utf8')
    request.on('data', (chunk: string) => (body += chunk))
    request.on('end', () => {
      if (request.method !== 'POST' || request.url !== topic) return void response.writeHead(404).end()
      if (status === 200) messages.push(body)
      response.writeHead(status).end(status === 200 ? '{}' : 'the stand-in refuses it')
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  onTestFinished(() => {
    server.closeAllConnections()
    server.close()
  })
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}${topic}`, messages }
}
