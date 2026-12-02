"use client"

import React, { useCallback, useEffect, useRef } from "react"

import { cn } from "@/lib/utils"

type WWavePathProps = React.ComponentProps<"div">

const lerp = (a: number, b: number, t: number) => a * (1 - t) + b * t

export default function WavePath({ className, ...props }: WWavePathProps) {
  const path = useRef<SVGPathElement>(null)
  const progressRef = useRef(0)
  const xRef = useRef(0.2)
  const timeRef = useRef(Math.PI / 2)
  const reqIdRef = useRef<number | null>(null)

  const setPath = useCallback((progress: number) => {
    const width = window.innerWidth * 0.7
    if (path.current) {
      path.current.setAttributeNS(
        null,
        "d",
        `M0 100 Q${width * xRef.current} ${100 + progress * 0.6}, ${width} 100`
      )
    }
  }, [])

  useEffect(() => {
    setPath(progressRef.current)
    return () => {
      if (reqIdRef.current !== null) {
        cancelAnimationFrame(reqIdRef.current)
        reqIdRef.current = null
      }
    }
  }, [setPath])

  const resetAnimation = () => {
    timeRef.current = Math.PI / 2
    progressRef.current = 0
  }

  const manageMouseEnter = () => {
    if (reqIdRef.current !== null) {
      cancelAnimationFrame(reqIdRef.current)
      reqIdRef.current = null
      resetAnimation()
    }
  }

  const manageMouseMove = (e: React.MouseEvent) => {
    const { movementY, clientX } = e
    if (path.current) {
      const pathBound = path.current.getBoundingClientRect()
      if (pathBound.width > 0) {
        xRef.current = (clientX - pathBound.left) / pathBound.width
      }
      progressRef.current += movementY
      setPath(progressRef.current)
    }
  }

  const animateOut = () => {
    const newProgress = progressRef.current * Math.sin(timeRef.current)
    progressRef.current = lerp(progressRef.current, 0, 0.025)
    timeRef.current += 0.2
    setPath(newProgress)
    if (Math.abs(progressRef.current) > 0.75) {
      reqIdRef.current = requestAnimationFrame(animateOut)
    } else {
      reqIdRef.current = null
      resetAnimation()
    }
  }

  const manageMouseLeave = () => {
    if (reqIdRef.current !== null) {
      cancelAnimationFrame(reqIdRef.current)
      reqIdRef.current = null
    }
    animateOut()
  }

  return (
    <div className={cn("relative h-px w-[70vw]", className)} {...props}>
      <div
        onMouseEnter={manageMouseEnter}
        onMouseMove={manageMouseMove}
        onMouseLeave={manageMouseLeave}
        className="relative -top-5 z-10 h-10 w-full hover:-top-[150px] hover:h-[300px]"
      />
      <svg className="absolute -top-[100px] h-[300px] w-full">
        <path ref={path} className="fill-none stroke-current" strokeWidth={2} />
      </svg>
    </div>
  )
}
