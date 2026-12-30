'use client'

// React Imports
import { Component, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ComponentProps, ReactNode, RefObject } from 'react'

// Third-party Imports
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import type { ThreeEvent } from '@react-three/fiber'
import { ContactShadows, Environment, Lightformer, RoundedBox } from '@react-three/drei'
import {
  CanvasTexture,
  CatmullRomCurve3,
  ExtrudeGeometry,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Shape,
  SRGBColorSpace,
  TubeGeometry,
  Vector3
} from 'three'
import type { Group, Mesh, PointLight } from 'three'
import { domAnimation, LazyMotion, m } from 'motion/react'
import { cn } from 'cn'

// What lifts the visor to the inner screen, where the logo draws itself
export type CompanionRobotOpenOn = 'hover' | 'scroll' | 'none'

// A screen font: family and weight. The component doesn't load it: add the font to your app
export type CompanionRobotFont = {
  fontFamily?: string
  fontWeight?: number
}

// A white 3D home robot on two wheels, in a transparent canvas of its own size (4:5)
export type CompanionRobotProps = Omit<ComponentProps<'div'>, 'color' | 'children' | 'ref'> & {
  // The ceramic head, torso, arms and wheel covers
  shellColor?: string

  // Joints, neck and the rings around the sensors
  metalColor?: string

  // Tyres and cables
  rubberColor?: string

  // The display glass on the visor
  glassColor?: string

  // Eyes, LED strips, the wheel rings and the inner screen's logo
  ledColor?: string

  // The name the inner screen writes out; it shrinks to fit when long
  screenTitle?: string

  // The small line under the name on the inner screen
  screenTagline?: string

  // The name's family and weight on the inner screen
  titleFont?: CompanionRobotFont

  // The tagline's family and weight on the inner screen
  taglineFont?: CompanionRobotFont

  // Hover lifts the visor while the pointer is on the robot (a tap on touch); scroll turns it round and lifts it as it scrolls into view
  openOn?: CompanionRobotOpenOn

  // Width in px, at most its parent's width; the height is 1.25 × the width, or fills a parent with a set height (the
  // robot then scales to fit, centred)
  size?: number

  // The resting angle in degrees: 0 faces you, −20 is a three-quarter view, −90 side on
  turn?: number

  // Turns the head toward the pointer; off holds it still whatever headFollow is
  followPointer?: boolean

  // How far the head turns toward the pointer, in degrees; 0 holds it still
  headFollow?: number

  // Seconds between greeting waves of the right hand; 0 never waves
  waveEvery?: number

  // Seconds between blinks
  blinkEvery?: number

  // Seconds for one pulse of the LEDs
  pulseSeconds?: number

  // How much the torso swells while idle, in %; 0 for none
  breathing?: number

  // The inner screen's background behind the logo and name
  screenColor?: string

  // Brightness of the eyes, LED strips and the screen's light, in %; 100 is the source's glow
  ledGlow?: number

  // Seconds the visor takes to settle when it opens or shuts on hover
  openSpeed?: number

  // How fast the hand waves side to side, in %; 100 is the source's speed
  waveSpeed?: number
}

// What drives the robot each frame; the component writes it, the scene only reads it
type LiveType = {
  pointerX: number
  pointerY: number
  hovered: boolean
  pinned: boolean
  scroll: number
  settings: {
    openOn: CompanionRobotOpenOn
    turn: number
    headFollow: number
    waveEvery: number
    blinkEvery: number
    pulseSeconds: number
    breathing: number
    ledGlow: number
    openSpeed: number
    waveSpeed: number
    animate: boolean
  }
}

type ArmPartsType = {
  shoulder: Group | null
  elbow: Group | null
  fingers: (Group | null)[]
}

type ScreenSettingsType = {
  title: string
  tagline: string
  color: string
  background: string
  titleFont: CompanionRobotFont
  taglineFont: CompanionRobotFont
}

const DEFAULT_TITLE_FONT = { fontFamily: 'Archivo', fontWeight: 900 } satisfies CompanionRobotFont
const DEFAULT_TAGLINE_FONT = { fontFamily: 'JetBrains Mono', fontWeight: 500 } satisfies CompanionRobotFont

const DEG = Math.PI / 180

// Canvas pixel ratio cap
const MAX_PIXEL_RATIO = 1.5

// The camera: a narrow lens, slightly below centre, so the robot is seen from a low hero angle
const FOV = 30
const CAM_Z = 10.5
const CAM_Y = -0.35

// Model units the view fits: the robot with room to turn and lift its visor
const VIEW = { w: 3, h: 3.8 }

// Model units the robot sinks as its visor lifts, so the raised plate stays inside the frame
const OPEN_DROP = 0.5

// How softly the body turn follows its target; lower feels heavier
const TURN_EASE = 5

// Scroll: the share of the way in spent turning round once; the rest lifts the visor
const TURN_END = 0.62

// Dimensions in model units. The robot stands on y = 0
const HEAD = { w: 1.8, h: 0.9, d: 0.45 }
const NECK_TOP = 1.62
const BODY_Y = 0.95
const WHEEL = { r: 0.42, x: 0.62 }
const ROBOT_HEIGHT = NECK_TOP + HEAD.h

// The greeting wave: how high the arm lifts (radians out from the side), how far the forearm swings, how fast
const WAVE = { length: 2.6, ramp: 0.45, lift: 1.7, swing: 0.4, speed: 8 }

// The left arm's own gesture, played halfway between waves: it swings forward, bends in and opens the grip
const REACH = { length: 2.2, ramp: 0.5, forward: 0.55, bend: 0.5 }

/**
 * Edges fall back GLASS_BEND × 0.73² ≈ 0.013, less than the 0.016 the glass stands proud, so the whole panel clears
 * the faceplate. Raise both together or the edges sink in
 */
const GLASS_BEND = 0.025

// Faceplate-local z of the glass front at its centre, 0.016 proud of the plate
const GLASS_FRONT = 0.086

// The logo: a rounded screen, two eyes and a three-segment bar, in a 36 × 36 box
const MARK = {
  size: 36,
  radius: 9,
  eye: { w: 5, h: 13, r: 2.5, xs: [11, 20], y: 9 },
  bar: { w: 2.6, h: 2, xs: [13, 16.7, 20.4], y: 26 }
}

