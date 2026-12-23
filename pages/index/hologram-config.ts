/**
 * 3D 全息粒子光绘圣诞树 —— 全部可调参数集中于此。
 * 时间轴参数统一使用毫秒（与 t = (now - start) % DURATION 同单位）；
 * 比例类参数按屏宽 / 屏高计算；像素类参数按 DESIGN_HEIGHT 基准缩放。
 */

// ---------------- 循环与性能 ----------------
export const DURATION = 30000
export const FPS_CAP = 30
export const DPR_CAP = 2
export const PARTICLE_COUNT = 2200
export const PARTICLE_SPRITE_SIZE = 32 // 离屏发光 sprite 的像素边长
export const HAT_PARTICLE_COUNT = 520
export const PARTICLE_SEED = 20261223
export const DESIGN_WIDTH = 422 // 9:16 设计基准
export const DESIGN_HEIGHT = 750

// ---------------- 时间轴（ms） ----------------
export const INTRO_HAT_FADE_START = 2200
export const INTRO_END = 4000
export const GROWTH_START = 5000
export const GROWTH_END = 12000
export const TEXT_START = 12000
export const TEXT_END = 15000
export const COLOR_START = 15000
export const COLOR_END = 29000
export const OUTRO_START = 29000
export const OUTRO_COLLAPSE_MS = 850 // 29s 起收拢淡化的时长，需小于 OUTRO_START 到 DURATION 的余量

// ---------------- 螺旋光带 ----------------
export const SPIRAL_TURNS = 4.5 // 光带沿树高盘旋的圈数（4-5 圈）
export const SPIRAL_LOOP_TURNS = 4 // 整个 30s 循环内匀速自转的整圈数：整数圈保证首尾相位一致
export const SPIRAL_SPEED = (Math.PI * 2 * SPIRAL_LOOP_TURNS) / DURATION // rad/ms
export const SPIRAL_SEGMENTS = 160
export const SPIRAL_HEAD_SIZE = 11
export const SPIRAL_GLOW_WIDTH = 6
export const SPIRAL_MID_WIDTH = 2.6
export const SPIRAL_CORE_WIDTH = 1.3

// ---------------- 色相流动 ----------------
export type HueStop = { time: number; hue: number }
/**
 * 色相按最短路径平滑插值（每段 smoothstep，无硬切）。
 * 首停与末停同为 166°，且 29s 时接近 174°（青绿），保证整个循环首尾衔接。
 */
export const HUE_CYCLE: HueStop[] = [
	{ time: 0, hue: 166 },
	{ time: COLOR_START, hue: 166 },
	{ time: 18500, hue: 46 },
	{ time: 22000, hue: 326 },
	{ time: 25500, hue: 254 },
	{ time: COLOR_END, hue: 174 },
	{ time: DURATION, hue: 166 }
]
export const HUE_SATURATION = 100
export const HUE_LIGHTNESS = 68

// ---------------- 构图 ----------------
export const TREE_HEIGHT_RATIO = 0.38
export const TREE_WIDTH_RATIO = 0.575
export const STAR_OFFSET = 26 // 树顶正上方（设计像素）
export const STAR_DRAW_SIZE = 92 // 星芒 sprite 绘制尺寸（设计像素）
export const STAR_SPRITE_SIZE = 192
export const STAR_FLICKER_CYCLES = 61 // 整数周期数，保证循环边界连续
export const STAR_FLICKER_CYCLES_2 = 113
export const DEPTH_TILT = 0.16 // 圆锥点云透视压缩系数（固定镜头）
export const TEXT_GAP_RATIO = 0.09 // 树下到文字的间距占屏高
export const TEXT_LINE_GAP = 24 // 两行文字基线间距（设计像素）

