/**
 * 3D 全息粒子光绘圣诞树渲染引擎。
 * 纯 canvas 2D：所有视觉状态只由 t = (now - start) % DURATION 决定，
 * 任何周期性波动都使用「整数个循环周期」的正弦，保证 t=0 与 t=DURATION 完全衔接。
 */
import {
	DURATION, FPS_CAP, PARTICLE_COUNT, PARTICLE_SPRITE_SIZE, HAT_PARTICLE_COUNT,
	PARTICLE_SEED, DESIGN_WIDTH, DESIGN_HEIGHT,
	INTRO_HAT_FADE_START, INTRO_END, GROWTH_START, GROWTH_END, OUTRO_START,
	OUTRO_COLLAPSE_MS, SPIRAL_TURNS, SPIRAL_SPEED, SPIRAL_SEGMENTS, SPIRAL_HEAD_SIZE,
	SPIRAL_GLOW_WIDTH, SPIRAL_MID_WIDTH, SPIRAL_CORE_WIDTH,
	HUE_CYCLE, HUE_SATURATION, HUE_LIGHTNESS,
	TREE_HEIGHT_RATIO, TREE_WIDTH_RATIO, STAR_OFFSET, STAR_DRAW_SIZE, STAR_SPRITE_SIZE,
	STAR_FLICKER_CYCLES, STAR_FLICKER_CYCLES_2, DEPTH_TILT, TEXT_GAP_RATIO, TEXT_LINE_GAP,
	TREE_LAYERS, FIBERS_PER_LAYER, FIBER_SAG_RATIO, FIBER_BOW, FIBER_INNER,
	FIBER_BACK_ALPHA, FIBER_BACK_WIDTH, FIBER_FRONT_ALPHA, FIBER_FRONT_WIDTH,
	FIBER_GLOW_ALPHA, FIBER_GLOW_WIDTH, FIBER_TIP_ALPHA, FIBER_TIP_SIZE,
	HAZE_ALPHA, HAZE_WIDTH_K, HAZE_HEIGHT_K, HAZE_SPRITE_SIZE,
	PARTICLE_ALPHA, PARTICLE_VOLUME_RATIO, PARTICLE_VOLUME_ALPHA_K, PARTICLE_WHITE_RATIO,
	PARTICLE_SIZE_MIN, PARTICLE_SIZE_MAX, TWINKLE_CYCLES, FLOW_CYCLES, FLOW_AMPLITUDE,
	RING_LINE_WIDTH, RING_ALPHA, SILVER_COLOR, SILVER_GLOW_ALPHA, SILVER_MID_ALPHA, SILVER_CORE_ALPHA,
	WARM_WHITE, BG_NOISE_DENSITY, BG_NOISE_ALPHA, BG_STAR_COUNT, SPARKLE_COUNT,
	SCRIPT_FONT_FAMILY, SCRIPT_FONT_URL, SCRIPT_FONT_STACK, CAPTION_FONT_STACK,
	INTRO_CAPTION, INTRO_CAPTION_SIZE, INTRO_CAPTION_SPACING, GOLD_STOPS, TEXT_LINES,
	HAT_WIDTH_RATIO, HAT_HEIGHT_RATIO, HAT_CENTER_Y_RATIO, HAT_FUNNEL_X, HAT_FUNNEL_Y,
	HAT_RED, HAT_GOLD, HAT_ALPHA
} from './hologram-config'
import type { HueStop, TextLine } from './hologram-config'

const TAU = Math.PI * 2
const FRAME_MS = 1000 / FPS_CAP

type TextSprite = {
	canvas: any
	width: number
	height: number
	font: string
	charX: number[]
	charW: number[]
	gradient: any
	line: TextLine
	drawX: number
	drawY: number
}

function clamp01(v: number): number {
	return v < 0 ? 0 : (v > 1 ? 1 : v)
}

function smooth01(p: number): number {
	const v = clamp01(p)
	return v * v * (3 - 2 * v)
}

function smooth(a: number, b: number, t: number): number {
	if (b <= a) return t >= b ? 1 : 0
	return smooth01((t - a) / (b - a))
}

function hsla(h: number, s: number, l: number, a: number): string {
	const hue = (((h % 360) + 360) % 360).toFixed(1)
	return 'hsla(' + hue + ',' + s.toFixed(0) + '%,' + l.toFixed(0) + '%,' + a.toFixed(3) + ')'
}

/** 最短路径色相插值：连续流动，无色阶硬切 */
function hueAt(t: number): number {
	const stops: HueStop[] = HUE_CYCLE
	let i = 0
	while (i < stops.length - 2 && t >= stops[i + 1].time) i++
	const a = stops[i]
	const b = stops[i + 1]
	const span = b.time - a.time
	const p = span > 0 ? smooth01((t - a.time) / span) : 0
	let d = b.hue - a.hue
	d = ((d + 540) % 360) - 180
	return (((a.hue + d * p) % 360) + 360) % 360
}

/** 固定种子的 LCG，保证任意端、任意时刻点云完全一致 */
class Rng {
	s: number = 0
	constructor(seed: number) { this.s = seed % 4294967296 }
	next(): number {
		this.s = (this.s * 1664525 + 1013904223) % 4294967296
		return this.s / 4294967296
	}
}

export class HologramEngine {
	platform: any = null
	canvas: any = null
	ctx: any = null

	width: number = 0
	height: number = 0
	dpr: number = 1
	S: number = 1
	cx: number = 0
	treeH: number = 0
	R: number = 0
	starY: number = 0
	treeTopY: number = 0
	treeBottomY: number = 0
	textTopY: number = 0
	hatCY: number = 0

	// rAF / 定时器状态
	running: boolean = false
	destroyed: boolean = false
	started: boolean = false
	startTime: number = 0
	lastFrameTime: number = 0
	lastNow: number = -1
	pausedAt: number = -1
	rafId: number = -1
	timerId: number = -1
	rafKind: number = 0 // 1=canvas rAF, 2=H5 rAF, 3=setTimeout

	// 离屏缓存
	glowBase: any = null
	glowTinted: any = null
	hazeBase: any = null
	hazeTinted: any = null
	hatRed: any = null
	hatGold: any = null
	starSprite: any = null
	sparkleSprite: any = null
	bgSprite: any = null
	canvasSourceSupported: boolean = false
	spriteOK: boolean = false
	lastHue: number = -1
	textSprites: TextSprite[] = []