// The inner screen's loop, in seconds from the moment it opens
const SCREEN_LOOP = 6.5

const SCREEN_TIMELINE = {
  outline: [0, 0.9],
  fill: [0.6, 1.1],
  eyes: [1, 1.5],
  bar: [1.4, 1.8],
  word: [1.8, 3],
  tag: [2.9, 3.3],
  blink: [4.2, 4.45],
  out: [6, 6.5]
} as const

// The frame shown when nothing animates: the whole lockup drawn
const SCREEN_FINAL_FRAME = 3.9

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
const smooth = (t: number) => t * t * (3 - 2 * t)
const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 3)
const span = (t: number, a: number, b: number) => easeOut((t - a) / (b - a))

// Rises over `ramp` seconds, holds, and falls over the last `ramp` of `length`
const envelope = (t: number, ramp: number, length: number) => smooth(clamp01(Math.min(t / ramp, (length - t) / ramp)))

const glassFrontAt = (x: number) => GLASS_FRONT - x * x * GLASS_BEND

// Eyes and status bars sit just proud of the curved glass wherever they are on it
const onGlass = (x: number) => glassFrontAt(x) + 0.003

const mediaStore = (query: string) => ({
  subscribe: (onChange: () => void) => {
    const list = window.matchMedia(query)

    list.addEventListener('change', onChange)

    return () => list.removeEventListener('change', onChange)
  },
  get: () => window.matchMedia(query).matches
})

const reducedMotionStore = mediaStore('(prefers-reduced-motion: reduce)')

const subscribeVisibility = (onChange: () => void) => {
  document.addEventListener('visibilitychange', onChange)

  return () => document.removeEventListener('visibilitychange', onChange)
}

const getFalse = () => false

// Without WebGL, or when the scene fails, the box stays empty. Error boundaries can only be classes
class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError = () => ({ failed: true })

  render = () => (this.state.failed ? null : this.props.children)
}

// ---------- Inner screen ----------

const roundedRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.arcTo(x + w, y, x + w, y + r, r)
  ctx.lineTo(x + w, y + h - r)
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r)
  ctx.lineTo(x + r, y + h)
  ctx.arcTo(x, y + h, x, y + h - r, r)
  ctx.lineTo(x, y + r)
  ctx.arcTo(x, y, x + r, y, r)
  ctx.closePath()
}

/**
 * The animated logo on the robot's inner screen, drawn on a canvas: the mark's outline traces itself, its eyes grow,
 * the bar lights up, the name wipes in behind a bright scan edge and the tagline fades in under it
 */
