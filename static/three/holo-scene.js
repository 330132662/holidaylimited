/**
 * 3D 全息粒子圣诞树 —— Three.js 实现（仅 three core，无 addons / 无后处理依赖）
 *
 * 视觉来源：参考图为「多层裙摆粒子树 + 明亮螺旋缎带 + 顶部十字星芒 + 地面椭圆光晕 +
 * 金色手写双行文案」，纯黑背景、加法发光叠加。
 *
 * 结构：
 *  1. 粒子树：单 Points + 自定义 ShaderMaterial（~9 万点），GPU 内算颜色/生长/闪烁
 *  2. 螺旋缎带：程序化条带 BufferGeometry（加法混合 + 横截面柔边 + 外发光层）
 *  3. 星芒：CanvasTexture 十字星芒 Sprite，常亮 + 轻微闪烁
 *  4. 光环：仅保留树底地面椭圆光晕（开场空中光环已移除）
 *  5. 文字：每字符独立 CanvasTexture Sprite，逐字淡入
 *  6. 开场圣诞帽：独立 Points（红金混合），向上漏斗散开并淡出
 *
 * 所有状态由 t = (now - start) % DURATION 驱动，周期项使用整数周期正弦，保证首尾无缝。
 */
import * as THREE from './three.module.js'

const DURATION = 30000
const TAU = Math.PI * 2

// ---------------- 构图（世界单位，垂直可视高度固定） ----------------
const VIEW_H = 3.7          // 垂直可视高度，保证竖屏/横屏构图一致
const CAM_Y = 0.06
const CAM_FOV = 40
const TREE_H = 1.9
const TREE_R = 0.74
const TREE_BOTTOM = -0.95
const TREE_TOP = TREE_BOTTOM + TREE_H
const STAR_Y = TREE_TOP + 0.11
const HAT_CY = -0.24          // 帽形几何上下对称，视觉重心落在屏幕垂直中心
const TEXT1_Y = -1.20
const TEXT2_Y = -1.44
const LAYERS = 7
const TURNS = 5.5

// ---------------- 粒子规模 ----------------
const TREE_POINTS = 95000
const TRUNK_POINTS = 900
const HAT_POINTS = 12000
const DUST_POINTS = 420

// ---------------- 色相关键帧（度） ----------------
const HUE_KEYS = [
	{ t: 0, h: 165 },
	{ t: 15000, h: 165 },
	{ t: 18000, h: 45 },
	{ t: 21000, h: 325 },
	{ t: 24000, h: 268 },
	{ t: 26000, h: 178 },
	{ t: DURATION, h: 165 }
]

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)
const smooth01 = (p) => { const v = clamp01(p); return v * v * (3 - 2 * v) }
const smoothStep = (a, b, t) => (b <= a ? (t >= b ? 1 : 0) : smooth01((t - a) / (b - a)))

function hueAt(t) {
	let i = 0
	while (i < HUE_KEYS.length - 2 && t >= HUE_KEYS[i + 1].t) i++
	const a = HUE_KEYS[i]
	const b = HUE_KEYS[i + 1]
	const p = smooth01((t - a.t) / (b.t - a.t))
	let d = b.h - a.h
	d = ((d + 540) % 360) - 180
	return (((a.h + d * p) % 360) + 360) % 360
}

function seeded(seed) {
	let s = seed % 4294967296
	return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296 }
}

// ---------------- 着色器 ----------------
const GLSL_HSL = `
vec3 hsl2rgb(float h, float s, float l){
  h = mod(h, 360.0) / 60.0;
  float c = (1.0 - abs(2.0 * l - 1.0)) * s;
  float x = c * (1.0 - abs(mod(h, 2.0) - 1.0));
  vec3 rgb;
  if(h < 1.0) rgb = vec3(c, x, 0.0);
  else if(h < 2.0) rgb = vec3(x, c, 0.0);
  else if(h < 3.0) rgb = vec3(0.0, c, x);
  else if(h < 4.0) rgb = vec3(0.0, x, c);
  else if(h < 5.0) rgb = vec3(x, 0.0, c);
  else rgb = vec3(c, 0.0, x);
  return rgb + vec3(l - c * 0.5);
}
`

