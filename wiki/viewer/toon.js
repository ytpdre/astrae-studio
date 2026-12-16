import * as THREE from 'three';

/*
  Browser port of the game's character shaders (live_shaders bundle):
    AT-CHR/V2/Toon Body, Toon Prop, Toon Body (Transparent)   eight colour layers chosen by mask alpha
    AT-CHR/V2/Toon Hair, Toon Crystal and the rest           one layer, plain property names
    AT-CHR/V2/Toon Face                                      one layer plus the SDF face shadow
  and their inverted-hull Outline pass. Every formula below follows the compiled
  Metal shaders in the bundle; the per-material settings come from
  assets/appearance/<model>.json (work/stage_appearance.py).

  Left out: extra point lights (the viewer has one key light), received shadows,
  the face's screen-space hair shadow (_FaceMap), stockings, and the crystal refraction.
  Culling follows each material's _Cull; the outline skips vertices with alpha ~0 when _ToggleOutlineMinusAvailable is on.
*/

const LAYER_FLOATS = [   // [layered name, single-layer name, default]
  ['_ShadeThresholdVec', '_ShadeThreshold', .5], ['_ShadeSharpnessVec', '_ShadeSharpness', 20],
  ['_RimWidthVec', '_RimWidth', .5], ['_RimEdgeSoftnessVec', '_RimEdgeSoftness', 1], ['_RimIntensityVec', '_RimIntensity', .5],
  ['_RimLitThresholdVec', '_RimLitThreshold', .2], ['_RimLitStrengthVec', '_RimLitStrength', 1],
  ['_RimShadeThresholdVec', '_RimShadeThreshold', .2], ['_RimShadeStrengthVec', '_RimShadeStrength', 1],
  ['_SpecExpVec', '_SpecExp', 4], ['_SpecThresholdVec', '_SpecThreshold', .2], ['_SpecSharpnessVec', '_SpecSharpness', 20], ['_SpecStrengthVec', '_SpecStrength', 1],
  ['_InvSpecExpVec', '_InvSpecExp', 4], ['_InvSpecThresholdVec', '_InvSpecThreshold', .2], ['_InvSpecSharpnessVec', '_InvSpecSharpness', 20], ['_InvSpecStrengthVec', '_InvSpecStrength', 1],
  ['_EmissionStrengthVec', '_EmissionStrength', 1], ['_AdditionalLightIntensityVec', '_AdditionalLightIntensity', 1], ['_NormalUnmapVec', '_NormalUnmap', 0],
];
const LAYER_COLORS = [['_ShadeColor', 1], ['_RimLitColor', 1], ['_RimShadeColor', 1], ['_SpecColor', 1], ['_InvSpecColor', 1], ['_EmissionColor', 0]];
const F = Object.fromEntries(LAYER_FLOATS.map(([n], i) => [n.replace(/^_|Vec$/g, ''), i]));
const C = Object.fromEntries(LAYER_COLORS.map(([n], i) => [n.slice(1), i]));
// Unity's material colours are gamma-space values; the game renders in linear space.
const linear = v => new THREE.Color().setRGB(v.r, v.g, v.b, THREE.SRGBColorSpace);

function settings(p) {
  const f = p.floats || {}, c = p.colors || {}, shader = p.shader || '';
  const layered = /Toon (Body|Prop)/.test(shader) && '_ShadeThresholdVec0' in c;
  const num = (k, d) => f[k] ?? c[k]?.r ?? d;
  const floats = new Float32Array(LAYER_FLOATS.length * 8), colors = [];
  LAYER_FLOATS.forEach(([vec, single, d], i) => {
    for (let l = 0; l < 8; l++) {
      const v = c[vec + (l >> 2)];
      floats[i * 8 + l] = layered ? (v ? [v.r, v.g, v.b, v.a][l & 3] : d) : num(single, d);
    }
  });
  if (layered && !('_EmissionStrengthVec0' in c)) floats.fill(0, F.EmissionStrength * 8, F.EmissionStrength * 8 + 8);
  LAYER_COLORS.forEach(([name, d]) => {
    for (let l = 0; l < 8; l++) {
      const v = c[layered ? name + l : name] || c[name + '0'];
      colors.push(v ? linear(v) : new THREE.Color(d, d, d));
    }
  });
  return {shader, layered, face: /Toon Face/.test(shader) && num('_SDF', 0) > .5, floats, colors, num, color: (k, d) => c[k] ? linear(c[k]) : new THREE.Color(d), raw: k => c[k]};
}