const createLogoScreen = () => {
  const W = 1024
  const H = 436
  const canvas = document.createElement('canvas')

  canvas.width = W
  canvas.height = H

  const ctx = canvas.getContext('2d')
  const texture = new CanvasTexture(canvas)

  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4

  // Pixels the name may span on the 1024-wide screen
  const WORD_MAX = 470

  let settings: ScreenSettingsType = {
    title: '',
    tagline: '',
    color: '#ffffff',
    background: '#050506',
    titleFont: DEFAULT_TITLE_FONT,
    taglineFont: DEFAULT_TAGLINE_FONT
  }

  let glow = ['rgba(255,255,255,0.2)', 'rgba(255,255,255,0)']
  let word = { size: 120, width: 0 }

  const titleFace = () =>
    `${settings.titleFont.fontWeight ?? DEFAULT_TITLE_FONT.fontWeight} {size}px ${settings.titleFont.fontFamily || DEFAULT_TITLE_FONT.fontFamily}, system-ui, sans-serif`

  const taglineFace = () =>
    `${settings.taglineFont.fontWeight ?? DEFAULT_TAGLINE_FONT.fontWeight} 28px ${settings.taglineFont.fontFamily || DEFAULT_TAGLINE_FONT.fontFamily}, ui-monospace, monospace`

  const setWordFont = (size: number) => {
    if (!ctx) return
    ctx.font = titleFace().replace('{size}', String(size))
    ctx.fontStretch = 'expanded'
  }

  // Sized to fit, so a long name shrinks rather than running off the screen
  const measure = () => {
    if (!ctx) return
    setWordFont(120)

    const w = ctx.measureText(settings.title).width || 1
    const size = Math.min(120, (120 * WORD_MAX) / w)

    setWordFont(size)
    word = { size, width: settings.title ? ctx.measureText(settings.title).width : 0 }
  }

  // The colour as rgb, so the glow behind the mark can fade it to transparent
  const readGlow = () => {
    if (!ctx) return
    ctx.fillStyle = '#000000'
    ctx.fillStyle = settings.color

    const value = String(ctx.fillStyle)
    let rgb = '255,255,255'

    if (value.startsWith('#')) {
      rgb = [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16)).join(',')
    } else {
      const parts = value.match(/[\d.]+/g)

      if (parts) rgb = parts.slice(0, 3).join(',')
    }

    glow = [`rgba(${rgb},0.2)`, `rgba(${rgb},0)`]
  }

  const configure = (next: ScreenSettingsType) => {
    settings = next
    readGlow()
    measure()

    // A canvas doesn't reliably fetch a web font, so load both faces and re-fit the name once they land
    const fonts = document.fonts

    if (!fonts) return
    Promise.all([fonts.load(titleFace().replace('{size}', '120')), fonts.load(taglineFace())])
      .then(measure)
      .catch(() => {})
  }

  const drawMark = (
    left: number,
    top: number,
    size: number,
    outline: number,
    fill: number,
    eyes: number,
    bar: number,
    blink: number
  ) => {
    if (!ctx) return

    const k = size / MARK.size
    const r = MARK.radius * k
    const perimeter = 4 * size - 8 * r + 2 * Math.PI * r

    roundedRect(ctx, left, top, size, size, r)
    ctx.fillStyle = `rgba(255,255,255,${0.04 * fill})`
    ctx.fill()
    ctx.lineWidth = 2.5 * k
    ctx.strokeStyle = settings.color
    ctx.setLineDash([perimeter * outline, perimeter])
    ctx.stroke()
    ctx.setLineDash([])

    ctx.fillStyle = settings.color

    // Eyes grow from their centre line, and blink by squashing toward it
    const eyeH = MARK.eye.h * k * eyes * blink

    for (const x of MARK.eye.xs) {
      if (eyeH < 0.5) continue
      roundedRect(
        ctx,
        left + x * k,
        top + (MARK.eye.y + MARK.eye.h / 2) * k - eyeH / 2,
        MARK.eye.w * k,
        eyeH,
        Math.min(MARK.eye.r * k, eyeH / 2)
      )
      ctx.fill()
    }

    // Segments light one after another, scaled by whatever fade is set
    const base = ctx.globalAlpha

    MARK.bar.xs.forEach((x, i) => {
      ctx.globalAlpha = base * Math.min(1, Math.max(0, bar * 3 - i))
      ctx.fillRect(left + x * k, top + MARK.bar.y * k, MARK.bar.w * k, MARK.bar.h * k)
    })
    ctx.globalAlpha = base
  }

  const draw = (time: number) => {
    if (!ctx) return

    const t = time % SCREEN_LOOP
    const fade = 1 - span(t, SCREEN_TIMELINE.out[0], SCREEN_TIMELINE.out[1])

    ctx.globalAlpha = 1
    ctx.fillStyle = settings.background
    ctx.fillRect(0, 0, W, H)

    // A soft glow behind the mark, so the screen reads as lit rather than printed
    const gradient = ctx.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, 420)

    gradient.addColorStop(0, glow[0])
    gradient.addColorStop(1, glow[1])
    ctx.globalAlpha = fade
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, W, H)

    // Centre the whole lockup (mark, gap, name) from the name's measured width
    const markSize = 220
    const gap = word.width ? 56 : 0
    const markLeft = (W - (markSize + gap + word.width)) / 2

    const blinkT = (t - SCREEN_TIMELINE.blink[0]) / (SCREEN_TIMELINE.blink[1] - SCREEN_TIMELINE.blink[0])
    const blink = blinkT > 0 && blinkT < 1 ? Math.max(0.08, Math.abs(blinkT - 0.5) * 2) : 1

    drawMark(
      markLeft,
      H / 2 - markSize / 2,
      markSize,
      span(t, SCREEN_TIMELINE.outline[0], SCREEN_TIMELINE.outline[1]),
      span(t, SCREEN_TIMELINE.fill[0], SCREEN_TIMELINE.fill[1]),
      span(t, SCREEN_TIMELINE.eyes[0], SCREEN_TIMELINE.eyes[1]),
      span(t, SCREEN_TIMELINE.bar[0], SCREEN_TIMELINE.bar[1]),
      blink
    )

    // The name wipes in left to right behind a bright scan edge, like the screen writing it
    if (word.width) {
      const left = markLeft + markSize + gap
      const baseline = H / 2 + word.size * 0.18
      const reveal = span(t, SCREEN_TIMELINE.word[0], SCREEN_TIMELINE.word[1])
      const edge = left + word.width * reveal

      ctx.save()
      ctx.beginPath()
      ctx.rect(left - 4, 0, edge - left + 4, H)
      ctx.clip()
      setWordFont(word.size)
      ctx.textBaseline = 'alphabetic'
      ctx.fillStyle = settings.color
      ctx.fillText(settings.title, left, baseline)
      ctx.restore()

      if (reveal > 0 && reveal < 1) {
        ctx.fillStyle = '#fff4e6'
        ctx.fillRect(edge - 2, baseline - word.size * 0.8, 4, word.size * 0.9)
      }

      ctx.globalAlpha = fade * span(t, SCREEN_TIMELINE.tag[0], SCREEN_TIMELINE.tag[1])
      ctx.font = taglineFace()
      ctx.fontStretch = 'normal'
      ctx.textBaseline = 'top'
      ctx.letterSpacing = '14px'
      ctx.fillStyle = settings.color
      ctx.fillText(settings.tagline, left + 4, baseline + 26)
      ctx.letterSpacing = '0px'
    }

    // Scanlines: faint, but they are what makes it a screen
    ctx.globalAlpha = 0.07
    ctx.fillStyle = '#000'
    for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 2)
    ctx.globalAlpha = 1

    texture.needsUpdate = true
  }

  return { texture, configure, draw, dispose: () => texture.dispose() }
}

// ---------- Geometry and materials ----------

// Torso outline, front view: a rounded rectangle a little wider at the bottom
const torsoGeometry = () => {
  const s = new Shape()
  const bottom = 0.43
  const top = 0.36
  const h = 0.43
  const r = 0.14

  s.moveTo(-bottom + r, -h)
  s.lineTo(bottom - r, -h)
  s.quadraticCurveTo(bottom, -h, bottom - 0.01, -h + r)
  s.lineTo(top + 0.01, h - r)
  s.quadraticCurveTo(top, h, top - r, h)
  s.lineTo(-top + r, h)
  s.quadraticCurveTo(-top, h, -top - 0.01, h - r)
  s.lineTo(-bottom + 0.01, -h + r)
  s.quadraticCurveTo(-bottom, -h, -bottom + r, -h)

  const g = new ExtrudeGeometry(s, {
    depth: 0.5,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.08,
    bevelSegments: 8,
    curveSegments: 16
  })

  g.center()

  return g
}

// Display glass: a rounded panel bent slightly around the vertical axis
const glassGeometry = () => {
  const w = 0.73
  const h = 0.33
  const r = 0.13
  const s = new Shape()

  s.moveTo(-w + r, -h)
  s.lineTo(w - r, -h)
  s.quadraticCurveTo(w, -h, w, -h + r)
  s.lineTo(w, h - r)
  s.quadraticCurveTo(w, h, w - r, h)
  s.lineTo(-w + r, h)
  s.quadraticCurveTo(-w, h, -w, h - r)
  s.lineTo(-w, -h + r)
  s.quadraticCurveTo(-w, -h, -w + r, -h)

  // Resampled densely: extruded caps only have vertices on the outline, so a straight edge would bend as one slab
  const g = new ExtrudeGeometry(new Shape(s.getSpacedPoints(180)), {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 3,
    curveSegments: 16
  })

  g.center()

  const pos = g.attributes.position

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)

    pos.setZ(i, pos.getZ(i) - x * x * GLASS_BEND)
  }

  // Anchored by the measured front surface, so placement never depends on guessed offsets
  g.computeBoundingBox()
  g.translate(0, 0, -(g.boundingBox?.max.z ?? 0))
  g.computeVertexNormals()

  return g
}