const TREE_VERT = `
attribute float aH;
attribute float aSeed;
attribute float aLayer;
attribute float aRad;
attribute float aSize;

uniform float uGrow;
uniform float uTime;
uniform float uSize;
uniform float uPix;
uniform float uHue;
uniform float uSpread;
uniform float uCollapse;

varying vec3 vColor;
varying float vAlpha;

${GLSL_HSL}

void main(){
  float appear = smoothstep(aH - 0.05, aH + 0.04, uGrow);
  if(appear < 0.004){
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    return;
  }
  vec3 p = position;
  // 轻微流动与明灭
  p.x += sin(uTime * 1.25 + aSeed * 6.283) * 0.008;
  p.z += cos(uTime * 1.05 + aSeed * 6.283) * 0.008;
  p.y += sin(uTime * 0.85 + aSeed * 3.141) * 0.006;
  // 生长时从层内向上微微抽起
  p.y += (1.0 - appear) * 0.07 * (1.0 - aH);

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  float tw = 0.68 + 0.32 * sin(uTime * 2.1 + aSeed * 41.0);
  // 外缘（裙边）更亮：参考图裙摆边缘密集发光
  float edge = smoothstep(0.35, 1.0, aRad);
  float hue = uHue + aLayer * uSpread * 108.0 + (aSeed - 0.5) * 8.0;
  float light = mix(0.42, 0.70, edge);
  vColor = hsl2rgb(hue, 1.0, light);

  gl_PointSize = aSize * uSize * uPix * tw * (1.0 - edge * 0.18) / max(0.05, -mv.z);
  vAlpha = appear * tw * mix(0.22, 0.62, edge) * uCollapse;
}
`

const TREE_FRAG = `
varying vec3 vColor;
varying float vAlpha;

void main(){
  float d = length(gl_PointCoord - 0.5);
  float glow = smoothstep(0.5, 0.0, d);
  float core = pow(glow, 2.2);
  float a = core * vAlpha;
  if(a < 0.003) discard;
  gl_FragColor = vec4(vColor * (0.85 + core * 1.1), a);
}
`

const HAT_VERT = `
attribute float aSeed;
attribute float aRed;
attribute float aSize;

uniform float uTime;
uniform float uDisp;
uniform float uAlpha;
uniform float uSize;
uniform float uPix;

varying vec3 vColor;
varying float vAlpha;

${GLSL_HSL}

void main(){
  vec3 p = position;
  float s = aSeed;
  float up = uDisp;
  // 向上散开成漏斗：越靠上扩散越大
  p.y += up * (0.42 + s * 0.5);
  float spread = 1.0 + up * (1.1 + s * 1.4);
  p.x *= spread;
  p.z *= spread;
  p.x += sin(s * 42.0 + uTime * 2.4) * up * 0.2;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = 0.85 + 0.15 * sin(uTime * 3.0 + s * 33.0);
  // 前后景明暗差：靠相机一侧更亮更大，背面更暗更小，形成圆柱体积感
  float depthK = clamp((position.z + 0.10) / 0.20, 0.0, 1.0);
  float shade = mix(0.45, 1.0, depthK);
  gl_PointSize = aSize * uSize * uPix * mix(0.82, 1.05, depthK) / max(0.05, -mv.z);
  if(aRed > 0.75) vColor = hsl2rgb(352.0, 1.0, mix(0.30, 0.52, depthK));
  else if(aRed > 0.25) vColor = hsl2rgb(43.0, 1.0, mix(0.48, 0.72, depthK));
  else vColor = hsl2rgb(45.0, 0.25, mix(0.72, 0.96, depthK));
  vAlpha = uAlpha * tw * 0.92 * shade;
}
`

// 帽子用更硬的点核，保证轮廓清晰不糊
const HAT_FRAG = `
varying vec3 vColor;
varying float vAlpha;

void main(){
  float d = length(gl_PointCoord - 0.5);
  float glow = smoothstep(0.5, 0.10, d);
  float core = pow(glow, 2.6);
  float a = core * vAlpha;
  if(a < 0.004) discard;
  gl_FragColor = vec4(vColor * (1.05 + core * 1.3), a);
}
`

