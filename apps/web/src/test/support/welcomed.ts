// A rider who has had the welcome card already, as in every test but those of the card itself, which forget it.
import { beforeEach } from 'vitest'
import { welcomedKey } from '../../welcome/welcome.ts'

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem(welcomedKey, 'yes')
})
