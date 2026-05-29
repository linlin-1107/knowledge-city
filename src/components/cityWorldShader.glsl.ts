/** 全屏程序化风景：天空 + 地面 + 数据河 + 粒子（WebGL2 / WebGL1） */

export const VERT_SRC = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`

export const VERT_SRC_ES1 = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`

export const FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
uniform vec2 u_resolution;
uniform float u_time;
uniform vec3 u_skyTop;
uniform vec3 u_skyMid;
uniform vec3 u_skyFog;
uniform int u_rippleCount;
uniform vec4 u_rippleData[8];

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p *= 2.1;
    a *= 0.5;
  }
  return v;
}

float riverWave(float x, float t) {
  return 0.26
    + 0.018 * sin(x * 6.283 + t * 0.7)
    + 0.012 * sin(x * 12.566 - t * 0.45 + 1.2);
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 p = vec2(uv.x * aspect, uv.y);
  float t = u_time;

  float horizon = 0.58 + 0.02 * sin(t * 0.08);
  float riverTop = riverWave(uv.x, t);

  vec3 sky = mix(u_skyFog, u_skyTop, smoothstep(horizon - 0.35, horizon + 0.08, uv.y));
  sky = mix(sky, u_skyMid, smoothstep(horizon - 0.12, horizon + 0.22, uv.y) * 0.45);
  float skyGlow = fbm(p * vec2(1.8, 1.2) + vec2(0.0, t * 0.02));
  sky += vec3(0.06, 0.08, 0.1) * skyGlow * smoothstep(horizon, 1.0, uv.y);

  vec3 ground = mix(vec3(0.72, 0.82, 0.74), vec3(0.58, 0.7, 0.78), fbm(p * 3.0));
  ground = mix(ground, u_skyMid * 0.85, 0.25);

  vec3 riverDeep = vec3(0.28, 0.62, 0.72);
  vec3 riverShallow = vec3(0.55, 0.82, 0.9);
  float inRiver = smoothstep(riverTop + 0.02, riverTop - 0.14, uv.y);
  vec3 river = mix(riverShallow, riverDeep, smoothstep(riverTop - 0.02, riverTop - 0.2, uv.y));
  float flow = fbm(vec2(uv.x * 8.0 + t * 0.35, uv.y * 4.0 - t * 0.2));
  river += vec3(0.08, 0.12, 0.14) * flow * inRiver;
  float shine = smoothstep(0.42, 0.52, sin(uv.x * 20.0 + t * 1.2) * 0.5 + 0.5);
  river += vec3(0.15, 0.2, 0.22) * shine * inRiver * 0.35;

  vec3 col = mix(ground, sky, smoothstep(riverTop + 0.06, riverTop + 0.22, uv.y));
  col = mix(col, river, inRiver);

  // 粒子氛围（河中 + 低空）
  float particleMask = inRiver * 0.85 + smoothstep(riverTop + 0.05, riverTop + 0.35, uv.y) * 0.15;
  for (int i = 0; i < 48; i++) {
    float fi = float(i);
    vec2 cell = vec2(mod(fi, 8.0), floor(fi / 8.0));
    vec2 base = vec2(cell.x / 8.0, cell.y / 6.0 + 0.05);
    vec2 drift = vec2(t * (0.03 + hash21(vec2(fi, 1.0)) * 0.04), sin(t + fi) * 0.01);
    vec2 pt = fract(base + drift);
    pt.x *= aspect;
    float d = length(p - pt);
    float spark = exp(-d * 85.0) * (0.35 + 0.65 * hash21(vec2(fi, t)));
    col += vec3(0.75, 0.92, 1.0) * spark * particleMask * 0.55;
  }

  // 入库涟漪
  for (int i = 0; i < 8; i++) {
    if (i >= u_rippleCount) break;
    vec4 rp = u_rippleData[i];
    vec2 c = vec2(rp.x * aspect, rp.y);
    float age = rp.w;
    float radius = rp.z * (0.15 + age * 0.85);
    float dist = length(p - c);
    float ring = smoothstep(radius + 0.02, radius - 0.008, dist)
      * smoothstep(radius - 0.03, radius - 0.12, dist);
    float fade = max(0.0, 1.0 - age * 0.28);
    vec3 rippleTint = vec3(0.85, 0.95, 1.0);
    col += rippleTint * ring * fade * 0.45;
    col = mix(col, rippleTint, exp(-dist * 12.0 / max(radius, 0.01)) * fade * 0.12);
  }

  // 远景柔光
  float vignette = 1.0 - 0.18 * length(uv - 0.5);
  col *= vignette;
  col += vec3(0.04, 0.05, 0.06) * smoothstep(0.5, 1.0, uv.y);

  fragColor = vec4(col, 1.0);
}
`

export const FRAG_SRC_ES1 = `
precision highp float;
varying vec2 v_uv;
uniform vec2 u_resolution;
uniform float u_time;
uniform vec3 u_skyTop;
uniform vec3 u_skyMid;
uniform vec3 u_skyFog;
uniform int u_rippleCount;
uniform vec4 u_rippleData[8];

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p *= 2.1;
    a *= 0.5;
  }
  return v;
}