	// 沿光纤伞面分布的粒子（相对树心 / 树底的偏移，避免每帧三角函数）
	px: number[] = []
	py: number[] = []
	h01: number[] = []
	rank: number[] = []
	seed: number[] = []
	front: number[] = []
	sizeK: number[] = []
	volume: number[] = [] // 1=自由体积粒子（更暗），0=贴附伞面的表面粒子
	white: number[] = []
	// 层叠放射光纤：起点 / 二次贝塞尔控制点 / 末端（相对树心与树底的偏移）
	fibL: number[] = []
	fibX0: number[] = []
	fibY0: number[] = []
	fibCX: number[] = []
	fibCY: number[] = []
	fibX1: number[] = []
	fibY1: number[] = []
	fibBack: number[] = [] // 1=背面（先画、更暗更细），0=正面
	fibTip: number[] = [] // 1=该枝条末端带高光
	// 按绘图顺序预排好的索引：先背面后正面，画家算法制造纵深
	fibOrder: number[] = []

	// 帽子粒子
	hatX: number[] = []
	hatY: number[] = []
	hatDX: number[] = []
	hatDY: number[] = []
	hatColor: number[] = []
	hatSeed: number[] = []
	hatSize: number[] = []

	// 背景星点 / 文字闪粉
	bgStars: number[] = []
	sparkleX: number[] = []
	sparkleY: number[] = []
	sparkleSeed: number[] = []

	// 每帧统一状态
	phase: number = 0
	hue: number = 166
	growth: number = 0
	collapse: number = 1
	treeEnv: number = 0
	textEnv: number = 0
	sparkleEnv: number = 0
	spiralEnv: number = 0
	ringEnv: number = 0
	hatDisp: number = 0
	hatAlpha: number = 1

	constructor(platform: any) {
		this.platform = platform
	}

	// ---------------- 生命周期 ----------------

	attach(canvas: any, width: number, height: number, dpr: number): boolean {
		if (this.destroyed || canvas == null || width <= 0 || height <= 0) return false
		let ctx: any = null
		if (typeof canvas.getContext === 'function') ctx = canvas.getContext('2d')
		if (ctx == null) return false

		this.canvas = canvas
		this.ctx = ctx
		this.width = width
		this.height = height
		this.dpr = dpr > 0 ? dpr : 1
		this.S = Math.min(height / DESIGN_HEIGHT, width / DESIGN_WIDTH)

		if (typeof canvas.width === 'number') canvas.width = Math.floor(width * this.dpr)
		if (typeof canvas.height === 'number') canvas.height = Math.floor(height * this.dpr)
		if (typeof ctx.setTransform === 'function') ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
		else if (typeof ctx.scale === 'function') ctx.scale(this.dpr, this.dpr)

		this.computeLayout()
		this.buildSprites()
		this.buildParticles()
		this.buildHat()
		this.buildText()
		this.loadFont()
		return true
	}

	start(): void {
		if (this.destroyed || this.running || this.ctx == null || this.canvas == null) return
		this.running = true
		this.schedule()
	}

	pause(): void {
		if (this.destroyed) return
		this.running = false
		this.cancelScheduled()
		if (this.lastNow >= 0) this.pausedAt = this.lastNow
	}

	resume(): void {
		if (this.destroyed || this.running || this.ctx == null || this.canvas == null) return
		this.running = true
		this.schedule()
	}

	destroy(): void {
		if (this.destroyed) return
		this.destroyed = true
		this.running = false
		this.cancelScheduled()
		this.canvas = null
		this.ctx = null
		this.platform = null
		this.glowBase = null
		this.glowTinted = null
		this.hazeBase = null
		this.hazeTinted = null
		this.hatRed = null
		this.hatGold = null
		this.starSprite = null
		this.sparkleSprite = null
		this.bgSprite = null
		this.textSprites = []
		this.px = []
		this.py = []
		this.h01 = []
		this.rank = []
		this.seed = []
		this.front = []
		this.sizeK = []
		this.volume = []
		this.white = []
		this.fibL = []
		this.fibX0 = []
		this.fibY0 = []
		this.fibCX = []
		this.fibCY = []
		this.fibX1 = []
		this.fibY1 = []
		this.fibBack = []
		this.fibTip = []
		this.fibOrder = []
		this.hatX = []
		this.hatY = []
		this.hatDX = []
		this.hatDY = []
		this.hatColor = []
		this.hatSeed = []
		this.hatSize = []
		this.bgStars = []
		this.sparkleX = []
		this.sparkleY = []
		this.sparkleSeed = []
	}

	schedule(): void {
		if (this.destroyed || !this.running) return
		const self = this
		const c: any = this.canvas
		if (c != null && typeof c.requestAnimationFrame === 'function') {
			this.rafKind = 1
			this.rafId = c.requestAnimationFrame((ts: number): void => { self.tick(ts) })
			return
		}
		// #ifdef H5
		if (typeof requestAnimationFrame === 'function') {
			this.rafKind = 2
			this.rafId = requestAnimationFrame((ts: number): void => { self.tick(ts) })
			return
		}
		// #endif
		this.rafKind = 3
		this.timerId = setTimeout((): void => { self.tick(Date.now()) }, FRAME_MS)
	}

