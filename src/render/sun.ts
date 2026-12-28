import * as THREE from 'three';
import { SHADOWS, type Look } from './level';
import { SUN_DIR } from './rock';

/** How far the second picture of the shadows reaches, in metres, and how near the first one then stays. */
const FAR = 270;
const NEAR = 55;
/** The tangent of half the angle of the sun. It is larger than the real one, so that people can see how soft the shadows get. */
const WIDE = 0.022;
/** Everything rougher than the second number is matte, and below that it changes over bit by bit, so that a puddle has no hard line around it. */
const ROUGH = [0.62, 0.77];

/** Reads the depth of a shadow at any place, between its pixels, and says how much of the sun gets past. */
const SOFT = /* glsl */ `
float shadowTap( sampler2D map, vec2 size, vec2 uv, float z ) {
  vec2 p = uv * size - 0.5, f = fract( p );
  vec2 at = ( floor( p ) + 0.5 ) / size, one = 1.0 / size;
  vec4 lit = vec4( step( z, textureLod( map, at, 0.0 ).r ), step( z, textureLod( map, at + vec2( one.x, 0.0 ), 0.0 ).r ),
    step( z, textureLod( map, at + vec2( 0.0, one.y ), 0.0 ).r ), step( z, textureLod( map, at + one, 0.0 ).r ) );
  return mix( mix( lit.x, lit.y, f.x ), mix( lit.z, lit.w, f.x ), f.y );
}
// The further away the thing is that casts it, the softer the edge of a shadow gets. shadowRadius is how wide the edge is for each step of depth.
float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
  vec3 c = shadowCoord.xyz / shadowCoord.w;
  // Sloping ground must not shade itself, so the depth follows the slope to every place that is looked at.
  vec3 dx = dFdx( c ), dy = dFdy( c );
  float det = dx.x * dy.y - dx.y * dy.x;
  vec2 slope = abs( det ) > 1e-14 ? vec2( dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z ) / det : vec2( 0.0 );
  slope *= min( 1.0, 1.6 / max( length( slope ), 1e-5 ) );
  if ( any( lessThan( c.xy, vec2( 0.0 ) ) ) || any( greaterThan( c, vec3( 1.0 ) ) ) ) return 1.0;
  float turn = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * PI2;
  float z = c.z + shadowBias, least = 1.5 / shadowMapSize.x;
  float wide = max( shadowRadius * 0.09, least * 2.0 ), gap = 0.0, count = 0.0;
  for ( int i = 0; i < 12; i ++ ) {
    float a = float( i ) * 2.39996 + turn;
    vec2 off = vec2( cos( a ), sin( a ) ) * sqrt( ( float( i ) + 0.5 ) / 12.0 ) * wide;
    float g = z + min( dot( slope, off ), 0.0 ) - textureLod( shadowMap, c.xy + off, 0.0 ).r;
    if ( g > 0.0 ) { gap += g; count += 1.0; }
  }
  if ( count < 0.5 ) return 1.0;
  float r = clamp( gap / count * shadowRadius, least, wide ), sum = 0.0;
  for ( int i = 0; i < 16; i ++ ) {
    float a = float( i ) * 2.39996 + turn;
    vec2 off = vec2( cos( a ), sin( a ) ) * sqrt( ( float( i ) + 0.5 ) / 16.0 ) * r;
    sum += shadowTap( shadowMap, shadowMapSize, c.xy + off, z + min( dot( slope, off ), 0.0 ) );
  }
  return mix( 1.0, sum / 16.0, shadowIntensity );
}
`;