float riverWave(float x, float t) {
  return 0.26
    + 0.018 * sin(x * 6.283 + t * 0.7)
    + 0.012 * sin(x * 12.566 - t * 0.45 + 1.2);
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 p = vec2(uv.x * aspect, uv.y);
  float t = u_time;

  float horizon = 0.58 + 0.02 * sin(t * 0.08);
  float riverTop = riverWave(uv.x, t);

  vec3 sky = mix(u_skyFog, u_skyTop, smoothstep(horizon - 0.35, horizon + 0.08, uv.y));
  sky = mix(sky, u_skyMid, smoothstep(horizon - 0.12, horizon + 0.22, uv.y) * 0.45);
  float skyGlow = fbm(p * vec2(1.8, 1.2) + vec2(0.0, t * 0.02));
  sky += vec3(0.06, 0.08, 0.1) * skyGlow * smoothstep(horizon, 1.0, uv.y);

  vec3 ground = mix(vec3(0.72, 0.82, 0.74), vec3(0.58, 0.7, 0.78), fbm(p * 3.0));
  ground = mix(ground, u_skyMid * 0.85, 0.25);

  vec3 riverDeep = vec3(0.28, 0.62, 0.72);
  vec3 riverShallow = vec3(0.55, 0.82, 0.9);
  float inRiver = smoothstep(riverTop + 0.02, riverTop - 0.14, uv.y);
  vec3 river = mix(riverShallow, riverDeep, smoothstep(riverTop - 0.02, riverTop - 0.2, uv.y));
  float flow = fbm(vec2(uv.x * 8.0 + t * 0.35, uv.y * 4.0 - t * 0.2));
  river += vec3(0.08, 0.12, 0.14) * flow * inRiver;
  float shine = smoothstep(0.42, 0.52, sin(uv.x * 20.0 + t * 1.2) * 0.5 + 0.5);
  river += vec3(0.15, 0.2, 0.22) * shine * inRiver * 0.35;

  vec3 col = mix(ground, sky, smoothstep(riverTop + 0.06, riverTop + 0.22, uv.y));
  col = mix(col, river, inRiver);

  float particleMask = inRiver * 0.85 + smoothstep(riverTop + 0.05, riverTop + 0.35, uv.y) * 0.15;
  for (int i = 0; i < 48; i++) {
    float fi = float(i);
    vec2 cell = vec2(mod(fi, 8.0), floor(fi / 8.0));
    vec2 base = vec2(cell.x / 8.0, cell.y / 6.0 + 0.05);
    vec2 drift = vec2(t * (0.03 + hash21(vec2(fi, 1.0)) * 0.04), sin(t + fi) * 0.01);
    vec2 pt = fract(base + drift);
    pt.x *= aspect;
    float d = length(p - pt);
    float spark = exp(-d * 85.0) * (0.35 + 0.65 * hash21(vec2(fi, t)));
    col += vec3(0.75, 0.92, 1.0) * spark * particleMask * 0.55;
  }

  for (int i = 0; i < 8; i++) {
    if (i >= u_rippleCount) break;
    vec4 rp = u_rippleData[i];
    vec2 c = vec2(rp.x * aspect, rp.y);
    float age = rp.w;
    float radius = rp.z * (0.15 + age * 0.85);
    float dist = length(p - c);
    float ring = smoothstep(radius + 0.02, radius - 0.008, dist)
      * smoothstep(radius - 0.03, radius - 0.12, dist);
    float fade = max(0.0, 1.0 - age * 0.28);
    vec3 rippleTint = vec3(0.85, 0.95, 1.0);
    col += rippleTint * ring * fade * 0.45;
    col = mix(col, rippleTint, exp(-dist * 12.0 / max(radius, 0.01)) * fade * 0.12);
  }

  float vignette = 1.0 - 0.18 * length(uv - 0.5);
  col *= vignette;
  col += vec3(0.04, 0.05, 0.06) * smoothstep(0.5, 1.0, uv.y);

  gl_FragColor = vec4(col, 1.0);
}
`