const cable = (points: [number, number, number][]) =>
  new TubeGeometry(new CatmullRomCurve3(points.map(p => new Vector3(...p))), 24, 0.012, 8, false)

const makeMaterials = () => {
  // Black base: all of the LED colour comes from the glow, so a lit amber never clips to yellow
  const led = new MeshStandardMaterial({ color: '#000000', emissiveIntensity: 1, toneMapped: false })

  return {
    shell: new MeshPhysicalMaterial({ roughness: 0.25, metalness: 0.05, clearcoat: 0.6, clearcoatRoughness: 0.2 }),

    // The torso is matte, so it reads as a separate moulded part from the glossy head
    matte: new MeshPhysicalMaterial({ roughness: 0.42, metalness: 0.05, sheen: 0.3 }),
    metal: new MeshStandardMaterial({ roughness: 0.32, metalness: 0.9 }),
    rubber: new MeshStandardMaterial({ roughness: 0.9, metalness: 0 }),

    // Opaque: transmission on near-black glass adds nothing visible and costs a second render pass
    glass: new MeshPhysicalMaterial({
      roughness: 0.08,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      envMapIntensity: 0.35
    }),
    seam: new MeshStandardMaterial({ color: '#1b1b1d', roughness: 0.6 }),
    lensGlint: new MeshBasicMaterial({ color: '#ffffff' }),
    led,
    eye: led.clone()
  }
}

type MaterialsType = ReturnType<typeof makeMaterials>

// ---------- Parts ----------

// Each arm exposes three pivots (shoulder, elbow, fingers), so it can sway, wave and present
const Arm = ({ side, m: mat, partsRef }: { side: 1 | -1; m: MaterialsType; partsRef: RefObject<ArmPartsType> }) => (
  <group position={[side * 0.5, 1.3, 0.02]}>
    {/* Shoulder servo housing stays put; everything below turns on it */}
    <mesh rotation-z={Math.PI / 2} material={mat.metal}>
      <cylinderGeometry args={[0.1, 0.1, 0.09, 32]} />
    </mesh>
    <mesh position={[side * 0.05, 0, 0]} rotation-z={Math.PI / 2} material={mat.shell}>
      <cylinderGeometry args={[0.075, 0.075, 0.02, 32]} />
    </mesh>

    <group
      ref={el => {
        partsRef.current.shoulder = el
      }}
    >
      {/* Upper arm */}
      <group position={[side * 0.02, 0, 0]}>
        <RoundedBox
          args={[0.13, 0.3, 0.15]}
          radius={0.05}
          smoothness={4}
          position={[0, -0.19, 0]}
          material={mat.shell}
        />

        {/* Elbow */}
        <group
          ref={el => {
            partsRef.current.elbow = el
          }}
          position={[0, -0.36, 0]}
          rotation-x={-0.95}
        >
          <mesh rotation-z={Math.PI / 2} material={mat.metal}>
            <cylinderGeometry args={[0.062, 0.062, 0.15, 24]} />
          </mesh>

          {/* Forearm */}
          <RoundedBox
            args={[0.12, 0.26, 0.14]}
            radius={0.045}
            smoothness={4}
            position={[0, -0.16, 0]}
            material={mat.shell}
          />
          <mesh position={[0, -0.31, 0]} material={mat.metal}>
            <cylinderGeometry args={[0.045, 0.05, 0.05, 20]} />
          </mesh>

          {/* Three-finger gripper, each finger hinged at its base */}
          <group position={[0, -0.34, 0]}>
            {[0, 1, 2].map(k => (
              <group key={k} rotation-y={(k * Math.PI * 2) / 3}>
                <group
                  ref={el => {
                    partsRef.current.fingers[k] = el
                  }}
                  position={[0, 0, 0.022]}
                  rotation-x={0.35}
                >
                  <mesh position={[0, -0.045, 0.012]} material={mat.metal}>
                    <boxGeometry args={[0.026, 0.09, 0.028]} />
                  </mesh>
                </group>
              </group>
            ))}
          </group>
        </group>
      </group>
    </group>
  </group>
)

const Wheel = ({ side, m: mat, spin }: { side: 1 | -1; m: MaterialsType; spin: (g: Group | null) => void }) => (
  <group position={[side * WHEEL.x, WHEEL.r, 0]}>
    <group ref={spin}>
      <mesh rotation-y={Math.PI / 2} material={mat.rubber}>
        <torusGeometry args={[0.33, 0.09, 20, 64]} />
      </mesh>
      <mesh rotation-z={Math.PI / 2} material={mat.rubber}>
        <cylinderGeometry args={[0.3, 0.3, 0.16, 48]} />
      </mesh>
      <mesh position={[side * 0.08, 0, 0]} rotation-z={Math.PI / 2} material={mat.shell}>
        <cylinderGeometry args={[0.27, 0.27, 0.05, 48]} />
      </mesh>
      {/* Spokes read the roll; a plain disc would look static */}
      {[0, 1, 2].map(k => (
        <mesh key={k} position={[side * 0.108, 0, 0]} rotation-x={(k * Math.PI) / 3} material={mat.metal}>
          <boxGeometry args={[0.006, 0.36, 0.03]} />
        </mesh>
      ))}
    </group>
    <mesh position={[side * 0.1, 0, 0]} rotation-y={Math.PI / 2} material={mat.led}>
      <torusGeometry args={[0.3, 0.012, 10, 64]} />
    </mesh>
    <mesh position={[side * 0.115, 0, 0]} rotation-z={Math.PI / 2} material={mat.metal}>
      <cylinderGeometry args={[0.07, 0.07, 0.03, 24]} />
    </mesh>
  </group>
)

