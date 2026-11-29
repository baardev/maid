import type { HostBridge } from './types'
import { TestBridge } from './testBridge'
import { isTauriRuntime } from './tauriDetect'

/**
 * Pick the desktop host at startup.
 *
 * Each host is a dynamic import guarded by its own runtime probe, so the
 * editor bundle never statically depends on a shell. A Chromium host is
 * another entry in this list — `src/editor` stays unchanged.
 */
async function tryTauriBridge(): Promise<HostBridge | null> {
  if (!isTauriRuntime()) return null
  const { TauriBridge } = await import('./tauriBridge')
  return new TauriBridge()
}

const hostFactories: Array<() => Promise<HostBridge | null>> = [tryTauriBridge]

export async function selectBridge(): Promise<HostBridge> {
  for (const create of hostFactories) {
    const bridge = await create()
    if (bridge) return bridge
  }
  return new TestBridge()
}

export type { HostBridge } from './types'