// ---------------- 圆锥点云 / 层叠放射光纤层 ----------------
export const TREE_LAYERS = 9 // 层叠枝叶（伞面）数量，与螺旋圈数对应
export const FIBERS_PER_LAYER = 120 // 每层放射光纤细线数
export const FIBER_SAG_RATIO = 0.55 // 伞面下垂量 = 该层半径 * 系数，各层斜率一致，顶部不会被拉成竖直柱
export const FIBER_BOW = 0.5 // 枝条向下弯曲程度，越大越像真实下垂枝叶
export const FIBER_INNER = 0.05 // 光纤起点半径占比
// 前后景分层：背面被树身遮挡故更暗更细，正面更亮更粗，形成圆锥体积
export const FIBER_BACK_ALPHA = 0.2
export const FIBER_BACK_WIDTH = 0.7
export const FIBER_FRONT_ALPHA = 0.62
export const FIBER_FRONT_WIDTH = 1.25
export const FIBER_GLOW_ALPHA = 0.05
export const FIBER_GLOW_WIDTH = 3
export const FIBER_TIP_ALPHA = 0.18 // 正面枝条外缘高光（模拟受光的末端）
export const FIBER_TIP_SIZE = 6
export const HAZE_ALPHA = 0.15 // 树体体积雾，制造内部纵深
export const HAZE_WIDTH_K = 2.5
export const HAZE_HEIGHT_K = 1.15
export const HAZE_SPRITE_SIZE = 128
export const PARTICLE_ALPHA = 0.5
export const PARTICLE_VOLUME_RATIO = 0.35 // 自由填充体积的粒子比例，填补层间空隙形成连续雾体
export const PARTICLE_VOLUME_ALPHA_K = 0.45 // 体积粒子相对表面粒子的亮度系数
export const PARTICLE_WHITE_RATIO = 0.12 // 沿光纤的银白闪点比例
export const PARTICLE_SIZE_MIN = 3
export const PARTICLE_SIZE_MAX = 9
export const TWINKLE_CYCLES = 23 // 整数周期：粒子明灭在循环边界连续
export const FLOW_CYCLES = 17 // 整数周期：粒子流动在循环边界连续
export const FLOW_AMPLITUDE = 2.2 // 设计像素
export const RING_LINE_WIDTH = 1.2
export const RING_ALPHA = 0.5

// ---------------- 缎带 / 星芒 / 噪点 ----------------
export const SILVER_COLOR = 'rgba(255,252,240,1)'
export const SILVER_GLOW_ALPHA = 0.12
export const SILVER_MID_ALPHA = 0.3
export const SILVER_CORE_ALPHA = 0.95
export const WARM_WHITE = '#FFF6E2'
export const BG_NOISE_DENSITY = 420 // 每个噪点覆盖的像素面积，越小越密
export const BG_NOISE_ALPHA = 0.035
export const BG_STAR_COUNT = 68
export const SPARKLE_COUNT = 36

// ---------------- 字体 / 文案 ----------------
export const SCRIPT_FONT_FAMILY = 'HologramScript'
/** 留空则使用下面的系统花体回退栈；填入网络字体 url 后走 uni.loadFontFace */
export const SCRIPT_FONT_URL = ''
export const SCRIPT_FONT_STACK = '"HologramScript", "Snell Roundhand", "Brush Script MT", "Segoe Script", cursive, serif'
export const CAPTION_FONT_STACK = 'Georgia, "Times New Roman", serif'
export const INTRO_CAPTION = 'MERRY CHRISTMAS'
export const INTRO_CAPTION_SIZE = 10
export const INTRO_CAPTION_SPACING = 2.4
export const GOLD_STOPS = ['#FFF3C4', '#FFD873', '#C88A2C', '#FFE7A6', '#FFCF66']

export type TextLine = {
	text: string
	fontSize: number
	revealStart: number
	revealEnd: number
	perChar: boolean
}
export const TEXT_LINES: TextLine[] = [
	{ text: 'Merry Christmas', fontSize: 38, revealStart: 12000, revealEnd: 14200, perChar: true },
	{ text: 'To my love', fontSize: 27, revealStart: 14000, revealEnd: 15000, perChar: false }
]

// ---------------- 开场 / 收场粒子圣诞帽 ----------------
export const HAT_WIDTH_RATIO = 0.2
export const HAT_HEIGHT_RATIO = 0.085
export const HAT_CENTER_Y_RATIO = 0.47
export const HAT_FUNNEL_X = 0.42 // 漏斗横向扩散（占屏宽）
export const HAT_FUNNEL_Y = 0.2 // 漏斗上升幅度（占屏高）
export const HAT_RED = 'hsla(352,100%,62%,1)'
export const HAT_GOLD = 'hsla(43,100%,65%,1)'
export const HAT_ALPHA = 0.4