const Sensor = ({ side, m: mat }: { side: 1 | -1; m: MaterialsType }) => (
  <group position={[side * (HEAD.w / 2), 0, -0.055]}>
    <mesh position={[side * 0.035, 0, 0]} rotation-z={Math.PI / 2} material={mat.shell}>
      <cylinderGeometry args={[0.19, 0.19, 0.07, 48]} />
    </mesh>
    <mesh position={[side * 0.07, 0, 0]} rotation-y={Math.PI / 2} material={mat.metal}>
      <torusGeometry args={[0.19, 0.03, 16, 64]} />
    </mesh>
    <mesh position={[side * 0.072, 0, 0]} rotation-y={Math.PI / 2} material={mat.led}>
      <torusGeometry args={[0.13, 0.01, 10, 48]} />
    </mesh>
    <mesh position={[side * 0.075, 0, 0]} rotation-z={Math.PI / 2} material={mat.glass}>
      <cylinderGeometry args={[0.065, 0.065, 0.02, 32]} />
    </mesh>
    <mesh position={[side * 0.088, 0.018, 0.018]} material={mat.lensGlint}>
      <sphereGeometry args={[0.012, 10, 10]} />
    </mesh>
  </group>
)

// ---------- The robot ----------

type RobotProps = {
  liveRef: RefObject<LiveType>
  shellColor: string
  metalColor: string
  rubberColor: string
  glassColor: string
  ledColor: string
  screenSettings: ScreenSettingsType
}

