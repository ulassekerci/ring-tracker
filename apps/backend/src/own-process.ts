import { spawn } from 'node:child_process'

/**
 * Runs a command as its own process, with this one's environment, its output going where this one's goes.
 * It gives what went wrong, or null when the process ended well. It never throws: a process that crashes, or
 * that can't be started, doesn't reach this one.
 */
export function inOwnProcess(command: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    const notStarted = (error: Error) => resolve(`it couldn't be started: ${error.message}`)
    try {
      const child = spawn(command, args, { stdio: 'inherit' })
      child.once('error', notStarted)
      child.once('exit', (code, signal) => {
        if (code === 0) resolve(null)
        else resolve(signal ? `it was ended by ${signal}` : `it exited with code ${code}`)
      })
    } catch (error) {
      // Some starts fail at once, such as one the machine has no memory for.
      notStarted(error instanceof Error ? error : new Error(String(error)))
    }
  })
}
