'use client'

import { useEffect, useState } from 'react'
import { useReducedMotion as useMotionReducedMotion } from 'motion/react'

/**
 * Like motion's useReducedMotion, but false on the server and on the first
 * client render, so the hydrated markup matches what the server sent. The
 * reader's preference takes effect right after mount.
 */
export function useReducedMotion(): boolean {
  const reduced = useMotionReducedMotion()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  return mounted ? !!reduced : false
}