const Robot = ({ liveRef, shellColor, metalColor, rubberColor, glassColor, ledColor, screenSettings }: RobotProps) => {
  // States
  const [mat] = useState(makeMaterials)
  const [screen] = useState(createLogoScreen)
  const [torso] = useState(torsoGeometry)
  const [glass] = useState(glassGeometry)

  const [cables] = useState(() => [
    cable([
      [-0.09, 0, -0.12],
      [-0.2, 0.06, -0.2],
      [-0.13, 0.15, -0.14]
    ]),
    cable([
      [0.09, 0, -0.12],
      [0.2, 0.06, -0.2],
      [0.13, 0.15, -0.14]
    ])
  ])

  // Refs
  const rig = useRef<Group>(null)
  const root = useRef<Group>(null)
  const body = useRef<Group>(null)
  const head = useRef<Group>(null)
  const faceplate = useRef<Group>(null)
  const eyes = useRef<Group>(null)
  const leds = useRef<Mesh>(null)
  const eyeMesh = useRef<Mesh>(null)
  const screenLight = useRef<PointLight>(null)
  const leftArm = useRef<ArmPartsType>({ shoulder: null, elbow: null, fingers: [] })
  const rightArm = useRef<ArmPartsType>({ shoulder: null, elbow: null, fingers: [] })
  const wheels = useRef<(Group | null)[]>([])
  const screenClock = useRef(-1)
  const screenDrawn = useRef(false)
  const idle = useRef(0)
  const gaze = useRef({ x: 0, y: 0 })
  const open = useRef(0)
  const yaw = useRef<number | null>(null)

  // Hooks
  const invalidate = useThree(state => state.invalidate)

  // Colours change in place, so the customizer never rebuilds the scene
  useEffect(() => {
    mat.shell.color.set(shellColor)
    mat.matte.color.set(shellColor)
    mat.metal.color.set(metalColor)
    mat.rubber.color.set(rubberColor)
    mat.glass.color.set(glassColor)
    mat.led.emissive.set(ledColor)
    mat.eye.emissive.set(ledColor)
    invalidate()
  }, [mat, shellColor, metalColor, rubberColor, glassColor, ledColor, invalidate])

  useEffect(() => {
    screen.configure(screenSettings)
    screenDrawn.current = false
    invalidate()
  }, [screen, screenSettings, invalidate])

  useEffect(
    () => () => {
      screen.dispose()
      torso.dispose()
      glass.dispose()
      cables.forEach(g => g.dispose())
      Object.values(mat).forEach(material => material.dispose())
    },
    [screen, torso, glass, cables, mat]
  )

  useFrame((state, rawDelta) => {
    const live = liveRef.current
    const s = live.settings
    const delta = Math.min(rawDelta, 1 / 20)
    const animate = s.animate
    const restYaw = s.turn * DEG

    if (animate) idle.current += delta

    const t = idle.current
    const pulse = animate ? 0.5 + 0.5 * Math.sin((t / s.pulseSeconds) * Math.PI * 2) : 1

    // What lifts the visor and turns the body: the pointer on the robot, or the way it has scrolled into view
    let openTarget = 0
    let spin = 0

    if (s.openOn === 'hover') {
      openTarget = live.hovered || live.pinned ? 1 : 0
    } else if (s.openOn === 'scroll') {
      spin = smooth(clamp01(live.scroll / TURN_END))
      openTarget = smooth(clamp01((live.scroll - TURN_END) / (1 - TURN_END)))
    }

    open.current =
      !animate || s.openOn === 'scroll'
        ? openTarget
        : open.current + (openTarget - open.current) * (1 - Math.exp(-delta / Math.max(0.05, s.openSpeed)))

    const c = open.current

    // It squares up to the camera while the visor lifts; the turn trails slightly, so it reads as a heavy object
    const targetYaw = restYaw * (1 - c) + spin * Math.PI * 2

    yaw.current =
      yaw.current === null || !animate ? targetYaw : lerp(yaw.current, targetYaw, 1 - Math.exp(-delta * TURN_EASE))

    if (root.current) root.current.rotation.y = yaw.current

    // Framing from the resting camera: fits the robot with room to turn and lift its visor
    const visH = 2 * CAM_Z * Math.tan((FOV / 2) * DEG)
    const visW = (visH * state.size.width) / state.size.height
    const scale = Math.min(visW / VIEW.w, visH / VIEW.h)

    if (rig.current) {
      rig.current.scale.setScalar(scale)
      rig.current.position.y = (-ROBOT_HEIGHT / 2 - c * OPEN_DROP) * scale
    }

    // Head: the pointer sets the target, a slow drift keeps it alive when the pointer is still
    gaze.current.x = lerp(gaze.current.x, animate ? live.pointerX : 0, 0.06)
    gaze.current.y = lerp(gaze.current.y, animate ? live.pointerY : 0, 0.06)

    const follow = s.headFollow * DEG

    if (head.current) {
      head.current.rotation.y = gaze.current.x * follow + Math.sin(t * 0.45) * 0.06
      head.current.rotation.x = -gaze.current.y * follow * 0.4 + Math.sin(t * 0.7) * 0.015
    }

    if (body.current) body.current.scale.y = 1 + Math.sin(t * 1.6) * (s.breathing / 100)

    // The faceplate slides up and out like a visor, clear of the screen rather than just tilting
    if (faceplate.current) {
      faceplate.current.rotation.x = -c * 0.35
      faceplate.current.position.y = 0.4 + c * 0.78
      faceplate.current.position.z = 0.115 + c * 0.16
    }

    /**
     * The right arm waves while the visor is shut; the left reaches between waves and lifts for balance during them.
     * Each sways at its own rhythm so they never mirror, and both lift to present the screen as the visor opens
     */
    const closed = 1 - clamp01(c * 3)
    const since = s.waveEvery > 0 && animate ? (t - 1.2) % s.waveEvery : -1
    const wave = (since >= 0 && since < WAVE.length ? envelope(since, WAVE.ramp, WAVE.length) : 0) * closed
    const reachAt = s.waveEvery > 0 && animate ? (t - 1.2 - s.waveEvery / 2) % s.waveEvery : -1
    const reach = (reachAt >= 0 && reachAt < REACH.length ? envelope(reachAt, REACH.ramp, REACH.length) : 0) * closed

    const pose = (arm: ArmPartsType, side: 1 | -1, w: number, r: number, balance: number) => {
      const sway = animate
        ? side > 0
          ? Math.sin(t * 0.9) * 0.09
          : Math.sin(t * 0.73 + 1.9) * 0.11 + Math.sin(t * 1.7) * 0.025
        : 0

      if (arm.shoulder) {
        arm.shoulder.rotation.x = sway - c * 0.55 - r * REACH.forward - balance * 0.2
        arm.shoulder.rotation.z = side * (0.08 + w * WAVE.lift + balance * 0.18)
      }

      if (arm.elbow) {
        arm.elbow.rotation.x = lerp(-0.95 - c * 0.35 - r * REACH.bend, -0.25, w)
        arm.elbow.rotation.z = side * w * Math.sin(t * WAVE.speed * (s.waveSpeed / 100)) * WAVE.swing
      }

      const grip =
        lerp(0.35, 0.85, Math.max(w, r, c * 0.6)) + (animate ? Math.sin(t * (side > 0 ? 1.3 : 1.05) + side) * 0.06 : 0)

      for (const f of arm.fingers) if (f) f.rotation.x = grip
    }

    pose(leftArm.current, -1, 0, reach, wave)
    pose(rightArm.current, 1, wave, 0, 0)

    // The logo starts when the visor is mostly open and resets once it closes, so every opening replays it
    if (c < 0.1) {
      screenClock.current = -1
      screenDrawn.current = false
    } else if (c > 0.35 && screenClock.current < 0) {
      screenClock.current = 0
    }

    if (screenClock.current >= 0) {
      if (animate) {
        screenClock.current += delta
        screen.draw(screenClock.current)
      } else if (!screenDrawn.current) {
        screen.draw(SCREEN_FINAL_FRAME)
        screenDrawn.current = true
      }
    }

    for (const w of wheels.current) if (w) w.rotation.x = (yaw.current - restYaw) * 1.5

    // Sensor-style blink: a quick vertical squash
    if (eyes.current) {
      const b = animate && s.blinkEvery > 0 ? t % s.blinkEvery : 1

      eyes.current.scale.y = b < 0.16 ? Math.max(0.12, Math.abs(b - 0.08) / 0.08) : 1
    }

    const glow = Math.max(0, s.ledGlow) / 100

    if (leds.current) (leds.current.material as MeshStandardMaterial).emissiveIntensity = (0.55 + pulse * 0.45) * glow
    if (eyeMesh.current)
      (eyeMesh.current.material as MeshStandardMaterial).emissiveIntensity = (0.85 + pulse * 0.15) * glow
    if (screenLight.current) screenLight.current.intensity = c * (2.5 + pulse) * glow
  })

  // The pointer on the robot itself, not its box, lifts the visor; a tap pins it open on touch
  const handleOver = (event: ThreeEvent<PointerEvent>) => {
    if (event.pointerType === 'touch') return
    liveRef.current.hovered = true
    invalidate()
  }

  const handleOut = () => {
    liveRef.current.hovered = false
    invalidate()
  }

  const handleDown = (event: ThreeEvent<PointerEvent>) => {
    if (event.pointerType !== 'touch') return
    liveRef.current.pinned = !liveRef.current.pinned
    invalidate()
  }

  return (
    <group ref={rig}>
      <group ref={root} onPointerOver={handleOver} onPointerOut={handleOut} onPointerDown={handleDown}>
        <group>
          {([-1, 1] as const).map((side, i) => (
            <Wheel
              key={side}
              side={side}
              m={mat}
              spin={g => {
                wheels.current[i] = g
              }}
            />
          ))}
          <mesh position={[0, WHEEL.r, 0]} rotation-z={Math.PI / 2} material={mat.metal}>
            <cylinderGeometry args={[0.06, 0.06, WHEEL.x * 2, 16]} />
          </mesh>
        </group>

        <group ref={body} position={[0, BODY_Y, 0]}>
          <mesh geometry={torso} material={mat.matte} />
          {/* Panel gaps */}
          <mesh position={[0, -0.1, 0.351]} material={mat.seam}>
            <boxGeometry args={[0.82, 0.006, 0.004]} />
          </mesh>
          <mesh position={[0, -0.1, -0.351]} material={mat.seam}>
            <boxGeometry args={[0.82, 0.006, 0.004]} />
          </mesh>
          {([-1, 1] as const).map(side => (
            <mesh key={side} position={[side * 0.486, -0.1, 0]} material={mat.seam}>
              <boxGeometry args={[0.004, 0.006, 0.56]} />
            </mesh>
          ))}
          <mesh ref={leds} position={[0, 0.22, 0.352]} material={mat.led}>
            <boxGeometry args={[0.24, 0.03, 0.012]} />
          </mesh>
          <pointLight position={[0, 0.22, 0.5]} color={ledColor} intensity={0.6} distance={1.2} decay={2} />
        </group>

        <Arm side={-1} m={mat} partsRef={leftArm} />
        <Arm side={1} m={mat} partsRef={rightArm} />

        <group position={[0, BODY_Y + 0.51, 0]}>
          <mesh position={[0, 0.02, 0]} material={mat.metal}>
            <cylinderGeometry args={[0.16, 0.17, 0.05, 40]} />
          </mesh>
          <mesh position={[0, 0.1, 0]} material={mat.metal}>
            <cylinderGeometry args={[0.1, 0.1, 0.14, 32]} />
          </mesh>
          <mesh position={[0, 0.1, 0]} rotation-x={Math.PI / 2} material={mat.seam}>
            <torusGeometry args={[0.104, 0.008, 8, 40]} />
          </mesh>
          {cables.map((g, i) => (
            <mesh key={i} geometry={g} material={mat.rubber} />
          ))}
        </group>

        {/* The head pivots on the neck, so turning it reads as a servo, not a spin */}
        <group ref={head} position={[0, NECK_TOP, 0]}>
          <group position={[0, HEAD.h / 2, 0]}>
            <RoundedBox
              args={[HEAD.w, HEAD.h, 0.34]}
              radius={0.16}
              smoothness={6}
              position={[0, 0, -0.055]}
              material={mat.shell}
            />

            {/* Inside the head: a screen, only seen when the visor lifts */}
            <mesh position={[0, 0, 0.114]} material={mat.metal}>
              <boxGeometry args={[1.56, 0.7, 0.01]} />
            </mesh>
            <mesh position={[0, 0, 0.12]}>
              <planeGeometry args={[1.5, 0.64]} />
              <meshBasicMaterial map={screen.texture} toneMapped={false} />
            </mesh>
            <pointLight
              ref={screenLight}
              position={[0, 0, 0.45]}
              color={ledColor}
              distance={1.8}
              decay={2}
              intensity={0}
            />

            <Sensor side={-1} m={mat} />
            <Sensor side={1} m={mat} />

            {/* Faceplate, hinged on its top edge */}
            <group ref={faceplate} position={[0, 0.4, 0.115]}>
              <group position={[0, -0.4, 0.07]}>
                <RoundedBox args={[1.7, 0.8, 0.14]} radius={0.06} smoothness={4} material={mat.shell} />
                <mesh geometry={glass} position={[0, 0, GLASS_FRONT]} material={mat.glass} />
                <group ref={eyes}>
                  {[-0.2, 0.2].map(x => (
                    <mesh
                      key={x}
                      ref={x > 0 ? eyeMesh : undefined}
                      position={[x, 0.04, onGlass(x)]}
                      scale={[1, 1, 0.15]}
                      material={mat.eye}
                    >
                      <capsuleGeometry args={[0.038, 0.15, 6, 16]} />
                    </mesh>
                  ))}
                  {[-0.06, 0, 0.06].map(x => (
                    <mesh key={x} position={[x, -0.19, onGlass(x)]} material={x === 0 ? mat.eye : mat.led}>
                      <boxGeometry args={[0.04, 0.012, 0.004]} />
                    </mesh>
                  ))}
                </group>
              </group>
            </group>
          </group>
        </group>
      </group>

      <ContactShadows position={[0, 0.002, 0]} opacity={0.35} scale={3.4} blur={2.4} far={1} resolution={256} />
    </group>
  )
}

