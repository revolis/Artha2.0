"use client"

import React, { useEffect, useId, useMemo, useRef, useState } from "react"
import { motion, useReducedMotion } from "motion/react"

import { cn } from "@/lib/utils"

interface DotPatternProps extends React.SVGProps<SVGSVGElement> {
  width?: number
  height?: number
  x?: number
  y?: number
  cx?: number
  cy?: number
  cr?: number
  className?: string
  glow?: boolean
}

export function DotPattern({
  width = 16,
  height = 16,
  x = 0,
  y = 0,
  cx = 1,
  cy = 1,
  cr = 1,
  className,
  glow = false,
  ...props
}: DotPatternProps) {
  const id = useId()
  const prefersReducedMotion = useReducedMotion()
  const shouldGlow = glow && !prefersReducedMotion
  const safeWidth = width > 0 ? width : 16
  const safeHeight = height > 0 ? height : 16

  const containerRef = useRef<SVGSVGElement>(null)
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 })

  useEffect(() => {
    if (!shouldGlow) return
    const el = containerRef.current
    if (!el) return

    const updateDimensions = () => {
      const rect = el.getBoundingClientRect()
      setDimensions({ width: rect.width, height: rect.height })
    }

    updateDimensions()
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(updateDimensions)
        : null
    observer?.observe(el)
    window.addEventListener("resize", updateDimensions)
    return () => {
      observer?.disconnect()
      window.removeEventListener("resize", updateDimensions)
    }
  }, [shouldGlow])

  const dots = useMemo(() => {
    if (!shouldGlow || dimensions.width <= 0 || dimensions.height <= 0) {
      return []
    }
    const cols = Math.ceil(dimensions.width / safeWidth)
    const rows = Math.ceil(dimensions.height / safeHeight)
    const count = Math.min(cols * rows, 2000)
    return Array.from({ length: count }, (_, i) => {
      const col = i % cols
      const row = Math.floor(i / cols)
      // Deterministic pseudo-random timing avoids render-time Math.random() churn.
      const seed =
        Math.sin((col + 1) * 12.9898 + (row + 1) * 78.233) * 43758.5453
      const frac = seed - Math.floor(seed)
      return {
        x: col * safeWidth + cx + x,
        y: row * safeHeight + cy + y,
        delay: frac * 5,
        duration: ((frac * 17) % 3) + 2,
      }
    })
  }, [
    shouldGlow,
    dimensions.width,
    dimensions.height,
    safeWidth,
    safeHeight,
    cx,
    cy,
    x,
    y,
  ])

  // Fast static path: one GPU-composited SVG <pattern> instead of thousands of
  // individual <motion.circle> DOM nodes.
  if (!shouldGlow) {
    return (
      <svg
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 h-full w-full text-neutral-400/80",
          className
        )}
        {...props}
      >
        <defs>
          <pattern
            id={`${id}-pattern`}
            width={safeWidth}
            height={safeHeight}
            patternUnits="userSpaceOnUse"
            patternContentUnits="userSpaceOnUse"
            x={x}
            y={y}
          >
            <circle cx={cx} cy={cy} r={cr} fill="currentColor" />
          </pattern>
        </defs>
        <rect
          width="100%"
          height="100%"
          strokeWidth={0}
          fill={`url(#${id}-pattern)`}
        />
      </svg>
    )
  }

  return (
    <svg
      ref={containerRef}
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 h-full w-full text-neutral-400/80",
        className
      )}
      {...props}
    >
      <defs>
        <radialGradient id={`${id}-gradient`}>
          <stop offset="0%" stopColor="currentColor" stopOpacity="1" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>
      {dots.map((dot) => (
        <motion.circle
          key={`${dot.x}-${dot.y}`}
          cx={dot.x}
          cy={dot.y}
          r={cr}
          fill={`url(#${id}-gradient)`}
          initial={{ opacity: 0.4, scale: 1 }}
          animate={{ opacity: [0.4, 1, 0.4], scale: [1, 1.5, 1] }}
          transition={{
            duration: dot.duration,
            repeat: Infinity,
            repeatType: "reverse",
            delay: dot.delay,
            ease: "easeInOut",
          }}
        />
      ))}
    </svg>
  )
}