const FRAGMENT_HEAD = `
uniform vec4 atF[${LAYER_FLOATS.length * 2}];
uniform vec3 atC[${LAYER_COLORS.length * 8}];
uniform float atLayered, atRimBlendSharpness, atModelScale, atUnit, atToggleSpec, atToggleInvSpec, atIgnoreSpecInShadow,
  atIgnoreMainLightInRim, atIgnoreUnmapInRim, atEmissionBlend, atUseEmissionAlpha, atRimOn, atFace;
uniform vec3 atBackFace, atLight, atLightColor, atSpecLight, atCenter;
uniform sampler2D atShade, atMask, atEmission, atDepth, atSDF, atMatCap0, atMatCap1, atMatCapMask;
uniform float atHasShade, atHasMask, atHasEmission, atHasMatCapMask, atCameraNear, atCameraFar;
uniform vec2 atScreen; uniform float atProj11;
uniform vec4 atMatCap[2], atMatCapShape[2]; uniform vec3 atMatCapColor[2]; uniform float atMatCapOn, atMatCapOnShadow, atMatCapShadowLevel;
uniform vec4 atSDFParams; uniform vec3 atHeadForward, atHeadUp, atHeadRight;
float atL(int k, int l) { return atF[k * 2 + (l >> 2)][l & 3]; }
vec3 atCol(int k, int l) { return atC[k * 8 + l]; }
float atLinearDepth(float d) { return -perspectiveDepthToViewZ(d, atCameraNear, atCameraFar); }
`;