// Draws one fresh frame after any prop change while the loop is stopped (reduced motion, off screen)
const Redraw = () => {
  const invalidate = useThree(state => state.invalidate)

  useEffect(() => {
    invalidate()
  })

  return null
}

type SceneProps = Omit<RobotProps, 'screenSettings'> & {
  running: boolean
  screenSettings: ScreenSettingsType
}

const Scene = ({ running, ledColor, isMobileViewport, ...robot }: SceneProps & { isMobileViewport: boolean }) => (
  <Canvas
    frameloop={running ? 'always' : 'demand'}
    dpr={isMobileViewport ? [1, 1.35] : [1, MAX_PIXEL_RATIO]}
    gl={{
      alpha: true,
      antialias: !isMobileViewport,
      powerPreference: isMobileViewport ? 'low-power' : 'high-performance',
    }}
    camera={{ position: [0, CAM_Y, CAM_Z], fov: FOV, near: 0.1, far: 40 }}
    onCreated={({ camera }) => camera.lookAt(0, 0.2, 0)}
  >
    <Redraw />
    <ambientLight intensity={0.25} />
    {/* Soft key from front-left, rim from behind so the white shell separates from what sits behind it */}
    <directionalLight position={[3, 5, 6]} intensity={1.1} />
    <directionalLight position={[-2, 3, -6]} intensity={1.6} />

    {/* A studio built from light panels instead of a downloaded HDRI: no request, rendered once per LED colour */}
    <Suspense fallback={null}>
      <Environment key={ledColor} resolution={isMobileViewport ? 128 : 256} frames={1}>
        <Lightformer form='rect' intensity={2.4} position={[0, 6, 3]} scale={[12, 4, 1]} rotation-x={Math.PI / 2} />
        <Lightformer form='rect' intensity={1.6} position={[-6, 1, 2]} scale={[4, 10, 1]} rotation-y={Math.PI / 2} />
        <Lightformer form='rect' intensity={1.2} position={[6, 1, 2]} scale={[4, 10, 1]} rotation-y={-Math.PI / 2} />
        <Lightformer form='rect' intensity={2} position={[0, 2, -6]} scale={[10, 3, 1]} />
        <Lightformer form='ring' color={ledColor} intensity={0.5} position={[3, -1, 4]} scale={1.2} />
      </Environment>
    </Suspense>

    <Robot ledColor={ledColor} {...robot} />
  </Canvas>
)