// ---------------- 场景 ----------------
export function createHoloScene(options) {
	const canvas = options.canvas
	const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' })
	renderer.setClearColor(0x000000, 1)
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))

	const scene = new THREE.Scene()
	const camera = new THREE.PerspectiveCamera(CAM_FOV, 1, 0.1, 100)
	camera.position.set(0, CAM_Y, 5)
	camera.lookAt(0, CAM_Y, 0)

	const disposables = []
	const track = (o) => { disposables.push(o); return o }
	const rnd = seeded(20261223)

	// ---------- 粒子树 ----------
	const treeGeo = new THREE.BufferGeometry()
	const pos = new Float32Array(TREE_POINTS * 3)
	const aH = new Float32Array(TREE_POINTS)
	const aSeed = new Float32Array(TREE_POINTS)
	const aLayer = new Float32Array(TREE_POINTS)
	const aRad = new Float32Array(TREE_POINTS)
	const aSize = new Float32Array(TREE_POINTS)

	for (let i = 0; i < TREE_POINTS; i++) {
		const roll = rnd()
		const edgeRing = roll < 0.22   // 裙边：外缘密集亮点
		const free = !edgeRing && roll < 0.36 // 游离飞散点
		const layerIdx = Math.floor(rnd() * LAYERS)
		// 每层是一张向外扩张、边缘明显下垂的伞面，层与层之间留出暗隙
		const u = Math.pow(rnd(), 0.5)
		const layerBaseH = layerIdx / LAYERS
		const layerTop = layerBaseH + (1 / LAYERS) * 0.92
		const h = layerTop - (1 / LAYERS) * 0.5 * u
		const rMax = TREE_R * Math.pow(1 - layerBaseH, 0.95)
		let rad = 0.2 + 0.8 * u
		if (edgeRing) rad = 0.94 + rnd() * 0.16
		else if (free) rad = 1.02 + rnd() * 0.24
		const r = rMax * rad
		const ang = rnd() * TAU
		const sag = (TREE_H / LAYERS) * 0.85
		let y = TREE_BOTTOM + h * TREE_H - sag * u * 0.72
		y += (rnd() - 0.5) * (TREE_H / LAYERS) * (edgeRing ? 0.07 : 0.22)
		if (free) y += (rnd() - 0.5) * 0.2
		pos[i * 3] = Math.cos(ang) * r
		pos[i * 3 + 1] = y
		pos[i * 3 + 2] = Math.sin(ang) * r
		aH[i] = Math.max(0.001, h)
		aSeed[i] = rnd()
		aLayer[i] = layerIdx / (LAYERS - 1)
		aRad[i] = Math.min(1, rad)
		aSize[i] = (edgeRing ? 1.5 + rnd() * 1.6 : 0.7 + rnd() * 1.4)
	}

	// 树干：底部细柱，少量点避免中心过曝
	for (let k = 0; k < TRUNK_POINTS; k++) {
		const i = TREE_POINTS - TRUNK_POINTS + k
		const h = rnd() * 0.07
		const r = 0.045 * (0.5 + rnd() * 0.9) * (1 - h * 4.0)
		const ang = rnd() * TAU
		pos[i * 3] = Math.cos(ang) * r
		pos[i * 3 + 1] = TREE_BOTTOM + h * TREE_H
		pos[i * 3 + 2] = Math.sin(ang) * r
		aH[i] = h * 0.35
		aSeed[i] = rnd()
		aLayer[i] = 0.0
		aRad[i] = 0.12
		aSize[i] = 0.8 + rnd() * 1.2
	}

	treeGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
	treeGeo.setAttribute('aH', new THREE.BufferAttribute(aH, 1))
	treeGeo.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 1))
	treeGeo.setAttribute('aLayer', new THREE.BufferAttribute(aLayer, 1))
	treeGeo.setAttribute('aRad', new THREE.BufferAttribute(aRad, 1))
	treeGeo.setAttribute('aSize', new THREE.BufferAttribute(aSize, 1))
	track(treeGeo)

	const treeUniforms = {
		uGrow: { value: 0 },
		uTime: { value: 0 },
		uSize: { value: 7.0 },
		uPix: { value: 1 },
		uHue: { value: 165 },
		uSpread: { value: 0 },
		uCollapse: { value: 1 }
	}
	const treeMat = new THREE.ShaderMaterial({
		uniforms: treeUniforms,
		vertexShader: TREE_VERT,
		fragmentShader: TREE_FRAG,
		transparent: true,
		depthWrite: false,
		blending: THREE.AdditiveBlending
	})
	track(treeMat)
	const tree = new THREE.Points(treeGeo, treeMat)
	tree.frustumCulled = false
	scene.add(tree)

	// ---------- 螺旋缎带 ----------
	function makeRibbon(width, alphaK, color) {
		const SEG = 900
		const vpos = new Float32Array((SEG + 1) * 2 * 3)
		const vuv = new Float32Array((SEG + 1) * 2 * 2)
		const vh = new Float32Array((SEG + 1) * 2)
		const idx = []
		for (let i = 0; i <= SEG; i++) {
			const s = i / SEG
			const ang = s * TURNS * TAU
			const r = TREE_R * Math.pow(1 - s, 0.98) * 1.03
			const y = TREE_BOTTOM + s * TREE_H
			const nx = -Math.sin(ang)
			const nz = Math.cos(ang)
			vpos[i * 6 + 0] = Math.cos(ang) * r - nx * width
			vpos[i * 6 + 1] = y
			vpos[i * 6 + 2] = Math.sin(ang) * r - nz * width
			vpos[i * 6 + 3] = Math.cos(ang) * r + nx * width
			vpos[i * 6 + 4] = y
			vpos[i * 6 + 5] = Math.sin(ang) * r + nz * width
			vuv[i * 4 + 0] = s
			vuv[i * 4 + 1] = 0
			vuv[i * 4 + 2] = s
			vuv[i * 4 + 3] = 1
			vh[i * 2] = s
			vh[i * 2 + 1] = s
			if (i < SEG) {
				const a = i * 2
				idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
			}
		}
		const geo = new THREE.BufferGeometry()
		geo.setAttribute('position', new THREE.BufferAttribute(vpos, 3))
		geo.setAttribute('uv', new THREE.BufferAttribute(vuv, 2))
		geo.setAttribute('aH', new THREE.BufferAttribute(vh, 1))
		geo.setIndex(idx)
		track(geo)
		const uniforms = { uGrow: { value: 0 }, uAlpha: { value: 1 }, uColor: { value: new THREE.Color(color) }, uK: { value: alphaK } }
		const mat = new THREE.ShaderMaterial({
			uniforms,
			vertexShader: `
        attribute float aH;
        uniform float uGrow;
        varying vec2 vUv;
        varying float vShow;
        void main(){
          vUv = uv;
          vShow = smoothstep(aH - 0.015, aH + 0.05, uGrow);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
			fragmentShader: `
        uniform float uAlpha;
        uniform vec3 uColor;
        uniform float uK;
        varying vec2 vUv;
        varying float vShow;
        void main(){
          float e = 1.0 - abs(vUv.y * 2.0 - 1.0);
          float band = pow(e, 0.75);
          float a = band * vShow * uAlpha * uK;
          if(a < 0.003) discard;
          gl_FragColor = vec4(uColor * (0.9 + band * 1.5), a);
        }
      `,
			transparent: true,
			depthWrite: false,
			blending: THREE.AdditiveBlending,
			side: THREE.DoubleSide
		})
		track(mat)
		const mesh = new THREE.Mesh(geo, mat)
		mesh.frustumCulled = false
		scene.add(mesh)
		return { mesh, uniforms }
	}
	// 内层亮芯 + 外层柔光，模拟发光的银白缎带
	const ribbonCore = makeRibbon(0.011, 1.0, 0xfffdf4)
	const ribbonGlow = makeRibbon(0.034, 0.16, 0xfff3d8)

	// ---------- 星芒 ----------
	function makeStarTexture() {
		const S = 512
		const c = document.createElement('canvas')
		c.width = S
		c.height = S
		const g = c.getContext('2d')
		const m = S / 2
		g.globalCompositeOperation = 'lighter'
		const halo = g.createRadialGradient(m, m, 0, m, m, m * 0.66)
		halo.addColorStop(0, 'rgba(255,255,250,1)')
		halo.addColorStop(0.05, 'rgba(255,250,232,0.95)')
		halo.addColorStop(0.14, 'rgba(255,238,200,0.45)')
		halo.addColorStop(0.4, 'rgba(255,220,160,0.10)')
		halo.addColorStop(1, 'rgba(255,205,140,0)')
		g.fillStyle = halo
		g.fillRect(0, 0, S, S)
		const spike = (len, wid, alpha, rot) => {
			g.save()
			g.translate(m, m)
			g.rotate(rot)
			const grad = g.createLinearGradient(-len, 0, len, 0)
			grad.addColorStop(0, 'rgba(255,238,200,0)')
			grad.addColorStop(0.42, 'rgba(255,246,224,' + (alpha * 0.55) + ')')
			grad.addColorStop(0.5, 'rgba(255,255,250,' + alpha + ')')
			grad.addColorStop(0.58, 'rgba(255,246,224,' + (alpha * 0.55) + ')')
			grad.addColorStop(1, 'rgba(255,238,200,0)')
			g.fillStyle = grad
			g.beginPath()
			g.moveTo(-len, 0)
			g.lineTo(0, -wid)
			g.lineTo(len, 0)
			g.lineTo(0, wid)
			g.closePath()
			g.fill()
			g.restore()
		}
		// 四长芒 + 四斜短芒
		for (let k = 0; k < 4; k++) spike(m * 0.96, 5.5, 1.0, (Math.PI / 2) * k)
		for (let k = 0; k < 4; k++) spike(m * 0.42, 2.6, 0.5, Math.PI / 4 + (Math.PI / 2) * k)
		const core = g.createRadialGradient(m, m, 0, m, m, m * 0.13)
		core.addColorStop(0, 'rgba(255,255,255,1)')
		core.addColorStop(0.5, 'rgba(255,252,240,0.55)')
		core.addColorStop(1, 'rgba(255,248,230,0)')
		g.fillStyle = core
		g.fillRect(0, 0, S, S)
		return c
	}
	const starTex = new THREE.CanvasTexture(makeStarTexture())
	starTex.colorSpace = THREE.SRGBColorSpace
	track(starTex)
	const starMat = new THREE.SpriteMaterial({ map: starTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
	track(starMat)
	const star = new THREE.Sprite(starMat)
	star.position.set(0, STAR_Y, 0.2)
	star.scale.setScalar(0.66)
	scene.add(star)

	// ---------- 地面光晕 ----------
	function makeRing(inner, outer, seg) {
		const geo = new THREE.RingGeometry(inner, outer, seg)
		track(geo)
		const mat = new THREE.MeshBasicMaterial({
			color: new THREE.Color(0x66ffd8), transparent: true, opacity: 0,
			blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
		})
		track(mat)
		const mesh = new THREE.Mesh(geo, mat)
		mesh.rotation.x = -Math.PI / 2
		scene.add(mesh)
		return { mesh, mat }
	}
	const floorRing = makeRing(TREE_R * 0.50, TREE_R * 0.54, 128)
	floorRing.mesh.position.y = TREE_BOTTOM - 0.004
	const floorRing2 = makeRing(TREE_R * 0.46, TREE_R * 0.78, 128)
	floorRing2.mesh.position.y = TREE_BOTTOM - 0.008

	// ---------- 背景星尘 ----------
	const dustGeo = new THREE.BufferGeometry()
	const dustPos = new Float32Array(DUST_POINTS * 3)
	const dustSeed = new Float32Array(DUST_POINTS)
	for (let i = 0; i < DUST_POINTS; i++) {
		dustPos[i * 3] = (rnd() - 0.5) * 6.6
		dustPos[i * 3 + 1] = (rnd() - 0.5) * 5.4
		dustPos[i * 3 + 2] = -1.6 - rnd() * 2.4
		dustSeed[i] = rnd()
	}
	dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3))
	dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dustSeed, 1))
	track(dustGeo)
	const dustUniforms = { uTime: { value: 0 }, uPix: { value: 1 } }
	const dustMat = new THREE.ShaderMaterial({
		uniforms: dustUniforms,
		vertexShader: `
      attribute float aSeed;
      uniform float uTime;
      uniform float uPix;
      varying float vA;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.35 + 0.65 * sin(uTime * (0.7 + aSeed * 1.6) + aSeed * 40.0);
        vA = 0.04 + 0.13 * tw;
        gl_PointSize = (1.2 + aSeed * 2.0) * uPix * 10.0 / max(0.1, -mv.z);
      }
    `,
		fragmentShader: `
      varying float vA;
      void main(){
        float g = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(vec3(1.0, 0.97, 0.92), g * vA);
      }
    `,
		transparent: true,
		depthWrite: false,
		blending: THREE.AdditiveBlending
	})
	track(dustMat)
	const dust = new THREE.Points(dustGeo, dustMat)
	dust.frustumCulled = false
	scene.add(dust)

	// ---------- 开场圣诞帽 ----------
	// 帽形由三部分参数化：帽檐扁椭圆环带、向右弯折的圆锥帽体、末端绒球，粒子严格贴表面排布
	const hatGeo = new THREE.BufferGeometry()
	const hatPos = new Float32Array(HAT_POINTS * 3)
	const hatSeed = new Float32Array(HAT_POINTS)
	const hatRed = new Float32Array(HAT_POINTS)
	const hatSize = new Float32Array(HAT_POINTS)
	const HAT_H = 0.52
	const HAT_W = 0.265
	const BRIM_RX = 0.305
	const BRIM_RY = 0.06
	const axisAt = (v) => {
		// 帽体中心线：向右弯折、越往帽尖越趋水平，形成经典圣诞帽的软塌轮廓
		const r = HAT_W * Math.pow(1 - v, 1.25) + 0.004
		return { x: 1.15 * HAT_W * Math.pow(v, 1.7), y: HAT_H * Math.sin(v * Math.PI * 0.62), r: r }
	}
	const tip = axisAt(1)
	let idx = 0
	// 帽体：实心体积（约 7 成靠近表面、3 成内部填充），粒子随机分布，避免任何横向环带纹理
	const coneEnd = Math.floor(HAT_POINTS * 0.80)
	while (idx < coneEnd) {
		const v = Math.pow(rnd(), 0.75)
		const a = axisAt(v)
		const shell = rnd() < 0.7
		const rr = shell ? a.r * (0.90 + rnd() * 0.10) : a.r * Math.sqrt(rnd()) * 0.9
		const ang = rnd() * TAU
		hatPos[idx * 3] = a.x + Math.cos(ang) * rr
		hatPos[idx * 3 + 1] = HAT_CY + a.y + (rnd() - 0.5) * 0.014
		hatPos[idx * 3 + 2] = Math.sin(ang) * rr * 0.8
		hatSeed[idx] = rnd()
		hatRed[idx] = shell ? 1 : 0.92
		hatSize[idx] = (shell ? 1.15 : 1.0) + rnd() * 0.8
		idx++
	}
	// 帽檐：完整扁椭球（面积均匀铺满，不再是空心环），厚实绒边并微微上移与帽体咬合
	const brimEnd = Math.floor(HAT_POINTS * 0.93)
	while (idx < brimEnd) {
		const ang = rnd() * TAU
		const t = Math.sqrt(rnd())
		hatPos[idx * 3] = Math.cos(ang) * BRIM_RX * t
		hatPos[idx * 3 + 1] = HAT_CY + BRIM_RY * 0.25 - (rnd() - 0.5) * BRIM_RY * 1.6 * (1 - t * 0.3)
		hatPos[idx * 3 + 2] = Math.sin(ang) * BRIM_RX * t * 0.46
		hatSeed[idx] = rnd()
		hatRed[idx] = 0.5
		hatSize[idx] = 1.15 + rnd() * 0.85
		idx++
	}
	// 绒球：球面密排 + 内部填充，半径加大并压向帽尖，避免与帽体脱开
	while (idx < HAT_POINTS) {
		const a1 = rnd() * TAU
		const a2 = Math.acos(2 * rnd() - 1)
		const rr = 0.072 * (rnd() < 0.3 ? Math.sqrt(rnd()) * 0.85 : 0.92 + rnd() * 0.14)
		hatPos[idx * 3] = tip.x - 0.012 + Math.sin(a2) * Math.cos(a1) * rr
		hatPos[idx * 3 + 1] = HAT_CY + tip.y - 0.01 + Math.cos(a2) * rr
		hatPos[idx * 3 + 2] = Math.sin(a2) * Math.sin(a1) * rr * 0.85
		hatSeed[idx] = rnd()
		hatRed[idx] = 0
		hatSize[idx] = 1.25 + rnd() * 0.85
		idx++
	}
	hatGeo.setAttribute('position', new THREE.BufferAttribute(hatPos, 3))
	hatGeo.setAttribute('aSeed', new THREE.BufferAttribute(hatSeed, 1))
	hatGeo.setAttribute('aRed', new THREE.BufferAttribute(hatRed, 1))
	hatGeo.setAttribute('aSize', new THREE.BufferAttribute(hatSize, 1))
	track(hatGeo)
	const hatUniforms = { uTime: { value: 0 }, uDisp: { value: 0 }, uAlpha: { value: 1 }, uSize: { value: 18.0 }, uPix: { value: 1 } }
	const hatMat = new THREE.ShaderMaterial({
		uniforms: hatUniforms,
		vertexShader: HAT_VERT,
		fragmentShader: HAT_FRAG,
		transparent: true,
		depthWrite: false,
		blending: THREE.AdditiveBlending
	})
	track(hatMat)
	const hat = new THREE.Points(hatGeo, hatMat)
	hat.frustumCulled = false
	scene.add(hat)

	// ---------- 文字 ----------
	const FONT_STACK = '"Brush Script MT","Segoe Script","Snell Roundhand","Lucida Handwriting","Times New Roman",cursive,serif'
	function makeGlyph(text, sizePx) {
		const font = 'italic 400 ' + sizePx + 'px ' + FONT_STACK
		const paint = document.createElement('canvas')
		const pg = paint.getContext('2d')
		pg.font = font
		const textW = Math.max(4, pg.measureText(text).width)
		const padX = sizePx * 0.14
		const w = Math.ceil(textW + padX * 2)
		const h = Math.ceil(sizePx * 1.55)
		paint.width = w
		paint.height = h
		const g = paint.getContext('2d')
		g.font = font
		g.textAlign = 'center'
		g.textBaseline = 'middle'
		g.globalCompositeOperation = 'lighter'
		const cx = w / 2
		const cy = h / 2
		// 外层柔光 + 金色渐变主体 + 高光
		g.shadowColor = 'rgba(255,190,70,0.9)'
		g.shadowBlur = sizePx * 0.42
		g.fillStyle = 'rgba(255,206,110,0.9)'
		g.fillText(text, cx, cy)
		g.shadowBlur = sizePx * 0.10
		const grad = g.createLinearGradient(0, 0, w, 0)
		grad.addColorStop(0, '#FFEFC0')
		grad.addColorStop(0.3, '#FFD773')
		grad.addColorStop(0.55, '#EFAE38')
		grad.addColorStop(0.78, '#FFE3A0')
		grad.addColorStop(1, '#FFC95E')
		g.fillStyle = grad
		g.fillText(text, cx, cy)
		g.shadowBlur = 0
		g.fillStyle = 'rgba(255,255,245,0.5)'
		g.fillText(text, cx, cy - sizePx * 0.014)
		const tex = new THREE.CanvasTexture(paint)
		tex.colorSpace = THREE.SRGBColorSpace
		track(tex)
		return { tex, w, h, textW }
	}

	function makeCharLine(text, capH, y, startMs, endMs) {
		const sizePx = 200
		const glyphs = []
		let total = 0
		const spaceAdv = capH * 0.16
		for (let i = 0; i < text.length; i++) {
			const ch = text.charAt(i)
			if (ch === ' ') {
				glyphs.push({ space: true, adv: spaceAdv })
				total += spaceAdv
				continue
			}
			const gl = makeGlyph(ch, sizePx)
			// 世界宽度按贴图实际文字宽度换算，避免字符间距被空白撑大
			const worldW = capH * (gl.textW / (sizePx * 1.55))
			const adv = worldW + capH * 0.012
			glyphs.push({ space: false, gl, worldW, adv })
			total += adv
		}
		let x = -total / 2
		const items = []
		for (let i = 0; i < glyphs.length; i++) {
			const it = glyphs[i]
			if (!it.space) {
				const mat = new THREE.SpriteMaterial({ map: it.gl.tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })
				track(mat)
				const sp = new THREE.Sprite(mat)
				sp.position.set(x + it.adv / 2, y, 0.3)
				sp.scale.set(capH * (it.gl.w / it.gl.h), capH, 1)
				scene.add(sp)
				items.push(sp)
			}
			x += it.adv
		}
		return { items, startMs, endMs }
	}

	const line1 = makeCharLine('Merry Christmas', 0.235, TEXT1_Y, 12000, 14200)
	const line2 = makeCharLine('To my love', 0.165, TEXT2_Y, 14000, 15000)

	const introGlyph = makeGlyph('MERRY CHRISTMAS', 90)
	const introMat = new THREE.SpriteMaterial({ map: introGlyph.tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })
	track(introMat)
	const introSprite = new THREE.Sprite(introMat)
	const introCapH = 0.052
	introSprite.position.set(0, HAT_CY - 0.115, 0.3)
	introSprite.scale.set(introCapH * (introGlyph.w / introGlyph.h), introCapH, 1)
	scene.add(introSprite)

	// ---------------- 状态与渲染 ----------------
	let startTime = 0
	let running = false
	let rafId = 0
	let disposed = false
	const tmpColor = new THREE.Color()

	function applySize(w, h, dpr) {
		const lw = Math.max(1, Math.floor(w))
		const lh = Math.max(1, Math.floor(h))
		renderer.setPixelRatio(Math.min(dpr || 1, 2))
		renderer.setSize(lw, lh, false)
		camera.aspect = lw / lh
		// 以垂直可视高度固定构图：任何屏幕比例下树与文字的相对位置一致
		const dist = (VIEW_H / 2) / Math.tan((CAM_FOV * Math.PI / 180) / 2)
		camera.position.set(0, CAM_Y, dist)
		camera.lookAt(0, CAM_Y, 0)
		camera.updateProjectionMatrix()
		const pix = renderer.getPixelRatio()
		treeUniforms.uPix.value = pix
		hatUniforms.uPix.value = pix
		dustUniforms.uPix.value = pix
	}

	function setOpacitySafe(sprite, a) {
		if (sprite == null) return
		sprite.material.opacity = a
		sprite.visible = a > 0.002
	}

	function applyTime(t) {
		const phase = (t / DURATION) * TAU
		const sec = t / 1000
		treeUniforms.uTime.value = sec
		hatUniforms.uTime.value = sec
		dustUniforms.uTime.value = sec

		const grow = smoothStep(5000, 12000, t)
		const collapse = 1 - smoothStep(29000, 29850, t)
		treeUniforms.uGrow.value = grow
		treeUniforms.uCollapse.value = collapse
		const hue = hueAt(t)
		treeUniforms.uHue.value = hue
		treeUniforms.uSpread.value = smoothStep(26000, 29000, t)

		// 缎带：与生长同步出现，绕 Y 轴匀速旋转（整数圈保证循环衔接）
		ribbonCore.uniforms.uGrow.value = grow
		ribbonGlow.uniforms.uGrow.value = grow
		ribbonCore.uniforms.uAlpha.value = collapse * smoothStep(5000, 6200, t)
		ribbonGlow.uniforms.uAlpha.value = collapse * smoothStep(5000, 6200, t)
		const spin = phase * 5
		ribbonCore.mesh.rotation.y = spin
		ribbonGlow.mesh.rotation.y = spin

		// 圣诞帽：0-2.2s 稳定，2.2-4s 散开，29-30s 重新汇聚
		let hatDisp = 0
		let hatAlpha = 1
		if (t <= 2200) { hatDisp = 0; hatAlpha = 1 }
		else if (t < 4000) { const p = smoothStep(2200, 4000, t); hatDisp = p; hatAlpha = 1 - p }
		else if (t < 29000) { hatDisp = 1; hatAlpha = 0 }
		else { const p = smoothStep(29000, DURATION, t); hatDisp = 1 - p; hatAlpha = p }
		hatUniforms.uDisp.value = hatDisp
		hatUniforms.uAlpha.value = hatAlpha
		introMat.opacity = hatAlpha * 0.9
		introSprite.visible = hatAlpha > 0.002

		tmpColor.setHSL(hue / 360, 0.9, 0.62)
		// 地面光晕
		const floorOn = smoothStep(6200, 11800, t) * collapse
		floorRing.mat.color.copy(tmpColor)
		floorRing2.mat.color.copy(tmpColor)
		floorRing.mat.opacity = floorOn * 0.16
		floorRing2.mat.opacity = floorOn * 0.055

		// 星芒常亮
		const flick = 0.88 + 0.08 * Math.sin(phase * 61) + 0.04 * Math.sin(phase * 113 + 1.1)
		starMat.opacity = clamp01(flick)
		star.scale.setScalar(0.66 * (0.95 + 0.06 * flick))

		// 文字逐字显现
		const lineReveal = (line) => {
			const p = clamp01((t - line.startMs) / (line.endMs - line.startMs))
			const n = line.items.length
			for (let i = 0; i < n; i++) {
				const a = clamp01((p - i / n) * n * 1.6) * collapse
				setOpacitySafe(line.items[i], a)
			}
		}
		lineReveal(line1)
		lineReveal(line2)
	}

	function frame(now) {
		if (disposed || !running) return
		if (startTime === 0) startTime = now
		let t = (now - startTime) % DURATION
		if (t < 0) t += DURATION
		applyTime(t)
		renderer.render(scene, camera)
		rafId = requestAnimationFrame(frame)
	}

	return {
		start() {
			if (disposed || running) return
			running = true
			rafId = requestAnimationFrame(frame)
		},
		stop() {
			running = false
			if (rafId) cancelAnimationFrame(rafId)
			rafId = 0
		},
		resize(w, h, dpr) { applySize(w, h, dpr) },
		/** 定格渲染到某个时间点（截图与校验用） */
		renderAt(t) {
			running = false
			if (rafId) cancelAnimationFrame(rafId)
			rafId = 0
			applyTime(((t % DURATION) + DURATION) % DURATION)
			renderer.render(scene, camera)
		},
		dispose() {
			disposed = true
			running = false
			if (rafId) cancelAnimationFrame(rafId)
			rafId = 0
			for (const d of disposables) { if (d && d.dispose) d.dispose() }
			disposables.length = 0
			renderer.dispose()
		}
	}
}