// Everything after the texture and alpha steps of MeshLambertMaterial is replaced.
const FRAGMENT_BODY = `
  float front = gl_FrontFacing ? 1.0 : 0.0;
  vec3 N = normalize(normal * faceDirection);        // geometric normal, not flipped for back faces
  vec3 V = normalize(vViewPosition);
  vec4 maskTex = atHasMask > .5 ? texture2D(atMask, vUv) : vec4(0.0);
  vec3 mask = maskTex.rgb * front;
  int layer = atLayered > .5 ? int(min(floor(maskTex.a * 8.0 + 0.001), 7.0)) : 0;
  vec3 base = diffuseColor.rgb * mix(atBackFace, vec3(1.0), front);
  // Normal unmapping: bend the normal toward the direction from a centre point.
  vec3 toCenter = (-vViewPosition - atCenter) * atUnit;
  vec3 Nu = normalize(N + atL(${F.NormalUnmap}, layer) * (toCenter - N));
  vec3 L = normalize(atLight);
  vec3 shadeTex = atHasShade > .5 ? texture2D(atShade, vUv).rgb : base;
  vec3 shadeColor = shadeTex * atCol(${C.ShadeColor}, layer);
  float NuL = dot(Nu, L), NV = dot(N, V), lit = dot(Nu, V) * 0.77 + NuL;
  float t = mask.g * 1.5454545 - 0.5151515, t2 = t * t, t3 = t * t2;
  float shadeOffset = min(abs(t), 1.0) * (t - t2 * t) + t3;
  float threshold = atL(${F.ShadeThreshold}, layer);
  float band = clamp(atL(${F.ShadeSharpness}, layer) * (min(lit - threshold, 1.0) - shadeOffset), 0.0, 1.0);
  if (atFace > .5) {
    // SDF face shadow: the threshold comes from the light's angle around the head.
    vec3 flatL = normalize(L - dot(L, atHeadUp) * atHeadUp);
    float side = dot(atHeadRight, flatL) >= 0.0 ? -1.0 : 1.0;
    float pitch = mix(dot(atHeadForward, flatL), dot(atHeadForward, L), atSDFParams.z);
    float sdfThreshold = 1.0 - max(pitch * 0.5 + 0.5, atSDFParams.w);
    vec2 sdfUv = vec2(mix(1.0 - vUv.x, vUv.x, side * 0.5 + 0.5), vUv.y);
    vec2 sdf = texture2D(atSDF, sdfUv).rg;
    float view = dot(atHeadForward, V) * 0.5;
    float value = clamp(sdf.r + atSDFParams.x + atSDFParams.y * view, 0.0, 1.0);
    float s = smoothstep(sdfThreshold - atSDFFeather, sdfThreshold + atSDFFeather, value);
    float b = s >= 0.5 ? s : band;
    band = s + sdf.g * (b - s);
  }
  vec3 diffuse = mix(shadeColor, base, band);
  vec3 lightColor = atLightColor;
  // Rim: fresnel gated by a depth step beside the pixel, so it only lights silhouettes.
  float rim = 0.0;
  if (atRimOn > .5) {
    float depth = atLinearDepth(gl_FragCoord.z);
    float pixels = atL(${F.RimWidth}, layer) * 0.0005 * atScreen.y * atProj11 * 0.4142 * inversesqrt(max(depth * atUnit / max(atModelScale, 1e-4), 1e-4)) * 10.0;
    float dir = sign(N.x);
    vec2 at = clamp(gl_FragCoord.xy + vec2(dir * pixels, 0.0) - 0.5, vec2(0.0), atScreen - 1.0);
    float behind = (atLinearDepth(texelFetch(atDepth, ivec2(at), 0).x) - depth) * atUnit;
    float edge = smoothstep(0.0, 1.0, clamp((behind / max(atModelScale, 1e-4) - 0.12) * 16.6666, 0.0, 1.0));
    rim = min(pow(max(1.0 - NV, 0.01), max(atL(${F.RimEdgeSoftness}, layer), 0.01)) * edge, 1.0) * mask.r;
  }
  vec3 rimLit = atCol(${C.RimLitColor}, layer) * (atL(${F.RimLitThreshold}, layer) * atL(${F.RimLitStrength}, layer) * rim);
  vec3 rimShade = atCol(${C.RimShadeColor}, layer) * (atL(${F.RimShadeThreshold}, layer) * atL(${F.RimShadeStrength}, layer) * rim);
  float rimSide = atIgnoreUnmapInRim > .5 ? dot(N, L) : lit;
  float rimBlend = clamp((min(rimSide - threshold, 1.0) - shadeOffset) * atRimBlendSharpness, 0.0, 1.0);
  vec3 rimColor = mix(rimShade, rimLit, rimBlend);
  vec3 rimLight = mix(clamp(NuL, 0.0, 1.0) * lightColor, vec3(1.0), atIgnoreMainLightInRim);
  vec3 extra = rimColor + rimColor * rimLight * atL(${F.RimIntensity}, layer);
  if (atToggleInvSpec > .5) {
    float x = clamp(1.0 - NV, 0.0, 1.0);
    float gateLevel = mix(atL(${F.RimShadeThreshold}, layer), atL(${F.RimLitThreshold}, layer), band);
    float gate = x * x * x * x >= gateLevel ? 1.0 : 0.0;
    float inv = clamp((pow(x, atL(${F.InvSpecExp}, layer)) * mask.b - atL(${F.InvSpecThreshold}, layer)) * atL(${F.InvSpecSharpness}, layer), 0.0, 1.0);
    extra += atCol(${C.InvSpecColor}, layer) * inv * (1.0 - gate * mask.r) * atL(${F.InvSpecStrength}, layer);
  }
  vec3 spec = vec3(0.0);
  if (atToggleSpec > .5) {
    vec3 H = normalize(V + normalize(atSpecLight));
    float s = clamp((pow(clamp(dot(Nu, H), 0.0, 1.0), atL(${F.SpecExp}, layer)) * mask.b - atL(${F.SpecThreshold}, layer)) * atL(${F.SpecSharpness}, layer), 0.0, 1.0);
    spec = atCol(${C.SpecColor}, layer) * atL(${F.SpecStrength}, layer) * lightColor * s * front * atL(${F.AdditionalLightIntensity}, layer);
    spec *= mix(1.0, band, atIgnoreSpecInShadow);
  }
  if (atMatCapOn > .5) {
    vec3 n = N * vec3(-1.0, -1.0, 1.0), v = V * vec3(-1.0, -1.0, 1.0) + vec3(0.0, 0.0, 1.0);
    vec2 uv = (N.xy + dot(v, n) * v.xy / v.z) * 0.5 + 0.5;
    vec2 matMask = atHasMatCapMask > .5 ? texture2D(atMatCapMask, vUv).rg : vec2(1.0);
    for (int i = 0; i < 2; i++) {
      vec4 m = atMatCap[i], shape = atMatCapShape[i];   // m: index, strength, blend (0 add, 1 multiply), on; shape: exp, threshold, sharpness, tweak
      if (m.w < .5 || float(layer) != m.x) continue;
      vec2 muv = (uv - shape.w) / (1.0 - 2.0 * shape.w);
      vec3 tex = i == 0 ? texture2D(atMatCap0, muv).rgb : texture2D(atMatCap1, muv).rgb;
      vec3 amount = clamp((pow(abs(tex), vec3(shape.x)) - shape.y) * shape.z, 0.0, 1.0) * tex * atMatCapColor[i] * (i == 0 ? matMask.r : matMask.g) * atMatCapShadowLevel * m.y;
      amount += atMatCapOnShadow * (amount * band - amount) * atMatCapShadowLevel;
      diffuse = mix(diffuse + amount, diffuse * amount, m.z);
    }
  }
  vec3 color = diffuse * lightColor + extra * lightColor + spec;
  vec4 emissionTex = atHasEmission > .5 ? texture2D(atEmission, vUv) : vec4(1.0);
  vec3 emission = atCol(${C.EmissionColor}, layer) * atL(${F.EmissionStrength}, layer);
  vec3 added = emission * emissionTex.rgb + color;
  color = mix(added, color * emission * emissionTex.rgb, clamp(atEmissionBlend, 0.0, 1.0));
  color = mix(color, emission * emissionTex.rgb, clamp(atEmissionBlend - 1.0, 0.0, 1.0));
  diffuseColor.a *= mix(1.0, emissionTex.a, atUseEmissionAlpha);
  vec3 outgoingLight = color;`;