	cancelScheduled(): void {
		const c: any = this.canvas
		if (this.rafKind === 1 && c != null && typeof c.cancelAnimationFrame === 'function') {
			c.cancelAnimationFrame(this.rafId)
		} else if (this.rafKind === 2) {
			// #ifdef H5
			if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.rafId)
			// #endif
		} else if (this.rafKind === 3) {
			clearTimeout(this.timerId)
		}
		this.rafId = -1
		this.timerId = -1
		this.rafKind = 0
	}

	tick(ts: number): void {
		if (this.destroyed || !this.running || this.ctx == null || this.canvas == null) return
		const now: number = typeof ts === 'number' && ts >= 0 ? ts : Date.now()
		this.lastNow = now
		if (!this.started) {
			this.started = true
			this.startTime = now
			this.lastFrameTime = now - FRAME_MS
		} else if (this.pausedAt >= 0) {
			// 隐藏期间的时长补到起点上，恢复后 t 从暂停处续播
			this.startTime += now - this.pausedAt
			this.pausedAt = -1
			this.lastFrameTime = now
		}
		if (now - this.lastFrameTime < FRAME_MS - 0.5) {
			this.schedule()
			return
		}
		this.lastFrameTime = now
		const elapsed = now - this.startTime
		const t = ((elapsed % DURATION) + DURATION) % DURATION
		this.render(t)
		this.schedule()
	}

	// ---------------- 布局与离屏资源 ----------------

	computeLayout(): void {
		const S = this.S
		this.cx = this.width / 2
		this.treeH = this.height * TREE_HEIGHT_RATIO
		this.R = this.width * TREE_WIDTH_RATIO / 2
		const starOffset = STAR_OFFSET * S
		const textGap = this.height * TEXT_GAP_RATIO
		const textBlock = (TEXT_LINES[0].fontSize + TEXT_LINE_GAP + TEXT_LINES[1].fontSize) * S * 1.05
		const total = starOffset + this.treeH + textGap + textBlock
		this.starY = (this.height - total) / 2
		this.treeTopY = this.starY + starOffset
		this.treeBottomY = this.treeTopY + this.treeH
		this.textTopY = this.treeBottomY + textGap
		this.hatCY = this.height * HAT_CENTER_Y_RATIO
	}

	makeOffscreen(w: number, h: number): any {
		const px = Math.max(1, Math.floor(w))
		const py = Math.max(1, Math.floor(h))
		const p: any = this.platform
		if (p != null && typeof p.createOffscreenCanvas === 'function') {
			const c = p.createOffscreenCanvas({ type: '2d', width: px, height: py })
			if (c != null) return c
		}
		// #ifdef MP-WEIXIN
		const gw: any = typeof globalThis !== 'undefined' ? (globalThis as any) : null
		if (gw != null && gw.wx != null && typeof gw.wx.createOffscreenCanvas === 'function') {
			const c2 = gw.wx.createOffscreenCanvas({ type: '2d', width: px, height: py })
			if (c2 != null) return c2
		}
		// #endif
		// #ifdef H5
		const gh: any = typeof globalThis !== 'undefined' ? (globalThis as any) : null
		if (gh != null && gh.document != null && typeof gh.document.createElement === 'function') {
			const c3 = gh.document.createElement('canvas')
			if (c3 != null) {
				c3.width = px
				c3.height = py
				return c3
			}
		}
		// #endif
		return null
	}

	ctx2d(c: any): any {
		if (c == null || typeof c.getContext !== 'function') return null
		const ctx = c.getContext('2d')
		return ctx != null ? ctx : null
	}

	/** 用预渲染的白色径向渐变 sprite 做 source-in 着色，色相每帧精确连续、无需重建渐变 */
	tint(base: any, size: number, color: string): any {
		if (base == null || !this.canvasSourceSupported) return null
		const c = this.makeOffscreen(size, size)
		const g = this.ctx2d(c)
		if (g == null) return null
		g.globalCompositeOperation = 'source-over'
		g.globalAlpha = 1
		if (typeof g.drawImage !== 'function') return null
		g.drawImage(base, 0, 0)
		g.globalCompositeOperation = 'source-in'
		g.fillStyle = color
		g.fillRect(0, 0, size, size)
		g.globalCompositeOperation = 'source-over'
		return c
	}

	buildSprites(): void {
		const P = PARTICLE_SPRITE_SIZE
		this.glowBase = this.makeOffscreen(P, P)
		const g = this.ctx2d(this.glowBase)
		if (g != null && typeof g.createRadialGradient === 'function') {
			const r = P / 2
			const grad = g.createRadialGradient(r, r, 0, r, r, r)
			grad.addColorStop(0, 'rgba(255,255,255,1)')
			grad.addColorStop(0.16, 'rgba(255,255,255,0.72)')
			grad.addColorStop(0.45, 'rgba(255,255,255,0.18)')
			grad.addColorStop(1, 'rgba(255,255,255,0)')
			g.fillStyle = grad
			g.fillRect(0, 0, P, P)
		} else {
			this.glowBase = null
		}

		// 检测「离屏 canvas 作为 drawImage 源」是否被该端支持，不支持则走无 sprite 的降级路径
		this.canvasSourceSupported = false
		if (this.glowBase != null) {
			const probe = this.makeOffscreen(P, P)
			const pg = this.ctx2d(probe)
			if (pg != null && typeof pg.drawImage === 'function') {
				try {
					pg.drawImage(this.glowBase, 0, 0)
					if (typeof pg.getImageData === 'function') {
						const d = pg.getImageData(P / 2, P / 2, 1, 1)
						if (d != null && d.data != null && d.data.length > 3) {
							this.canvasSourceSupported = d.data[3] > 0
						}
					} else {
						this.canvasSourceSupported = true
					}
				} catch (e) {
					this.canvasSourceSupported = false
				}
			}
		}

		this.glowTinted = this.canvasSourceSupported ? this.makeOffscreen(P, P) : null
		this.hatRed = this.tint(this.glowBase, P, HAT_RED)
		this.hatGold = this.tint(this.glowBase, P, HAT_GOLD)
		this.sparkleSprite = this.tint(this.glowBase, P, 'hsla(43,100%,78%,1)')
		this.spriteOK = this.canvasSourceSupported && this.glowBase != null && this.glowTinted != null
		this.hazeBase = this.spriteOK ? this.buildHazeSprite() : null
		this.hazeTinted = this.spriteOK ? this.makeOffscreen(HAZE_SPRITE_SIZE, HAZE_SPRITE_SIZE) : null
		this.lastHue = -1
		this.starSprite = this.buildStarSprite()
		this.bgSprite = this.buildBackground()
	}

	/** 体积雾底图：非常柔的径向渐变，用于给树体铺一层纵深光晕 */
	buildHazeSprite(): any {
		const N = HAZE_SPRITE_SIZE
		const c = this.makeOffscreen(N, N)
		const g = this.ctx2d(c)
		if (g == null) return null
		if (typeof g.createRadialGradient !== 'function') return null
		const m = N / 2
		const grad = g.createRadialGradient(m, m, 0, m, m, m)
		grad.addColorStop(0, 'rgba(255,255,255,0.55)')
		grad.addColorStop(0.28, 'rgba(255,255,255,0.3)')
		grad.addColorStop(0.62, 'rgba(255,255,255,0.09)')
		grad.addColorStop(1, 'rgba(255,255,255,0)')
		g.fillStyle = grad
		g.fillRect(0, 0, N, N)
		return c
	}

	buildStarSprite(): any {
		if (!this.canvasSourceSupported) return null
		const N = STAR_SPRITE_SIZE
		const c = this.makeOffscreen(N, N)
		const g = this.ctx2d(c)
		if (g == null) return null
		const m = N / 2
		g.globalCompositeOperation = 'lighter'
		if (typeof g.createRadialGradient === 'function') {
			const halo = g.createRadialGradient(m, m, 0, m, m, m * 0.7)
			halo.addColorStop(0, 'rgba(255,251,238,0.95)')
			halo.addColorStop(0.1, 'rgba(255,242,212,0.55)')
			halo.addColorStop(0.35, 'rgba(255,226,180,0.12)')
			halo.addColorStop(1, 'rgba(255,214,160,0)')
			g.fillStyle = halo
			g.fillRect(0, 0, N, N)
		}
		if (typeof g.createLinearGradient === 'function') {
			const gh = g.createLinearGradient(0, 0, N, 0)
			gh.addColorStop(0, 'rgba(255,240,210,0)')
			gh.addColorStop(0.42, 'rgba(255,245,225,0.5)')
			gh.addColorStop(0.5, 'rgba(255,252,242,1)')
			gh.addColorStop(0.58, 'rgba(255,245,225,0.5)')
			gh.addColorStop(1, 'rgba(255,240,210,0)')
			g.fillStyle = gh
			g.fillRect(0, m - 1.4, N, 2.8)
			const gv = g.createLinearGradient(0, 0, 0, N)
			gv.addColorStop(0, 'rgba(255,240,210,0)')
			gv.addColorStop(0.42, 'rgba(255,245,225,0.5)')
			gv.addColorStop(0.5, 'rgba(255,252,242,1)')
			gv.addColorStop(0.58, 'rgba(255,245,225,0.5)')
			gv.addColorStop(1, 'rgba(255,240,210,0)')
			g.fillStyle = gv
			g.fillRect(m - 1.4, 0, 2.8, N)
			// 柔和的宽光晕，制造 bloom 感
			const soft = g.createLinearGradient(0, 0, N, 0)
			soft.addColorStop(0, 'rgba(255,235,195,0)')
			soft.addColorStop(0.5, 'rgba(255,235,195,0.14)')
			soft.addColorStop(1, 'rgba(255,235,195,0)')
			g.fillStyle = soft
			g.fillRect(0, m - 7, N, 14)
		}
		g.beginPath()
		for (let i = 0; i < 4; i++) {
			const a = Math.PI / 4 + i * Math.PI / 2
			const dx = Math.cos(a) * m * 0.36
			const dy = Math.sin(a) * m * 0.36
			g.moveTo(m - dx, m - dy)
			g.lineTo(m + dx, m + dy)
		}
		g.strokeStyle = 'rgba(255,238,208,0.3)'
		g.lineWidth = 1
		g.stroke()
		g.fillStyle = WARM_WHITE
		g.fillRect(m - 2, m - 2, 4, 4)
		return c
	}

	buildBackground(): any {
		const rng = new Rng(PARTICLE_SEED + 97)
		const w = Math.max(1, Math.floor(this.width))
		const h = Math.max(1, Math.floor(this.height))
		this.bgStars = []
		for (let i = 0; i < BG_STAR_COUNT; i++) {
			this.bgStars.push(rng.next() * w)
			this.bgStars.push(rng.next() * h)
			this.bgStars.push(2 + rng.next() * 7)
			this.bgStars.push(0.06 + rng.next() * 0.16)
		}
		if (!this.spriteOK) return null
		const c = this.makeOffscreen(w, h)
		const g = this.ctx2d(c)
		if (g == null) return null
		const dots = Math.floor(w * h / BG_NOISE_DENSITY)
		g.fillStyle = '#FFFFFF'
		for (let i = 0; i < dots; i++) {
			g.globalAlpha = BG_NOISE_ALPHA * (0.4 + 0.6 * rng.next())
			g.fillRect(Math.floor(rng.next() * w), Math.floor(rng.next() * h), 1, 1)
		}
		for (let i = 0; i < BG_STAR_COUNT; i++) {
			const x = this.bgStars[i * 4]
			const y = this.bgStars[i * 4 + 1]
			const s = this.bgStars[i * 4 + 2]
			g.globalAlpha = this.bgStars[i * 4 + 3] * 0.7
			if (typeof g.drawImage === 'function' && this.glowBase != null) {
				g.drawImage(this.glowBase, x - s / 2, y - s / 2, s, s)
			}
		}
		g.globalAlpha = 1
		return c
	}

	buildParticles(): void {
		this.px = []
		this.py = []
		this.h01 = []
		this.rank = []
		this.seed = []
		this.front = []
		this.sizeK = []
		this.volume = []
		this.white = []
		this.fibL = []
		this.fibX0 = []
		this.fibY0 = []
		this.fibCX = []
		this.fibCY = []
		this.fibX1 = []
		this.fibY1 = []
		this.fibBack = []
		this.fibTip = []
		this.fibOrder = []
		const rng = new Rng(PARTICLE_SEED)
		// 粒子贴着每一层的放射光纤伞面分布，外缘更密，形成雾状枝叶；
		// 另有部分粒子自由填充锥体内部，把层间空隙连成连续雾体
		for (let i = 0; i < PARTICLE_COUNT; i++) {
			const volume = rng.next() < PARTICLE_VOLUME_RATIO
			let hj = 0
			let r = 0
			let y = 0
			if (volume) {
				hj = rng.next()
				r = this.R * (1 - hj) * Math.pow(rng.next(), 0.55) * 0.95
				y = -this.treeH * hj + r * FIBER_SAG_RATIO * 0.4 * (rng.next() - 0.3)
			} else {
				const layer = Math.floor(rng.next() * TREE_LAYERS)
				hj = (layer + 0.5) / TREE_LAYERS
				const along = Math.pow(rng.next(), 0.72)
				r = this.R * (1 - hj) * (FIBER_INNER + (1 - FIBER_INNER) * along) * (0.88 + 0.2 * rng.next())
				// 上下沿留毛边：裙摆高度内随机抖动，避免层与层之间出现生硬的水平切线
				const sag = r * FIBER_SAG_RATIO
				const yTop = -this.treeH * (hj + 0.45 / TREE_LAYERS) - sag * 0.2 + sag * 1.4 * rng.next()
				y = yTop
			}
			const theta = TAU * rng.next()
			this.h01.push(hj)
			this.px.push(r * Math.sin(theta))
			this.py.push(y + r * Math.cos(theta) * DEPTH_TILT)
			this.front.push(0.5 + 0.5 * Math.cos(theta))
			this.rank.push(rng.next())
			this.seed.push(rng.next())
			this.sizeK.push(rng.next())
			this.volume.push(volume ? 1 : 0)
			this.white.push(rng.next() < PARTICLE_WHITE_RATIO ? 1 : 0)
		}
		// 每层一束放射光纤细线：起点在枝心、末端向外下垂，用二次贝塞尔弯出枝条弧线
		const back: number[] = []
		const front: number[] = []
		for (let l = 0; l < TREE_LAYERS; l++) {
			const hj = (l + 0.5) / TREE_LAYERS
			const yTop = -this.treeH * (hj + 0.45 / TREE_LAYERS)
			for (let f = 0; f < FIBERS_PER_LAYER; f++) {
				const idx = l * FIBERS_PER_LAYER + f
				const theta = TAU * f / FIBERS_PER_LAYER + l * 0.21 + (rng.next() - 0.5) * 0.045
				const sn = Math.sin(theta)
				const cs = Math.cos(theta)
				const depth = 0.5 + 0.5 * cs // 1=正对镜头（靠前），0=树背面
				const len = 0.55 + 0.5 * rng.next()
				const r1 = this.R * (1 - hj) * len
				// 起点半径随机错开，避免所有枝条堆在同一根轴上形成过亮的竖直针芯
				const r0 = r1 * (FIBER_INNER + 0.42 * rng.next())
				// 下垂量与该层半径成正比：各层裙摆斜率一致，顶部不会被拉成竖直针刺
				const d = r1 * FIBER_SAG_RATIO * (0.45 + 0.9 * rng.next())
				const y0 = yTop - d * 0.18 * rng.next()
				// 控制点略低于两端连线中点，枝条呈下垂弧度，读起来像有厚度的伞骨
				const rc = (r0 + r1) * 0.5
				const yc = y0 + d * 0.5 + (r1 - r0) * FIBER_BOW * 0.35
				this.fibL.push(hj)
				this.fibX0.push(r0 * sn)
				this.fibY0.push(y0 + r0 * cs * DEPTH_TILT)
				this.fibCX.push(rc * sn)
				this.fibCY.push(yc + rc * cs * DEPTH_TILT)
				this.fibX1.push(r1 * sn)
				this.fibY1.push(y0 + d + r1 * cs * DEPTH_TILT)
				const isBack = depth < 0.5
				this.fibBack.push(isBack ? 1 : 0)
				this.fibTip.push(depth > 0.62 && rng.next() < 0.42 ? 1 : 0)
				if (isBack) back.push(idx)
				else front.push(idx)
			}
		}
		// 预排绘图顺序：背面枝条先画（更暗更细），正面枝条后画压在上面 → 遮挡与纵深
		for (let i = 0; i < back.length; i++) this.fibOrder.push(back[i])
		for (let i = 0; i < front.length; i++) this.fibOrder.push(front[i])
	}

	buildHat(): void {
		this.hatX = []
		this.hatY = []
		this.hatDX = []
		this.hatDY = []
		this.hatColor = []
		this.hatSeed = []
		this.hatSize = []
		const rng = new Rng(PARTICLE_SEED + 811)
		const hatW = this.width * HAT_WIDTH_RATIO
		const hatH = this.height * HAT_HEIGHT_RATIO
		const S = this.S
		for (let i = 0; i < HAT_PARTICLE_COUNT; i++) {
			const pick = rng.next()
			let lx = 0
			let ly = 0
			let gold = 0
			if (pick < 0.76) {
				const u = Math.pow(rng.next(), 0.85)
				const half = (hatW / 2) * (1 - u) * 0.92 + 2 * S
				lx = (rng.next() * 2 - 1) * half + 0.16 * hatW * u * u
				ly = -u * hatH
				gold = rng.next() < 0.22 ? 1 : 0
			} else if (pick < 0.94) {
				lx = (rng.next() * 2 - 1) * hatW * 0.6
				ly = (rng.next() - 0.35) * hatH * 0.1
				gold = 1
			} else {
				const a = rng.next() * TAU
				const rr = Math.sqrt(rng.next()) * hatW * 0.1
				lx = 0.16 * hatW + Math.cos(a) * rr
				ly = -hatH - hatW * 0.06 + Math.sin(a) * rr
				gold = 1
			}
			const up = -ly / hatH
			this.hatX.push(this.cx + lx)
			this.hatY.push(this.hatCY + ly)
			this.hatDX.push((rng.next() * 2 - 1) * this.width * HAT_FUNNEL_X * (0.2 + 0.8 * up))
			this.hatDY.push(-this.height * HAT_FUNNEL_Y * (0.35 + 0.65 * up) * (0.7 + 0.6 * rng.next()))
			this.hatColor.push(gold)
			this.hatSeed.push(rng.next())
			this.hatSize.push(rng.next())
		}
	}

	buildText(): void {
		this.textSprites = []
		this.sparkleX = []
		this.sparkleY = []
		this.sparkleSeed = []
		const S = this.S
		const ctx: any = this.ctx
		const canMeasure = ctx != null && typeof ctx.measureText === 'function'
		for (let i = 0; i < TEXT_LINES.length; i++) {
			const line = TEXT_LINES[i]
			const fs = line.fontSize * S
			const font = 'italic ' + fs.toFixed(1) + 'px ' + SCRIPT_FONT_STACK
			const charW: number[] = []
			const charX: number[] = []
			let total = 0
			if (canMeasure) ctx.font = font
			for (let j = 0; j < line.text.length; j++) {
				let cw = fs * 0.55
				if (canMeasure) {
					const m = ctx.measureText(line.text.charAt(j))
					if (m != null && m.width != null) cw = m.width
				}
				charW.push(cw)
				total += cw
			}
			const pad = fs * 0.5
			const w = total + pad * 2
			const h = fs * 1.8
			let x = pad
			for (let j = 0; j < charW.length; j++) {
				charX.push(x)
				x += charW[j]
			}
			const drawX = this.cx - w / 2
			const drawY = i === 0 ? this.textTopY : this.textTopY + (TEXT_LINES[0].fontSize + TEXT_LINE_GAP) * S
			const c = this.spriteOK ? this.makeOffscreen(w, h) : null
			const g = this.ctx2d(c)
			let gradient: any = null
			if (g != null) {
				if (typeof g.createLinearGradient === 'function') {
					gradient = g.createLinearGradient(0, 0, w, 0)
					for (let k = 0; k < GOLD_STOPS.length; k++) {
						gradient.addColorStop(k / (GOLD_STOPS.length - 1), GOLD_STOPS[k])
					}
				} else {
					gradient = GOLD_STOPS[1]
				}
				g.font = font
				g.textBaseline = 'middle'
				g.textAlign = 'left'
				g.globalCompositeOperation = 'lighter'
				g.strokeStyle = 'rgba(255,190,70,0.16)'
				g.lineWidth = fs * 0.16
				g.strokeText(line.text, pad, h / 2)
				g.strokeStyle = 'rgba(255,228,160,0.34)'
				g.lineWidth = fs * 0.05
				g.strokeText(line.text, pad, h / 2)
				g.fillStyle = gradient
				g.fillText(line.text, pad, h / 2)
			} else if (ctx != null && typeof ctx.createLinearGradient === 'function') {
				gradient = ctx.createLinearGradient(drawX, 0, drawX + w, 0)
				for (let k = 0; k < GOLD_STOPS.length; k++) {
					gradient.addColorStop(k / (GOLD_STOPS.length - 1), GOLD_STOPS[k])
				}
			} else {
				gradient = GOLD_STOPS[1]
			}
			this.textSprites.push({
				canvas: c, width: w, height: h, font: font,
				charX: charX, charW: charW, gradient: gradient,
				line: line, drawX: drawX, drawY: drawY
			})
		}
		const rng = new Rng(PARTICLE_SEED + 1301)
		const first = this.textSprites[0]
		const last = this.textSprites[this.textSprites.length - 1]
		if (first != null && last != null) {
			const boxW = Math.max(first.width, last.width)
			const boxH = last.drawY + last.height - first.drawY
			for (let i = 0; i < SPARKLE_COUNT; i++) {
				this.sparkleX.push(this.cx - boxW / 2 + rng.next() * boxW)
				this.sparkleY.push(first.drawY + rng.next() * boxH)
				this.sparkleSeed.push(rng.next())
			}
		}
	}

	/** 配置了网络花体字体时才调用，失败静默保留回退字体栈 */
	loadFont(): void {
		if (SCRIPT_FONT_URL.length === 0) return
		const p: any = this.platform
		if (p == null || typeof p.loadFontFace !== 'function') return
		const self = this
		p.loadFontFace({
			family: SCRIPT_FONT_FAMILY,
			source: 'url("' + SCRIPT_FONT_URL + '")',
			global: true,
			success: (): void => { if (!self.destroyed) self.buildText() },
			fail: (): void => { }
		})
	}

	// ---------------- 每帧渲染 ----------------

	render(t: number): void {
		const ctx: any = this.ctx
		if (ctx == null) return

		this.phase = TAU * t / DURATION
		this.hue = hueAt(t)
		this.growth = clamp01((t - GROWTH_START) / (GROWTH_END - GROWTH_START))
		this.collapse = 1 - smooth(OUTRO_START, OUTRO_START + OUTRO_COLLAPSE_MS, t)
		const appear = smooth(GROWTH_START, GROWTH_START + 650, t)
		this.treeEnv = appear * this.collapse
		this.ringEnv = appear * this.collapse
		this.spiralEnv = smooth(GROWTH_START, GROWTH_START + 500, t) * this.collapse
		this.textEnv = this.collapse
		this.sparkleEnv = clamp01((t - TEXT_LINES[0].revealStart) / (TEXT_LINES[0].revealEnd - TEXT_LINES[0].revealStart)) * this.collapse
		if (t <= INTRO_HAT_FADE_START) {
			this.hatDisp = 0
			this.hatAlpha = 1
		} else if (t < INTRO_END) {
			const p = smooth(INTRO_HAT_FADE_START, INTRO_END, t)
			this.hatDisp = p
			this.hatAlpha = 1 - p
		} else if (t < OUTRO_START) {
			this.hatDisp = 1
			this.hatAlpha = 0
		} else {
			const p = smooth(OUTRO_START, DURATION, t)
			this.hatDisp = 1 - p
			this.hatAlpha = p
		}
		if (this.hue !== this.lastHue) {
			this.tintGlow(this.hue)
			this.lastHue = this.hue
		}

		ctx.globalCompositeOperation = 'source-over'
		ctx.globalAlpha = 1
		ctx.fillStyle = '#000000'
		ctx.fillRect(0, 0, this.width, this.height)
		this.drawBackground()

		ctx.globalCompositeOperation = 'lighter'
		this.drawRings()
		this.drawHaze()
		this.drawFibers()
		this.drawParticles()
		this.drawSpiral(t)
		this.drawText(t)
		this.drawSparkles()
		this.drawHat()
		this.drawCaption()
		this.drawStar()

		ctx.globalAlpha = 1
		ctx.globalCompositeOperation = 'source-over'
	}

	tintGlow(hue: number): void {
		if (!this.spriteOK || this.glowBase == null) return
		const P = PARTICLE_SPRITE_SIZE
		const g = this.ctx2d(this.glowTinted)
		if (g == null) return
		g.globalCompositeOperation = 'source-over'
		g.globalAlpha = 1
		g.clearRect(0, 0, P, P)
		g.drawImage(this.glowBase, 0, 0)
		g.globalCompositeOperation = 'source-in'
		g.fillStyle = hsla(hue, HUE_SATURATION, HUE_LIGHTNESS, 1)
		g.fillRect(0, 0, P, P)
		g.globalCompositeOperation = 'source-over'
		// 体积雾与粒子同色相同步着色，避免出现两套色
		const hg = this.ctx2d(this.hazeTinted)
		if (hg != null && this.hazeBase != null) {
			const N = HAZE_SPRITE_SIZE
			hg.globalCompositeOperation = 'source-over'
			hg.globalAlpha = 1
			hg.clearRect(0, 0, N, N)
			hg.drawImage(this.hazeBase, 0, 0)
			hg.globalCompositeOperation = 'source-in'
			hg.fillStyle = hsla(hue, HUE_SATURATION, HUE_LIGHTNESS, 1)
			hg.fillRect(0, 0, N, N)
			hg.globalCompositeOperation = 'source-over'
		}
	}

	drawBackground(): void {
		const ctx: any = this.ctx
		if (this.bgSprite != null && typeof ctx.drawImage === 'function') {
			ctx.drawImage(this.bgSprite, 0, 0, this.width, this.height)
			return
		}
		ctx.fillStyle = '#FFFFFF'
		for (let i = 0; i < BG_STAR_COUNT; i++) {
			const k = i * 4
			ctx.globalAlpha = this.bgStars[k + 3]
			ctx.fillRect(this.bgStars[k], this.bgStars[k + 1], this.bgStars[k + 2] * 0.5, this.bgStars[k + 2] * 0.5)
		}
		ctx.globalAlpha = 1
	}

	drawRings(): void {
		const env = this.ringEnv
		if (env <= 0.001) return
		const ctx: any = this.ctx
		if (typeof ctx.ellipse !== 'function') return
		const c = this.collapse
		const h = this.hue
		const S = this.S
		const baseRy = Math.max(3 * S, this.R * DEPTH_TILT * 1.2)
		ctx.globalAlpha = 1
		ctx.beginPath()
		ctx.ellipse(this.cx, this.treeBottomY, this.R * 0.98 * c, baseRy * c, 0, 0, TAU)
		ctx.strokeStyle = hsla(h, 100, 66, RING_ALPHA * env * 0.22)
		ctx.lineWidth = RING_LINE_WIDTH * S * 5
		ctx.stroke()
		ctx.strokeStyle = hsla(h, 100, 80, RING_ALPHA * env)
		ctx.lineWidth = RING_LINE_WIDTH * S
		ctx.stroke()
		// 星下方亮起的小光环
		ctx.beginPath()
		ctx.ellipse(this.cx, this.treeTopY + this.treeH * 0.06 * c, this.R * 0.2 * c, Math.max(2 * S, this.R * 0.2 * DEPTH_TILT) * c, 0, 0, TAU)
		ctx.strokeStyle = hsla(h, 100, 72, RING_ALPHA * env * 0.7)
		ctx.lineWidth = RING_LINE_WIDTH * S
		ctx.stroke()
	}

	/** 层叠枝叶：背面枝条先画（暗、细）再画正面（亮、粗），叠出圆锥的厚度与遮挡 */
	drawFibers(): void {
		const env = this.treeEnv
		if (env <= 0.001) return
		const ctx: any = this.ctx
		const c = this.collapse
		const S = this.S
		const bx = this.cx
		const by = this.treeBottomY
		const limit = this.growth + 1 / TREE_LAYERS
		const hasCurve = typeof ctx.quadraticCurveTo === 'function'
		ctx.globalAlpha = 1

		// 背面一批：整批一个 path
		ctx.beginPath()
		let backCount = 0
		for (let k = 0; k < this.fibOrder.length; k++) {
			const i = this.fibOrder[k]
			if (this.fibBack[i] === 0) break
			if (this.fibL[i] > limit) continue
			ctx.moveTo(bx + this.fibX0[i] * c, by + this.fibY0[i] * c)
			if (hasCurve) {
				ctx.quadraticCurveTo(bx + this.fibCX[i] * c, by + this.fibCY[i] * c,
					bx + this.fibX1[i] * c, by + this.fibY1[i] * c)
			} else {
				ctx.lineTo(bx + this.fibX1[i] * c, by + this.fibY1[i] * c)
			}
			backCount++
		}
		if (backCount > 0) {
			ctx.strokeStyle = hsla(this.hue, 100, 58, FIBER_BACK_ALPHA * env)
			ctx.lineWidth = FIBER_BACK_WIDTH * S
			ctx.stroke()
		}

		// 正面一批：先铺一层宽柔光，再压高亮细线
		ctx.beginPath()
		let frontCount = 0
		for (let k = 0; k < this.fibOrder.length; k++) {
			const i = this.fibOrder[k]
			if (this.fibBack[i] === 1) continue
			if (this.fibL[i] > limit) continue
			ctx.moveTo(bx + this.fibX0[i] * c, by + this.fibY0[i] * c)
			if (hasCurve) {
				ctx.quadraticCurveTo(bx + this.fibCX[i] * c, by + this.fibCY[i] * c,
					bx + this.fibX1[i] * c, by + this.fibY1[i] * c)
			} else {
				ctx.lineTo(bx + this.fibX1[i] * c, by + this.fibY1[i] * c)
			}
			frontCount++
		}
		if (frontCount === 0) return
		ctx.strokeStyle = hsla(this.hue, 100, 62, FIBER_GLOW_ALPHA * env)
		ctx.lineWidth = FIBER_GLOW_WIDTH * S
		ctx.stroke()
		ctx.strokeStyle = hsla(this.hue, 100, 80, FIBER_FRONT_ALPHA * env)
		ctx.lineWidth = FIBER_FRONT_WIDTH * S
		ctx.stroke()

		// 正面枝条外缘高光：让每根枝尖有受光的亮点，强化立体颗粒感
		if (!this.spriteOK) return
		const tipSize = FIBER_TIP_SIZE * S
		for (let k = 0; k < this.fibOrder.length; k++) {
			const i = this.fibOrder[k]
			if (this.fibBack[i] === 1 || this.fibTip[i] === 0) continue
			if (this.fibL[i] > limit) continue
			const tw = 0.7 + 0.3 * Math.sin(TWINKLE_CYCLES * this.phase + i * 0.7)
			ctx.globalAlpha = FIBER_TIP_ALPHA * env * tw * c
			const s = tipSize * (0.8 + 0.4 * tw)
			ctx.drawImage(this.glowTinted, bx + this.fibX1[i] * c - s / 2, by + this.fibY1[i] * c - s / 2, s, s)
		}
		ctx.globalAlpha = 1
	}

	/** 树体体积雾：树后一大团随色相变化的柔光，制造内部纵深 */
	drawHaze(): void {
		const env = this.treeEnv
		if (env <= 0.001 || this.hazeTinted == null || !this.spriteOK) return
		const ctx: any = this.ctx
		const c = this.collapse
		const w = this.R * 2 * HAZE_WIDTH_K
		const h = this.treeH * HAZE_HEIGHT_K
		ctx.globalAlpha = HAZE_ALPHA * env
		ctx.drawImage(this.hazeTinted, this.cx - w / 2, this.treeBottomY - h * 0.57, w, h)
		ctx.globalAlpha = 1
	}

	drawParticles(): void {
		const env = this.treeEnv
		if (env <= 0.001) return
		const ctx: any = this.ctx
		const c = this.collapse
		const S = this.S
		const phase = this.phase
		const useSprite = this.spriteOK
		if (!useSprite) ctx.fillStyle = hsla(this.hue, HUE_SATURATION, HUE_LIGHTNESS, 1)
		for (let i = 0; i < PARTICLE_COUNT; i++) {
			const layer = clamp01((this.growth - this.h01[i]) / (0.85 / TREE_LAYERS))
			if (layer <= 0) continue
			const dens = clamp01((this.growth * 1.05 - this.rank[i]) / 0.12)
			if (dens <= 0) continue
			const tw = 0.78 + 0.22 * Math.sin(TWINKLE_CYCLES * phase + this.seed[i] * TAU)
			const flow = Math.sin(FLOW_CYCLES * phase + this.seed[i] * TAU) * FLOW_AMPLITUDE * S
			const x = this.cx + this.px[i] * c + flow
			const y = this.treeBottomY + this.py[i] * c + flow * 0.5
			const volK = this.volume[i] === 1 ? PARTICLE_VOLUME_ALPHA_K : 1
			ctx.globalAlpha = PARTICLE_ALPHA * env * layer * dens * tw * volK * (0.42 + 0.58 * this.front[i])
			if (useSprite) {
				const s = (PARTICLE_SIZE_MIN + (PARTICLE_SIZE_MAX - PARTICLE_SIZE_MIN) * this.sizeK[i]) * S * (0.6 + 0.4 * this.front[i])
				// 少量银白闪点沿光纤叠出参考图里的高光颗粒感
				ctx.drawImage(this.white[i] === 1 ? this.glowBase : this.glowTinted, x - s / 2, y - s / 2, s, s)
			} else {
				ctx.fillRect(x - S, y - S, 2 * S, 2 * S)
			}
		}
	}

	/** 银白螺旋缎带：参数方程逐点描线，匀速自转相位在循环边界恰好为整圈 */
	drawSpiral(t: number): void {
		const env = this.spiralEnv
		if (env <= 0.001) return
		const ctx: any = this.ctx
		const c = this.collapse
		const limit = t < GROWTH_END ? this.growth : 1
		if (limit <= 0) return
		const segs = Math.max(2, Math.floor(SPIRAL_SEGMENTS * limit))
		const phase = SPIRAL_SPEED * t
		const S = this.S
		ctx.globalAlpha = 1
		ctx.beginPath()
		let headX = this.cx
		let headY = this.treeBottomY
		for (let i = 0; i <= segs; i++) {
			const s = limit * i / segs
			const a = s * SPIRAL_TURNS * TAU + phase
			const r = this.R * (1 - s) * 1.03 * c
			const x = this.cx + r * Math.sin(a)
			const y = this.treeBottomY - s * this.treeH * c + r * Math.cos(a) * DEPTH_TILT * c
			if (i === 0) ctx.moveTo(x, y)
			else ctx.lineTo(x, y)
			headX = x
			headY = y
		}
		ctx.strokeStyle = SILVER_COLOR
		ctx.globalAlpha = SILVER_GLOW_ALPHA * env
		ctx.lineWidth = SPIRAL_GLOW_WIDTH * S
		ctx.stroke()
		ctx.globalAlpha = SILVER_MID_ALPHA * env
		ctx.lineWidth = SPIRAL_MID_WIDTH * S
		ctx.stroke()
		ctx.globalAlpha = SILVER_CORE_ALPHA * env
		ctx.lineWidth = SPIRAL_CORE_WIDTH * S
		ctx.stroke()
		if (limit < 1 && this.spriteOK) {
			const s = SPIRAL_HEAD_SIZE * S
			ctx.globalAlpha = 0.85 * env
			ctx.drawImage(this.glowBase, headX - s / 2, headY - s / 2, s, s)
		}
	}

	drawText(t: number): void {
		const env = this.textEnv
		if (env <= 0.001) return
		const ctx: any = this.ctx
		const S = this.S
		for (let i = 0; i < this.textSprites.length; i++) {
			const sp = this.textSprites[i]
			const p = clamp01((t - sp.line.revealStart) / (sp.line.revealEnd - sp.line.revealStart))
			if (p <= 0) continue
			const n = sp.charX.length
			const hasSprite = sp.canvas != null && this.spriteOK
			if (!hasSprite) {
				ctx.font = sp.font
				ctx.textBaseline = 'middle'
				ctx.textAlign = 'left'
				ctx.fillStyle = sp.gradient
			}
			for (let j = 0; j < n; j++) {
				let a = sp.line.perChar ? clamp01((p - j / n) * n * 1.4) : p
				a *= env
				if (a <= 0) continue
				ctx.globalAlpha = a
				if (hasSprite) {
					const sx = Math.max(0, sp.charX[j] - 4 * S)
					const sw = Math.min(sp.width - sx, sp.charW[j] + 8 * S)
					ctx.drawImage(sp.canvas, sx, 0, sw, sp.height, sp.drawX + sx, sp.drawY, sw, sp.height)
				} else {
					ctx.fillText(sp.line.text.charAt(j), sp.drawX + sp.charX[j], sp.drawY + sp.height / 2)
				}
			}
		}
	}

	drawSparkles(): void {
		const env = this.sparkleEnv
		if (env <= 0.001) return
		const ctx: any = this.ctx
		const S = this.S
		const useSprite = this.spriteOK && this.sparkleSprite != null
		if (!useSprite) ctx.fillStyle = GOLD_STOPS[1]
		for (let i = 0; i < this.sparkleX.length; i++) {
			const tw = 0.5 + 0.5 * Math.sin((TWINKLE_CYCLES * 2) * this.phase + this.sparkleSeed[i] * TAU)
			const a = env * (0.12 + 0.88 * tw)
			ctx.globalAlpha = a
			if (useSprite) {
				const s = (3 + 4 * tw) * S
				ctx.drawImage(this.sparkleSprite, this.sparkleX[i] - s / 2, this.sparkleY[i] - s / 2, s, s)
			} else {
				ctx.fillRect(this.sparkleX[i], this.sparkleY[i], 1.5 * S, 1.5 * S)
			}
		}
	}

	/** 开场散开 / 收场收拢共用一套位移，t=0 与 t=DURATION 状态完全一致 */
	drawHat(): void {
		const a0 = this.hatAlpha
		if (a0 <= 0.001) return
		const ctx: any = this.ctx
		const S = this.S
		const d = this.hatDisp
		const useSprite = this.spriteOK && this.hatRed != null && this.hatGold != null
		if (!useSprite) ctx.fillStyle = HAT_GOLD
		for (let i = 0; i < HAT_PARTICLE_COUNT; i++) {
			const tw = 0.75 + 0.25 * Math.sin(TWINKLE_CYCLES * this.phase + this.hatSeed[i] * TAU)
			ctx.globalAlpha = HAT_ALPHA * a0 * tw
			const x = this.hatX[i] + this.hatDX[i] * d
			const y = this.hatY[i] + this.hatDY[i] * d
			if (useSprite) {
				const s = (PARTICLE_SIZE_MIN + 2 * this.hatSize[i]) * S
				ctx.drawImage(this.hatColor[i] === 1 ? this.hatGold : this.hatRed, x - s / 2, y - s / 2, s, s)
			} else {
				if (this.hatColor[i] === 0) ctx.fillStyle = HAT_RED
				else ctx.fillStyle = HAT_GOLD
				ctx.fillRect(x - S, y - S, 2 * S, 2 * S)
			}
		}
	}

	drawCaption(): void {
		const a = this.hatAlpha
		if (a <= 0.001) return
		const ctx: any = this.ctx
		const S = this.S
		const fs = INTRO_CAPTION_SIZE * S
		ctx.font = fs.toFixed(1) + 'px ' + CAPTION_FONT_STACK
		ctx.textBaseline = 'middle'
		ctx.textAlign = 'left'
		ctx.fillStyle = GOLD_STOPS[1]
		ctx.globalAlpha = a * 0.9
		const spacing = INTRO_CAPTION_SPACING * S
		let total = 0
		for (let i = 0; i < INTRO_CAPTION.length; i++) total += fs * 0.62 + spacing
		let x = this.cx - total / 2
		const y = this.hatCY + this.height * HAT_HEIGHT_RATIO * 0.42
		for (let i = 0; i < INTRO_CAPTION.length; i++) {
			ctx.fillText(INTRO_CAPTION.charAt(i), x, y)
			x += fs * 0.62 + spacing
		}
	}

	drawStar(): void {
		const ctx: any = this.ctx
		const S = this.S
		const flick = 0.84 + 0.11 * Math.sin(STAR_FLICKER_CYCLES * this.phase + 1.2)
			+ 0.05 * Math.sin(STAR_FLICKER_CYCLES_2 * this.phase + 0.4)
		const size = STAR_DRAW_SIZE * S * (0.95 + 0.05 * flick)
		ctx.globalAlpha = clamp01(flick)
		if (this.starSprite != null && this.spriteOK) {
			ctx.drawImage(this.starSprite, this.cx - size / 2, this.starY - size / 2, size, size)
		} else {
			ctx.strokeStyle = WARM_WHITE
			ctx.lineWidth = 2 * S
			ctx.beginPath()
			ctx.moveTo(this.cx - size / 2, this.starY)
			ctx.lineTo(this.cx + size / 2, this.starY)
			ctx.moveTo(this.cx, this.starY - size / 2)
			ctx.lineTo(this.cx, this.starY + size / 2)
			ctx.stroke()
		}
	}
}