/** Makes every material read the shadows of the sun from two pictures: the near one, and the far one where that ends. */
function patch(distant: boolean, soft: boolean): void {
  const { ShaderChunk: chunk } = THREE;
  const swap = (name: 'shadowmap_pars_fragment' | 'lights_fragment_begin', from: RegExp, to: RegExp, put: string): void => {
    const [a, b] = [chunk[name].search(from), chunk[name].search(to)];
    if (a < 0 || b < a) throw new Error(`three.js has changed its ${name}`);
    chunk[name] = chunk[name].slice(0, a) + put + chunk[name].slice(b);
  };
  if (soft) swap('shadowmap_pars_fragment', /#else[^\n]*\s*float getShadow\(/, /#if NUM_SUN_LIGHT_SHADOWS > 0\s*float getSunShadow/, `#else\n${SOFT}\n#endif\n`);
  if (!distant) return;
  // The second light is only there for its shadows, so it adds no light of its own.
  swap('lights_fragment_begin', /#if \( NUM_DIR_LIGHTS > 0 \) && defined\( RE_Direct \)/, /#if \( NUM_RECT_AREA_LIGHTS > 0 \)/, /* glsl */ `#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  getDirectionalLightInfo( directionalLights[ 0 ], directLight );
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
  {
    DirectionalLightShadow a = directionalLightShadows[ 0 ], b = directionalLightShadows[ 1 ];
    vec3 e = abs( vDirectionalShadowCoord[ 0 ].xyz * 2.0 - 1.0 ), k = abs( vDirectionalShadowCoord[ 1 ].xyz * 2.0 - 1.0 );
    float away = smoothstep( 0.82, 0.98, max( e.x, max( e.y, e.z ) ) ), lit = 0.0;
    if ( away < 1.0 ) lit += ( 1.0 - away ) * getShadow( directionalShadowMap[ 0 ], a.shadowMapSize, a.shadowIntensity, a.shadowBias, a.shadowRadius, vDirectionalShadowCoord[ 0 ] );
    if ( away > 0.0 ) lit += away * mix( getShadow( directionalShadowMap[ 1 ], b.shadowMapSize, b.shadowIntensity, b.shadowBias, b.shadowRadius, vDirectionalShadowCoord[ 1 ] ), 1.0, smoothstep( 0.85, 1.0, max( k.x, k.y ) ) );
    if ( receiveShadow ) directLight.color *= lit;
  }
  #endif
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif

`);
}

/** Changes a piece of the code that all materials share. */
function replace(name: 'lights_fragment_begin' | 'lights_fragment_maps', from: string, to: string): void {
  const { ShaderChunk: chunk } = THREE;
  if (!chunk[name].includes(from)) throw new Error(`three.js has changed its ${name}`);
  chunk[name] = chunk[name].replace(from, to);
}

/** What faces away from the sun is dark in any case, so nobody has to look for a shadow on it, unless the light comes THROUGH. */
function away(): void {
  const lit = '( directLight.visible && receiveShadow ', look = ') ? getShadow( directionalShadowMap[ i ]';
  replace('lights_fragment_begin', lit + look, `${lit}&& ( THROUGH || max( dot( geometryNormal, directLight.direction ), dot( geometryClearcoatNormal, directLight.direction ) ) > 0.0 ) ${look}`);
  THREE.ShaderChunk.lights_fragment_begin = `#ifndef THROUGH\n#define THROUGH false\n#endif\n${THREE.ShaderChunk.lights_fragment_begin}`;
}

/**
 * A rough surface mirrors the sky so blurred that it is the light from all around, which every surface looks up anyway. So
 * land, rocks and plants need one look at the picture of the sky instead of two.
 */
function matte(): void {
  const put = (from: string, to: string): void => replace('lights_fragment_maps', from, to);
  put('irradiance += getIBLIrradiance( geometryNormal );', 'vec3 around = getIBLIrradiance( geometryNormal );\nirradiance += around;');
  put('vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );', `float allRound = smoothstep( ${ROUGH[0]}, ${ROUGH[1]}, material.roughness );\nvec3 iblRadiance = around * RECIPROCAL_PI;\nif ( allRound < 1.0 ) iblRadiance = mix( getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ), iblRadiance, allRound );`);
}

/** The sun and its shadows. Make it before the first material is drawn. */
export class Sun {
  readonly light = new THREE.DirectionalLight();
  /** Casts the shadows of what is far away. */
  readonly far: THREE.DirectionalLight | null = null;
  private readonly spot = new THREE.Vector3();
  private odd = false;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, look: Look) {
    const { size, span } = SHADOWS[look.shadows];
    const distant = size > 0 && !!look.distant;
    const soft = size > 0 && !!look.soft;
    renderer.shadowMap.enabled = size > 0;
    // Only this kind lets the shaders read how deep a shadow is.
    renderer.shadowMap.type = soft ? THREE.BasicShadowMap : THREE.PCFShadowMap;
    patch(distant, soft);
    matte();
    // The soft shadows compare neighbouring pixels, so they have to be worked out everywhere.
    if (!distant && !soft) away();
    this.reach(this.light, size, distant ? Math.min(span, NEAR) : span, 170, 320, soft);
    this.light.shadow.bias = -0.0006;
    this.light.shadow.normalBias = 0.06;
    scene.add(this.light, this.light.target);
    if (!distant) return;
    this.far = new THREE.DirectionalLight();
    this.reach(this.far, size, FAR, 480, 940, soft);
    this.far.shadow.bias = -0.0006;
    this.far.shadow.normalBias = 0.3;
    this.far.shadow.autoUpdate = false;
    scene.add(this.far, this.far.target);
  }

  /** `deep` is how much depth the picture has, and `up` how far away from the middle the light stands. */
  private reach(light: THREE.DirectionalLight, size: number, span: number, up: number, deep: number, soft: boolean): void {
    light.castShadow = size > 0;
    light.shadow.mapSize.setScalar(size || 1);
    light.userData = { up, step: ((span * 2) / (size || 512)) * 8 };
    Object.assign(light.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 10, far: 10 + deep });
    if (soft) light.shadow.radius = (WIDE * deep) / (span * 2);
  }

  /** Puts the shadows around a place, in whole steps, which stops their edges from shimmering. The far ones move a few times less often, unless `all` is set. */
  at(focus: THREE.Vector3, all = false): void {
    this.odd = !this.odd;
    for (const light of this.far && (all || this.odd) ? [this.light, this.far] : [this.light]) {
      const { up, step } = light.userData as { up: number; step: number };
      const { spot } = this;
      spot.set(Math.round(focus.x / step) * step, Math.round(focus.y / step) * step, Math.round(focus.z / step) * step);
      light.target.position.copy(spot);
      light.position.copy(spot).addScaledVector(SUN_DIR, up);
      if (light === this.far) light.shadow.needsUpdate = true;
    }
    // The far ones have to come back from there before the next picture.
    if (all) this.odd = false;
  }
}