function CompanionRobotBase({
  shellColor = '#f4f4f1',
  metalColor = '#2b2c30',
  rubberColor = '#151516',
  glassColor = '#060608',
  ledColor = '#ff8a1f',
  screenTitle = 'AXON',
  screenTagline = 'ROBOTICS',
  titleFont = DEFAULT_TITLE_FONT,
  taglineFont = DEFAULT_TAGLINE_FONT,
  openOn = 'hover',
  size = 480,
  turn = -20,
  followPointer = true,
  headFollow: headFollowAngle = 20,
  waveEvery = 9,
  blinkEvery = 5.2,
  pulseSeconds = 2.4,
  breathing = 0.6,
  screenColor = '#050506',
  ledGlow = 100,
  openSpeed = 0.35,
  waveSpeed = 100,
  className,
  style,
  ...props
}: CompanionRobotProps) {
  // Vars
  const headFollow = followPointer ? headFollowAngle : 0

  // States
  const [onScreen, setOnScreen] = useState(false)
  const [seen, setSeen] = useState(false)

  // Refs
  const rootRef = useRef<HTMLDivElement>(null)

  const liveRef = useRef<LiveType>({
    pointerX: 0,
    pointerY: 0,
    hovered: false,
    pinned: false,
    scroll: 0,
    settings: {
      openOn,
      turn,
      headFollow,
      waveEvery,
      blinkEvery,
      pulseSeconds,
      breathing,
      ledGlow,
      openSpeed,
      waveSpeed,
      animate: true
    }
  })

  // Hooks
  const reduce = useSyncExternalStore(reducedMotionStore.subscribe, reducedMotionStore.get, getFalse)
  const [isMobileViewport, setIsMobileViewport] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 768,
  )

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(max-width: 767px)')
    const sync = () => setIsMobileViewport(mq.matches)
    sync()
    mq.addEventListener?.('change', sync)
    return () => mq.removeEventListener?.('change', sync)
  }, [])

  const tabVisible = useSyncExternalStore(
    subscribeVisibility,
    () => !document.hidden,
    () => true
  )

  const titleFamily = titleFont.fontFamily
  const titleWeight = titleFont.fontWeight
  const taglineFamily = taglineFont.fontFamily
  const taglineWeight = taglineFont.fontWeight

  const screenSettings = useMemo<ScreenSettingsType>(
    () => ({
      title: screenTitle,
      tagline: screenTagline,
      color: ledColor,
      background: screenColor,
      titleFont: { fontFamily: titleFamily, fontWeight: titleWeight },
      taglineFont: { fontFamily: taglineFamily, fontWeight: taglineWeight }
    }),
    [screenTitle, screenTagline, ledColor, screenColor, titleFamily, titleWeight, taglineFamily, taglineWeight]
  )

  // Vars
  const saveData =
    typeof navigator !== 'undefined' &&
    Boolean((navigator as { connection?: { saveData?: boolean } }).connection?.saveData)
  const running = onScreen && tabVisible && !reduce && !saveData

  // The live settings the frame loop reads
  useEffect(() => {
    liveRef.current.settings = {
      openOn,
      turn,
      headFollow,
      waveEvery,
      blinkEvery,
      pulseSeconds,
      breathing,
      ledGlow,
      openSpeed,
      waveSpeed,
      animate: !reduce
    }

    if (openOn !== 'hover') liveRef.current.pinned = false
  }, [openOn, turn, headFollow, waveEvery, blinkEvery, pulseSeconds, breathing, ledGlow, openSpeed, waveSpeed, reduce])

  // The scene is built the first time it comes on screen, and animated only while it is there
  useEffect(() => {
    const root = rootRef.current

    if (!root) return

    const observer = new IntersectionObserver(([entry]) => {
      setOnScreen(entry.isIntersecting)
      if (entry.isIntersecting) setSeen(true)
    })

    observer.observe(root)

    return () => observer.disconnect()
  }, [])

  // The pointer anywhere on the page, from the robot's centre, as a share of half the window: the head turns toward it
  useEffect(() => {
    const root = rootRef.current

    if (!root || reduce || headFollow === 0 || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return

    const handleMove = (event: PointerEvent) => {
      const rect = root.getBoundingClientRect()
      const live = liveRef.current

      live.pointerX = Math.max(-1, Math.min(1, (event.clientX - rect.left - rect.width / 2) / (window.innerWidth / 2)))
      live.pointerY = -Math.max(
        -1,
        Math.min(1, (event.clientY - rect.top - rect.height / 2) / (window.innerHeight / 2))
      )
    }

    const handleRest = () => {
      liveRef.current.pointerX = 0
      liveRef.current.pointerY = 0
    }

    // pointerleave doesn't bubble, so it is bound to the document element: on window it never fires
    const page = document.documentElement

    window.addEventListener('pointermove', handleMove, { passive: true })
    page.addEventListener('pointerleave', handleRest)
    window.addEventListener('blur', handleRest)

    return () => {
      window.removeEventListener('pointermove', handleMove)
      page.removeEventListener('pointerleave', handleRest)
      window.removeEventListener('blur', handleRest)
      handleRest()
    }
  }, [headFollow, reduce])

  /**
   * Scroll: 0 when the robot's top passes 90% of the window, 1 when the robot sits in the middle of it. It turns round
   * once over the first part of the way and lifts its visor over the rest
   */
  useEffect(() => {
    const root = rootRef.current

    if (!root || openOn !== 'scroll') return

    const measure = () => {
      const rect = root.getBoundingClientRect()
      const vh = window.innerHeight
      const start = vh * 0.9
      const end = (vh - rect.height) / 2

      liveRef.current.scroll = clamp01((start - rect.top) / Math.max(1, start - end))
    }

    measure()
    window.addEventListener('scroll', measure, { passive: true })
    window.addEventListener('resize', measure)

    return () => {
      window.removeEventListener('scroll', measure)
      window.removeEventListener('resize', measure)
    }
  }, [openOn])

  return (
    <div
      role='img'
      aria-label='A white 3D companion robot on two wheels'
      {...props}
      ref={rootRef}
      onClick={() => {
        if (openOn === 'hover') {
          liveRef.current.pinned = !liveRef.current.pinned
        }
      }}
      className={cn('relative mx-auto aspect-[4/5] touch-manipulation cursor-pointer', className)}
      style={{ width: '100%', height: '100%', maxWidth: size, ...style }}
    >
      {seen && (
        <LazyMotion features={domAnimation}>
          <m.div
            className='absolute inset-0'
            initial={reduce ? false : { opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.9, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <SceneBoundary>
              <Scene
                running={running}
                isMobileViewport={isMobileViewport}
                liveRef={liveRef}
                shellColor={shellColor}
                metalColor={metalColor}
                rubberColor={rubberColor}
                glassColor={glassColor}
                ledColor={ledColor}
                screenSettings={screenSettings}
              />
            </SceneBoundary>
          </m.div>
        </LazyMotion>
      )}
    </div>
  )
}

// A variant's values, passed before your own props; `motionuikit add <id> --variant=<name>` writes them here
// @motionuikit-preset-start
const presetProps: Partial<CompanionRobotProps> = {}

// @motionuikit-preset-end

export default function CompanionRobot(props: CompanionRobotProps) {
  return <CompanionRobotBase {...presetProps} {...props} />
}