const OUTLINE_VERTEX = `
  vec3 atSmooth = _smoothnormal;
  #ifdef USE_SKINNING
    atSmooth = (skinMatrix * vec4(atSmooth, 0.0)).xyz;
  #endif
  if (dot(atSmooth, atSmooth) < 0.01) atSmooth = objectNormal;
  vec2 atDir = (projectionMatrix * vec4(normalMatrix * atSmooth, 0.0)).xy;
  float atLen = length(atDir), atW = max(gl_Position.w * atUnit, 1e-4);
  float atNear = mix(1.0, atZMinRefine, smoothstep(0.0, 1.0, clamp((atW - 1.0) / 11.0, 0.0, 1.0)));
  // with _ToggleOutlineMinusAvailable the width starts at alpha 0.01: clamp((a - 0.01) * 1.0101)
  float atA = atMinus > 0.5 ? clamp((_outline.a - 0.01) * 1.0101010, 0.0, 1.0) : _outline.a;
  float atOffset = atWidth * 0.01 * atA * atNear * min(atW, 20.0) / atW;
  if (atLen > 1e-5) gl_Position.xy += atDir / atLen * vec2(atAspect, 1.0) * atOffset * gl_Position.w;
  vOutline = _outline;`;

export async function prepareAppearance(root, metadata) {
  const loader = new THREE.TextureLoader(), textures = new Map(), pairs = [], outlines = [], records = [];
  async function texture(url, color = true) {
    if (!url) return null;
    if (!textures.has(url)) textures.set(url, loader.loadAsync(url).then(t => { t.flipY = false; t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t }).catch(() => null));
    return textures.get(url);
  }
  const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); blank.needsUpdate = true;
  root.updateMatrixWorld(true);
  const bones = []; root.traverse(o => { if (o.isBone) bones.push(o) });
  const head = bones.find(b => /head$/i.test(b.name)) || bones.find(b => /head/i.test(b.name));
  const rootQ = root.getWorldQuaternion(new THREE.Quaternion());
  const headRest = head ? rootQ.clone().invert().multiply(head.getWorldQuaternion(new THREE.Quaternion())) : null;
  // skinned meshes are culled by their rest-pose bounds, which a moving skeleton leaves behind: in close-ups the hair and
  // face dropped out and only their outline shells were drawn
  const materialPairs = new Map(), meshes = []; root.traverse(o => { if (o.isMesh) { meshes.push(o); o.frustumCulled = false } });
  for (const mesh of meshes) {
    const oldMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material], toonMaterials = [], edgeMaterials = [];
    for (const original of oldMaterials) {
      if (!materialPairs.has(original)) {
        const p = metadata.materials?.[original.name] || {}, s = settings(p), f = p.floats || {}, maps = p.textures || {};
        const [shade, mask, emission, sdf, matcap0, matcap1, matcapMask] = await Promise.all([
          texture(maps._ShadeMap), texture(maps._MaskMap, false), texture(maps._EmissionMap), texture(maps._SDFMap, false),
          texture(maps._MatCapMap0), texture(maps._MatCapMap1), texture(maps._MatCapMaskMap, false)]);
        const baseColor = s.raw('_BaseColor') || {r: 1, g: 1, b: 1, a: 1};
        // Eye layers overlap inside the face mesh and rely on texture alpha, so keep the
        // converter's alpha clip unless the material sets its own cutoff.
        const transparent = s.num('_DstBlend', 0) === 10, alphaTest = s.num('_AlphaTest', 0) >= .5 ? s.num('_Cutoff', .5) : original.alphaTest;
        const known = !!p.shader;
        const mat = new THREE.MeshLambertMaterial({name: original.name, map: original.map,
          color: known ? linear(baseColor) : original.color, opacity: known ? baseColor.a : original.opacity,
          alphaTest: known ? alphaTest : original.alphaTest, transparent: known ? transparent : original.transparent,
          depthWrite: known ? s.num('_ZWrite', 1) > .5 || !transparent : original.depthWrite,
          // The game's _Cull (0 off, 1 front, 2 back). The converted meshes keep Unity's winding, so this culls what
          // the game culls; eyes need it: the iris is two layers, and the inner, backward-facing one sits in front of
          // the pupil and highlights (drawn double-sided it hid them).
          side: known ? [THREE.DoubleSide, THREE.BackSide, THREE.FrontSide][s.num('_Cull', 2)] ?? THREE.FrontSide : original.side});
        mat.defines = {USE_UV: ''};
        mat.userData.extraTextures = [shade, mask, emission, sdf, matcap0, matcap1, matcapMask].filter(Boolean);
        const toggle = k => s.num(k, 0) > .5 ? 1 : 0;
        const matcapOn = toggle('_ToogleMatCap') && (matcap0 || matcap1);
        const rig = s.num('_RIG', 0);
        const u = {
          atF: {value: Array.from({length: LAYER_FLOATS.length * 2}, (_, i) => new THREE.Vector4().fromArray(s.floats, i * 4))},
          atC: {value: s.colors}, atLayered: {value: s.layered ? 1 : 0},
          atRimBlendSharpness: {value: s.num('_RimBlendSharpness', 20)}, atModelScale: {value: s.num('_ModelScale', 1)}, atUnit: {value: 1},
          atToggleSpec: {value: toggle('_ToggleSpecular')}, atToggleInvSpec: {value: toggle('_ToggleInvSpecular')},
          atIgnoreSpecInShadow: {value: toggle('_ToggleIgnoreSpecularInShadow')}, atIgnoreMainLightInRim: {value: toggle('_ToggleIgnoreMainLightInRim')},
          atIgnoreUnmapInRim: {value: toggle('_ToggleIgnoreNormalUnmapInRim')}, atEmissionBlend: {value: s.num('_EmissionBlendType', 0)},
          atUseEmissionAlpha: {value: toggle('_UseEmissionMapAlpha')}, atRimOn: {value: 1}, atFace: {value: s.face ? 1 : 0},
          atBackFace: {value: s.color('_BackFaceColor', 0xffffff)}, atLight: {value: new THREE.Vector3(0, 0, 1)},
          atLightColor: {value: new THREE.Color(1, 1, 1)}, atSpecLight: {value: new THREE.Vector3(0, 0, 1)}, atCenter: {value: new THREE.Vector3()},
          atShade: {value: shade || blank}, atMask: {value: mask || blank}, atEmission: {value: emission || blank}, atDepth: {value: blank},
          atSDF: {value: sdf || blank}, atMatCap0: {value: matcap0 || blank}, atMatCap1: {value: matcap1 || blank}, atMatCapMask: {value: matcapMask || blank},
          atHasShade: {value: shade ? 1 : 0}, atHasMask: {value: mask ? 1 : 0}, atHasEmission: {value: emission ? 1 : 0}, atHasMatCapMask: {value: matcapMask ? 1 : 0},
          atCameraNear: {value: .1}, atCameraFar: {value: 100}, atScreen: {value: new THREE.Vector2(1, 1)}, atProj11: {value: 1},
          atMatCapOn: {value: matcapOn ? 1 : 0}, atMatCapOnShadow: {value: toggle('_MatcapBlendOnShadow')}, atMatCapShadowLevel: {value: s.num('_MatcapOnShadowLevel', 1)},
          atMatCap: {value: [0, 1].map(i => new THREE.Vector4(s.num('_MatCapIdx' + i, 0), s.num('_MatcapStrength' + i, 1), s.num('_BlendAddToMatCap' + i, 0), (i ? matcap1 : matcap0) ? 1 : 0))},
          atMatCapShape: {value: [0, 1].map(i => new THREE.Vector4(s.num('_MatcapExp' + i, 1), s.num('_MatcapThreshold' + i, 0), Math.max(1, s.num('_MatcapSharpness' + i, 1)), s.num('_TweakMatCapUV' + i, 0)))},
          atMatCapColor: {value: [0, 1].map(i => s.color('_MatCapColor' + i, 0xffffff))},
          atSDFParams: {value: new THREE.Vector4(s.num('_SDFBrightnessOffset', 0), s.num('_SDFViewDirAmount', 0), s.num('_SDFPitch', 1), s.num('_SDFBackLightLimit', .3))},
          atSDFFeather: {value: Math.max(s.num('_SDFFeather', .05), 1e-3)},
          atHeadForward: {value: new THREE.Vector3(0, 0, 1)}, atHeadUp: {value: new THREE.Vector3(0, 1, 0)}, atHeadRight: {value: new THREE.Vector3(-1, 0, 0)},
        };
        mat.onBeforeCompile = shader => {
          Object.assign(shader.uniforms, u);
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <packing>', '#include <packing>' + FRAGMENT_HEAD + 'uniform float atSDFFeather;\n')
            .replace('vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;', FRAGMENT_BODY);
        };
        mat.customProgramCacheKey = () => 'astrae-game-toon-v2';
        const outlineColor = s.color('_OutlineColor', 0x000000), useVertexColor = s.num('_ToggleOutlineVertexColor', 1) > .5 ? 1 : 0;
        const edge = new THREE.MeshBasicMaterial({name: original.name + ' outline', color: outlineColor, side: THREE.BackSide, depthWrite: true});
        const edgeUniform = {atWidth: {value: s.num('_ToggleOutlinePass', 1) > .5 ? s.num('_Outline2DWidth', .6) : 0}, atZMinRefine: {value: s.num('_OutlineZMinRefine', .3)},
          atAspect: {value: 1}, atUnit: {value: 1}, atUseVertexColor: {value: useVertexColor}, atMinus: {value: s.num('_ToggleOutlineMinusAvailable', 0) > .5 ? 1 : 0}};
        edge.onBeforeCompile = shader => {
          Object.assign(shader.uniforms, edgeUniform);
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute vec3 _smoothnormal;\nattribute vec4 _outline;\nuniform float atWidth, atZMinRefine, atAspect, atUnit, atMinus;\nvarying vec4 vOutline;')
            .replace('#include <project_vertex>', '#ifndef USE_SKINNING\n#include <beginnormal_vertex>\n#endif\n#include <project_vertex>' + OUTLINE_VERTEX);
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform float atUseVertexColor, atMinus;\nvarying vec4 vOutline;')
            // _ToggleOutlineMinusAvailable: no outline where the vertex alpha is ~0 (the eye parts), as the game's variant discards
            .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  if (atMinus > 0.5 && vOutline.a < 0.01) discard;')
            .replace('vec3 outgoingLight = reflectedLight.indirectDiffuse;', 'vec3 outgoingLight = diffuseColor.rgb * mix(vec3(1.0), vOutline.rgb, atUseVertexColor);');
        };
        edge.customProgramCacheKey = () => 'astrae-game-outline-v3';
        // MeshBasicMaterial already skins objectNormal (and declares skinMatrix) for skinned meshes.
        records.push({u, edgeUniform, rig, mesh, specAdj: s.raw('_SpecDirAdj'), unmapOffset: s.raw('_NormalUnmapCenterOffset')});
        materialPairs.set(original, {mat, edge});
      }
      const pair = materialPairs.get(original); toonMaterials.push(pair.mat); edgeMaterials.push(pair.edge);
    }
    const toon = Array.isArray(mesh.material) ? toonMaterials : toonMaterials[0];
    const edgeMat = Array.isArray(mesh.material) ? edgeMaterials : edgeMaterials[0];
    const outline = mesh.isSkinnedMesh ? new THREE.SkinnedMesh(mesh.geometry, edgeMat) : new THREE.Mesh(mesh.geometry, edgeMat);
    if (mesh.isSkinnedMesh) { outline.bind(mesh.skeleton, mesh.bindMatrix); outline.bindMatrixInverse.copy(mesh.bindMatrixInverse) }
    outline.morphTargetInfluences = mesh.morphTargetInfluences; outline.morphTargetDictionary = mesh.morphTargetDictionary;
    outline.frustumCulled = false; outline.renderOrder = -1; outline.userData.isOutline = true; mesh.add(outline);
    outlines.push(outline); pairs.push({mesh, original: mesh.material, toon}); mesh.material = toon;
  }
  let outlinesOn = true;
  const q = new THREE.Quaternion(), m3 = new THREE.Matrix3(), v = new THREE.Vector3(), forward = new THREE.Vector3(), up = new THREE.Vector3(), right = new THREE.Vector3();
  return {
    setMode(mode) { for (const p of pairs) p.mesh.material = mode === 'base' ? p.original : p.toon },
    setOutlines(value) { outlinesOn = value; outlines.forEach(o => o.visible = value) },
    hideOutlines(hidden) { outlines.forEach(o => o.visible = outlinesOn && !hidden) },
    // light: direction toward the light in view space. depth: a depth texture of the characters for the rim.
    update(camera, width, height, {light, depth, pixelHeight = height} = {}) {
      const unit = 1 / Math.max(root.getWorldScale(v).y, 1e-6);
      // Default key light: fixed in the world, in front of the character, up and to the viewer's left.
      const view = camera.matrixWorldInverse, lightDir = light || new THREE.Vector3(-.4, .75, 1).normalize().transformDirection(view);
      let headInfo = null;
      if (head && headRest) {
        head.getWorldQuaternion(q).multiply(headRest.clone().invert());
        m3.setFromMatrix4(view);
        forward.set(0, 0, 1).applyQuaternion(q).applyMatrix3(m3).normalize();
        up.set(0, 1, 0).applyQuaternion(q).applyMatrix3(m3).normalize();
        right.set(-1, 0, 0).applyQuaternion(q).applyMatrix3(m3).normalize();
        headInfo = true;
      }
      for (const r of records) {
        const u = r.u;
        u.atUnit.value = unit; r.edgeUniform.atUnit.value = unit; r.edgeUniform.atAspect.value = height / Math.max(width, 1);
        u.atLight.value.copy(lightDir);
        u.atCameraNear.value = camera.near; u.atCameraFar.value = camera.far; u.atProj11.value = camera.projectionMatrix.elements[5];
        u.atScreen.value.set(Math.round(pixelHeight * width / Math.max(height, 1)), pixelHeight);
        u.atDepth.value = depth || u.atDepth.value; u.atRimOn.value = depth ? 1 : 0;
        if (headInfo) { u.atHeadForward.value.copy(forward); u.atHeadUp.value.copy(up); u.atHeadRight.value.copy(right) }
        // Unity object space to three.js: the head rig uses (-y, z, -x), other parts (x, -z, y); x is mirrored on import.
        const frame = r.rig === 3 && head ? head : r.mesh, o = r.unmapOffset || {r: 0, g: 0, b: 0}, a = r.specAdj || {r: 0, g: 0, b: 0};
        const local = (x, y, z) => r.rig === 3 && head ? new THREE.Vector3(y, z, -x) : new THREE.Vector3(-x, -z, y);
        u.atCenter.value.copy(local(o.r, o.g, o.b).multiplyScalar(1 / unit)).applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(frame.getWorldQuaternion(q)))
          .add(frame.getWorldPosition(v)).applyMatrix4(view);
        const adj = local(a.r, a.g, a.b).applyQuaternion(frame.getWorldQuaternion(q)).transformDirection(view).multiplyScalar(local(a.r, a.g, a.b).length());
        u.atSpecLight.value.copy(lightDir).add(adj);
      }
    },
    dispose() {
      for (const {mat, edge} of materialPairs.values()) { mat.dispose(); edge.dispose() }
      for (const p of pairs) for (const m of (Array.isArray(p.original) ? p.original : [p.original])) m.dispose();
      blank.dispose();
      Promise.all(textures.values()).then(ts => ts.forEach(t => t?.dispose()));
    },
  };
}
