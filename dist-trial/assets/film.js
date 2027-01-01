const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./SMAAPass.js","./three.js","./Pass.js"])))=>i.map(i=>d[i]);
import{$ as e,Bt as t,F as n,It as r,Lt as i,Q as a,Rt as o,T as s,Vt as c,Y as l,Z as u,_ as d,bt as f,n as p,st as m,ut as h,xt as g,zt as _}from"./three.js";import{n as v,t as y}from"./Pass.js";import{a as b}from"./rock.js";import{o as x,t as S}from"./preload-helper.js";var C={name:`CopyShader`,uniforms:{tDiffuse:{value:null},opacity:{value:1}},vertexShader:`

		varying vec2 vUv;

		void main() {

			vUv = uv;
			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`

		uniform float opacity;

		uniform sampler2D tDiffuse;

		varying vec2 vUv;

		void main() {

			vec4 texel = texture2D( tDiffuse, vUv );
			gl_FragColor = opacity * texel;


		}`},w={name:`LuminosityHighPassShader`,uniforms:{tDiffuse:{value:null},luminosityThreshold:{value:1},smoothWidth:{value:1},defaultColor:{value:new d(0)},defaultOpacity:{value:0}},vertexShader:`

		varying vec2 vUv;

		void main() {

			vUv = uv;

			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`

		uniform sampler2D tDiffuse;
		uniform vec3 defaultColor;
		uniform float defaultOpacity;
		uniform float luminosityThreshold;
		uniform float smoothWidth;

		varying vec2 vUv;

		void main() {

			vec4 texel = clamp( texture2D( tDiffuse, vUv ), 0.0, 65504.0 ); // clamp to the half float range to prevent NaN, negative and infinite values from propagating

			float v = luminance( texel.xyz );

			vec4 outputColor = vec4( defaultColor.rgb, defaultOpacity );

			float alpha = smoothstep( luminosityThreshold, luminosityThreshold + smoothWidth, v );

			gl_FragColor = mix( outputColor, texel, alpha );

		}`},T=class t extends v{constructor(t,i=1,a,s){super(),this.strength=i,this.radius=a,this.threshold=s,this.resolution=t===void 0?new o(256,256):new o(t.x,t.y),this.clearColor=new d(0,0,0),this.needsSwap=!1,this.renderTargetsHorizontal=[],this.renderTargetsVertical=[],this.nMips=5;let l=Math.round(this.resolution.x/2),u=Math.round(this.resolution.y/2);this.renderTargetBright=new c(l,u,{type:n,depthBuffer:!1}),this.renderTargetBright.texture.name=`UnrealBloomPass.bright`,this.renderTargetBright.texture.generateMipmaps=!1;for(let e=0;e<this.nMips;e++){let t=new c(l,u,{type:n,depthBuffer:!1});t.texture.name=`UnrealBloomPass.h`+e,t.texture.generateMipmaps=!1,this.renderTargetsHorizontal.push(t);let r=new c(l,u,{type:n,depthBuffer:!1});r.texture.name=`UnrealBloomPass.v`+e,r.texture.generateMipmaps=!1,this.renderTargetsVertical.push(r),l=Math.round(l/2),u=Math.round(u/2)}let f=w;this.highPassUniforms=r.clone(f.uniforms),this.highPassUniforms.luminosityThreshold.value=s,this.highPassUniforms.smoothWidth.value=.01,this.materialHighPassFilter=new g({uniforms:this.highPassUniforms,vertexShader:f.vertexShader,fragmentShader:f.fragmentShader}),this.separableBlurMaterials=[];let p=[6,10,14,18,22];l=Math.round(this.resolution.x/2),u=Math.round(this.resolution.y/2);for(let e=0;e<this.nMips;e++)this.separableBlurMaterials.push(this._getSeparableBlurMaterial(p[e])),this.separableBlurMaterials[e].uniforms.invSize.value=new o(1/l,1/u),l=Math.round(l/2),u=Math.round(u/2);this.compositeMaterial=this._getCompositeMaterial(this.nMips),this.compositeMaterial.uniforms.blurTexture1.value=this.renderTargetsVertical[0].texture,this.compositeMaterial.uniforms.blurTexture2.value=this.renderTargetsVertical[1].texture,this.compositeMaterial.uniforms.blurTexture3.value=this.renderTargetsVertical[2].texture,this.compositeMaterial.uniforms.blurTexture4.value=this.renderTargetsVertical[3].texture,this.compositeMaterial.uniforms.blurTexture5.value=this.renderTargetsVertical[4].texture,this.compositeMaterial.uniforms.bloomStrength.value=i,this.compositeMaterial.uniforms.bloomRadius.value=.1;let m=[1,.8,.6,.4,.2];this.compositeMaterial.uniforms.bloomFactors.value=m,this.bloomTintColors=[new _(1,1,1),new _(1,1,1),new _(1,1,1),new _(1,1,1),new _(1,1,1)],this.compositeMaterial.uniforms.bloomTintColors.value=this.bloomTintColors,this.copyUniforms=r.clone(C.uniforms),this.blendMaterial=new g({uniforms:this.copyUniforms,vertexShader:C.vertexShader,fragmentShader:C.fragmentShader,premultipliedAlpha:!0,blending:2,depthTest:!1,depthWrite:!1,transparent:!0}),this._oldClearColor=new d,this._oldClearAlpha=1,this._basic=new e,this._fsQuad=new y(null)}dispose(){for(let e=0;e<this.renderTargetsHorizontal.length;e++)this.renderTargetsHorizontal[e].dispose();for(let e=0;e<this.renderTargetsVertical.length;e++)this.renderTargetsVertical[e].dispose();this.renderTargetBright.dispose();for(let e=0;e<this.separableBlurMaterials.length;e++)this.separableBlurMaterials[e].dispose();this.materialHighPassFilter.dispose(),this.compositeMaterial.dispose(),this.blendMaterial.dispose(),this._basic.dispose(),this._fsQuad.dispose()}setSize(e,t){let n=Math.round(e/2),r=Math.round(t/2);this.renderTargetBright.setSize(n,r);for(let e=0;e<this.nMips;e++)this.renderTargetsHorizontal[e].setSize(n,r),this.renderTargetsVertical[e].setSize(n,r),this.separableBlurMaterials[e].uniforms.invSize.value=new o(1/n,1/r),n=Math.round(n/2),r=Math.round(r/2)}render(e,n,r,i,a){e.getClearColor(this._oldClearColor),this._oldClearAlpha=e.getClearAlpha();let o=e.autoClear;e.autoClear=!1,e.setClearColor(this.clearColor,0),a&&e.state.buffers.stencil.setTest(!1),this.renderToScreen&&(this._fsQuad.material=this._basic,this._basic.map=r.texture,e.setRenderTarget(null),e.clear(),this._fsQuad.render(e)),this.highPassUniforms.tDiffuse.value=r.texture,this.highPassUniforms.luminosityThreshold.value=this.threshold,this._fsQuad.material=this.materialHighPassFilter,e.setRenderTarget(this.renderTargetBright),e.clear(),this._fsQuad.render(e);let s=this.renderTargetBright;for(let n=0;n<this.nMips;n++)this._fsQuad.material=this.separableBlurMaterials[n],this.separableBlurMaterials[n].uniforms.colorTexture.value=s.texture,this.separableBlurMaterials[n].uniforms.direction.value=t.BlurDirectionX,e.setRenderTarget(this.renderTargetsHorizontal[n]),e.clear(),this._fsQuad.render(e),this.separableBlurMaterials[n].uniforms.colorTexture.value=this.renderTargetsHorizontal[n].texture,this.separableBlurMaterials[n].uniforms.direction.value=t.BlurDirectionY,e.setRenderTarget(this.renderTargetsVertical[n]),e.clear(),this._fsQuad.render(e),s=this.renderTargetsVertical[n];this._fsQuad.material=this.compositeMaterial,this.compositeMaterial.uniforms.bloomStrength.value=this.strength,this.compositeMaterial.uniforms.bloomRadius.value=this.radius,this.compositeMaterial.uniforms.bloomTintColors.value=this.bloomTintColors,e.setRenderTarget(this.renderTargetsHorizontal[0]),e.clear(),this._fsQuad.render(e),this._fsQuad.material=this.blendMaterial,this.copyUniforms.tDiffuse.value=this.renderTargetsHorizontal[0].texture,a&&e.state.buffers.stencil.setTest(!0),this.renderToScreen?(e.setRenderTarget(null),this._fsQuad.render(e)):(e.setRenderTarget(r),this._fsQuad.render(e)),e.setClearColor(this._oldClearColor,this._oldClearAlpha),e.autoClear=o}_getSeparableBlurMaterial(e){let t=[],n=e/3;for(let r=0;r<e;r++)t.push(.39894*Math.exp(-.5*r*r/(n*n))/n);let r=[],i=[];for(let n=1;n<e;n+=2){let a=t[n],o=n+1<e?t[n+1]:0,s=a+o;r.push((n*a+(n+1)*o)/s),i.push(s)}return new g({defines:{KERNEL_PAIRS:r.length},uniforms:{colorTexture:{value:null},invSize:{value:new o(.5,.5)},direction:{value:new o(.5,.5)},centerWeight:{value:t[0]},gaussianOffsets:{value:r},gaussianWeights:{value:i}},vertexShader:`

				varying vec2 vUv;

				void main() {

					vUv = uv;
					gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

				}`,fragmentShader:`

				#include <common>

				varying vec2 vUv;

				uniform sampler2D colorTexture;
				uniform vec2 invSize;
				uniform vec2 direction;
				uniform float centerWeight;
				uniform float gaussianOffsets[KERNEL_PAIRS];
				uniform float gaussianWeights[KERNEL_PAIRS];

				void main() {

					vec3 diffuseSum = texture2D( colorTexture, vUv ).rgb * centerWeight;

					for ( int i = 0; i < KERNEL_PAIRS; i ++ ) {

						vec2 uvOffset = direction * invSize * gaussianOffsets[ i ];
						vec3 sample1 = texture2D( colorTexture, vUv + uvOffset ).rgb;
						vec3 sample2 = texture2D( colorTexture, vUv - uvOffset ).rgb;
						diffuseSum += ( sample1 + sample2 ) * gaussianWeights[ i ];

					}

					gl_FragColor = vec4( diffuseSum, 1.0 );

				}`})}_getCompositeMaterial(e){return new g({defines:{NUM_MIPS:e},uniforms:{blurTexture1:{value:null},blurTexture2:{value:null},blurTexture3:{value:null},blurTexture4:{value:null},blurTexture5:{value:null},bloomStrength:{value:1},bloomFactors:{value:null},bloomTintColors:{value:null},bloomRadius:{value:0}},vertexShader:`

				varying vec2 vUv;

				void main() {

					vUv = uv;
					gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

				}`,fragmentShader:`

				varying vec2 vUv;

				uniform sampler2D blurTexture1;
				uniform sampler2D blurTexture2;
				uniform sampler2D blurTexture3;
				uniform sampler2D blurTexture4;
				uniform sampler2D blurTexture5;
				uniform float bloomStrength;
				uniform float bloomRadius;
				uniform float bloomFactors[NUM_MIPS];
				uniform vec3 bloomTintColors[NUM_MIPS];

				float lerpBloomFactor( const in float factor ) {

					float mirrorFactor = 1.2 - factor;
					return mix( factor, mirrorFactor, bloomRadius );

				}

				void main() {

					// 3.0 for backwards compatibility with previous alpha-based intensity
					vec3 bloom = 3.0 * bloomStrength * (
						lerpBloomFactor( bloomFactors[ 0 ] ) * bloomTintColors[ 0 ] * texture2D( blurTexture1, vUv ).rgb +
						lerpBloomFactor( bloomFactors[ 1 ] ) * bloomTintColors[ 1 ] * texture2D( blurTexture2, vUv ).rgb +
						lerpBloomFactor( bloomFactors[ 2 ] ) * bloomTintColors[ 2 ] * texture2D( blurTexture3, vUv ).rgb +
						lerpBloomFactor( bloomFactors[ 3 ] ) * bloomTintColors[ 3 ] * texture2D( blurTexture4, vUv ).rgb +
						lerpBloomFactor( bloomFactors[ 4 ] ) * bloomTintColors[ 4 ] * texture2D( blurTexture5, vUv ).rgb
					);

					float bloomAlpha = max( bloom.r, max( bloom.g, bloom.b ) );
					gl_FragColor = vec4( bloom, bloomAlpha );

				}`})}};T.BlurDirectionX=new o(1,0),T.BlurDirectionY=new o(0,1);var E={name:`FXAAShader`,uniforms:{tDiffuse:{value:null},resolution:{value:new o(1/1024,1/512)}},vertexShader:`

		varying vec2 vUv;

		void main() {

			vUv = uv;
			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`

		uniform sampler2D tDiffuse;
		uniform vec2 resolution;
		varying vec2 vUv;

		#define EDGE_STEP_COUNT 6
		#define EDGE_GUESS 8.0
		#define EDGE_STEPS 1.0, 1.5, 2.0, 2.0, 2.0, 4.0
		const float edgeSteps[ EDGE_STEP_COUNT ] = float[ EDGE_STEP_COUNT ]( EDGE_STEPS );

		float _ContrastThreshold = 0.0312;
		float _RelativeThreshold = 0.063;
		float _SubpixelBlending = 1.0;

		vec4 Sample( sampler2D tex2D, vec2 uv ) {

			return textureLod( tex2D, uv, 0.0 );

		}

		float SampleLuminance( sampler2D tex2D, vec2 uv ) {

			return dot( Sample( tex2D, uv ).rgb, vec3( 0.3, 0.59, 0.11 ) );

		}

		float SampleLuminance( sampler2D tex2D, vec2 texSize, vec2 uv, float uOffset, float vOffset ) {

			uv += texSize * vec2( uOffset, vOffset );
			return SampleLuminance( tex2D, uv );

		}

		struct LuminanceData {

			float m, n, e, s, w;
			float ne, nw, se, sw;
			float highest, lowest, contrast;

		};

		LuminanceData SampleLuminanceNeighborhood( sampler2D tex2D, vec2 texSize, vec2 uv ) {

			LuminanceData l;
			l.m = SampleLuminance( tex2D, uv );
			l.n = SampleLuminance( tex2D, texSize, uv, 0.0, 1.0 );
			l.e = SampleLuminance( tex2D, texSize, uv, 1.0, 0.0 );
			l.s = SampleLuminance( tex2D, texSize, uv, 0.0, - 1.0 );
			l.w = SampleLuminance( tex2D, texSize, uv, - 1.0, 0.0 );

			l.ne = SampleLuminance( tex2D, texSize, uv, 1.0, 1.0 );
			l.nw = SampleLuminance( tex2D, texSize, uv, - 1.0, 1.0 );
			l.se = SampleLuminance( tex2D, texSize, uv, 1.0, - 1.0 );
			l.sw = SampleLuminance( tex2D, texSize, uv, - 1.0, - 1.0 );

			l.highest = max( max( max( max( l.n, l.e ), l.s ), l.w ), l.m );
			l.lowest = min( min( min( min( l.n, l.e ), l.s ), l.w ), l.m );
			l.contrast = l.highest - l.lowest;
			return l;

		}

		bool ShouldSkipPixel( LuminanceData l ) {

			float threshold = max( _ContrastThreshold, _RelativeThreshold * l.highest );
			return l.contrast < threshold;

		}

		float DeterminePixelBlendFactor( LuminanceData l ) {

			float f = 2.0 * ( l.n + l.e + l.s + l.w );
			f += l.ne + l.nw + l.se + l.sw;
			f *= 1.0 / 12.0;
			f = abs( f - l.m );
			f = clamp( f / l.contrast, 0.0, 1.0 );

			float blendFactor = smoothstep( 0.0, 1.0, f );
			return blendFactor * blendFactor * _SubpixelBlending;

		}

		struct EdgeData {

			bool isHorizontal;
			float pixelStep;
			float oppositeLuminance, gradient;

		};

		EdgeData DetermineEdge( vec2 texSize, LuminanceData l ) {

			EdgeData e;
			float horizontal =
				abs( l.n + l.s - 2.0 * l.m ) * 2.0 +
				abs( l.ne + l.se - 2.0 * l.e ) +
				abs( l.nw + l.sw - 2.0 * l.w );
			float vertical =
				abs( l.e + l.w - 2.0 * l.m ) * 2.0 +
				abs( l.ne + l.nw - 2.0 * l.n ) +
				abs( l.se + l.sw - 2.0 * l.s );
			e.isHorizontal = horizontal >= vertical;

			float pLuminance = e.isHorizontal ? l.n : l.e;
			float nLuminance = e.isHorizontal ? l.s : l.w;
			float pGradient = abs( pLuminance - l.m );
			float nGradient = abs( nLuminance - l.m );

			e.pixelStep = e.isHorizontal ? texSize.y : texSize.x;

			if ( pGradient < nGradient ) {

				e.pixelStep = - e.pixelStep;
				e.oppositeLuminance = nLuminance;
				e.gradient = nGradient;

			} else {

				e.oppositeLuminance = pLuminance;
				e.gradient = pGradient;

			}

			return e;

		}

		float DetermineEdgeBlendFactor( sampler2D tex2D, vec2 texSize, LuminanceData l, EdgeData e, vec2 uv ) {

			vec2 uvEdge = uv;
			vec2 edgeStep;
			if ( e.isHorizontal ) {

				uvEdge.y += e.pixelStep * 0.5;
				edgeStep = vec2( texSize.x, 0.0 );

			} else {

				uvEdge.x += e.pixelStep * 0.5;
				edgeStep = vec2( 0.0, texSize.y );

			}

			float edgeLuminance = ( l.m + e.oppositeLuminance ) * 0.5;
			float gradientThreshold = e.gradient * 0.25;

			vec2 puv = uvEdge + edgeStep * edgeSteps[ 0 ];
			float pLuminanceDelta = SampleLuminance( tex2D, puv ) - edgeLuminance;
			bool pAtEnd = abs( pLuminanceDelta ) >= gradientThreshold;

			for ( int i = 1; i < EDGE_STEP_COUNT && ! pAtEnd; i++ ) {

				puv += edgeStep * edgeSteps[ i ];
				pLuminanceDelta = SampleLuminance( tex2D, puv ) - edgeLuminance;
				pAtEnd = abs( pLuminanceDelta ) >= gradientThreshold;

			}

			if ( ! pAtEnd ) {

				puv += edgeStep * EDGE_GUESS;

			}

			vec2 nuv = uvEdge - edgeStep * edgeSteps[ 0 ];
			float nLuminanceDelta = SampleLuminance( tex2D, nuv ) - edgeLuminance;
			bool nAtEnd = abs( nLuminanceDelta ) >= gradientThreshold;

			for ( int i = 1; i < EDGE_STEP_COUNT && ! nAtEnd; i++ ) {

				nuv -= edgeStep * edgeSteps[ i ];
				nLuminanceDelta = SampleLuminance( tex2D, nuv ) - edgeLuminance;
				nAtEnd = abs( nLuminanceDelta ) >= gradientThreshold;

			}

			if ( ! nAtEnd ) {

				nuv -= edgeStep * EDGE_GUESS;

			}

			float pDistance, nDistance;
			if ( e.isHorizontal ) {

				pDistance = puv.x - uv.x;
				nDistance = uv.x - nuv.x;

			} else {

				pDistance = puv.y - uv.y;
				nDistance = uv.y - nuv.y;

			}

			float shortestDistance;
			bool deltaSign;
			if ( pDistance <= nDistance ) {

				shortestDistance = pDistance;
				deltaSign = pLuminanceDelta >= 0.0;

			} else {

				shortestDistance = nDistance;
				deltaSign = nLuminanceDelta >= 0.0;

			}

			if ( deltaSign == ( l.m - edgeLuminance >= 0.0 ) ) {

				return 0.0;

			}

			return 0.5 - shortestDistance / ( pDistance + nDistance );

		}

		vec4 ApplyFXAA( sampler2D tex2D, vec2 texSize, vec2 uv ) {

			LuminanceData luminance = SampleLuminanceNeighborhood( tex2D, texSize, uv );

			if ( ! ShouldSkipPixel( luminance ) ) {

				float pixelBlend = DeterminePixelBlendFactor( luminance );
				EdgeData edge = DetermineEdge( texSize, luminance );
				float edgeBlend = DetermineEdgeBlendFactor( tex2D, texSize, luminance, edge, uv );
				float finalBlend = max( pixelBlend, edgeBlend );

				if ( edge.isHorizontal ) {

					uv.y += edge.pixelStep * finalBlend;

				} else {

					uv.x += edge.pixelStep * finalBlend;

				}

			}

			return Sample( tex2D, uv );

		}

		void main() {

			gl_FragColor = ApplyFXAA( tDiffuse, resolution.xy, vUv );

		}`},[D,O,k]=[1,2,3],A=Array.from({length:8},(e,t)=>[2,3].map(e=>{let[n,r]=[0,1];for(let i=t+1;i>0;i=Math.floor(i/e))n+=(r/=e)*(i%e);return n-.5})),j=[`Neutral`,`ACESFilmic`,`AgX`,`Reinhard`],M=`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,N=`
  uniform sampler2D uDepth; uniform mat4 uBack, uProj; uniform vec2 uPx;
  vec3 place(vec2 uv){
    // The depth is that of the middle of a pixel, so the place has to be as well.
    uv = (floor(uv / uPx) + 0.5) * uPx;
    vec4 p = uBack * vec4(vec3(uv, texture2D(uDepth, uv).r) * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }
  // Another dice in every frame, when the frames are put together afterwards.
  uniform float uRoll;
  float grain(vec2 p){ return fract(52.9829189 * fract(dot(p + uRoll, vec2(0.06711056, 0.00583715)))); }
`,P=`
  float noise(float t){
    vec3 k = fract(vec3(gl_FragCoord.xyx + fract(t * 7.13) * 311.0) * 0.1031);
    k += dot(k, k.yzx + 33.33);
    return fract((k.x + k.y) * k.z) - 0.5;
  }
`,F=`
  float bright(vec3 c){ return c.g + 0.5 * (c.r + c.b); }
  void slope(inout vec2 dir, inout float len, float w, float a, float b, float c, float d, float e){
    vec2 way = vec2(d - b, e - a);
    vec2 most = max(max(abs(vec2(d, e) - c), abs(c - vec2(b, a))), 1e-5), l = clamp(abs(way) / most, 0.0, 1.0);
    dir += way * w;
    len += dot(l, l) * w;
  }
  void tap(inout vec4 sum, vec2 off, vec2 dir, vec2 len, float lobe, float ends, vec3 c){
    vec2 v = vec2(dot(off, dir), dot(off, vec2(-dir.y, dir.x))) * len;
    float d = min(dot(v, v), ends), b = 0.4 * d - 1.0, a = lobe * d - 1.0;
    sum += vec4(c, 1.0) * (1.5625 * b * b - 0.5625) * a * a;
  }
  vec3 larger(sampler2D map, vec2 uv, vec2 px){
    vec2 p = uv / px - 0.5, at = floor(p);
    p -= at;
    #define SPOT(x, y) texture2D(map, (at + vec2(x, y) + 0.5) * px).rgb
    vec3 b = SPOT(0.0, -1.0), c = SPOT(1.0, -1.0), e = SPOT(-1.0, 0.0), f = SPOT(0.0, 0.0), g = SPOT(1.0, 0.0), h = SPOT(2.0, 0.0);
    vec3 i = SPOT(-1.0, 1.0), j = SPOT(0.0, 1.0), k = SPOT(1.0, 1.0), l = SPOT(2.0, 1.0), n = SPOT(0.0, 2.0), o = SPOT(1.0, 2.0);
    float lb = bright(b), lc = bright(c), le = bright(e), lf = bright(f), lg = bright(g), lh = bright(h), li = bright(i), lj = bright(j), lk = bright(k), ll = bright(l), ln = bright(n), lo = bright(o);
    vec2 dir = vec2(0.0);
    float len = 0.0;
    slope(dir, len, (1.0 - p.x) * (1.0 - p.y), lb, le, lf, lg, lj);
    slope(dir, len, p.x * (1.0 - p.y), lc, lf, lg, lh, lk);
    slope(dir, len, (1.0 - p.x) * p.y, lf, li, lj, lk, ln);
    slope(dir, len, p.x * p.y, lg, lj, lk, ll, lo);
    dir = dot(dir, dir) < 1.0 / 32768.0 ? vec2(1.0, 0.0) : normalize(dir);
    len *= 0.5;
    len *= len;
    vec2 far = vec2(1.0 + (1.0 / max(abs(dir.x), abs(dir.y)) - 1.0) * len, 1.0 - 0.5 * len);
    float lobe = 0.5 - 0.29 * len, ends = 1.0 / lobe;
    vec4 sum = vec4(0.0);
    #define TAP(x, y, c) tap(sum, vec2(x, y) - p, dir, far, lobe, ends, c);
    TAP(0.0, -1.0, b) TAP(1.0, -1.0, c) TAP(-1.0, 0.0, e) TAP(0.0, 0.0, f) TAP(1.0, 0.0, g) TAP(2.0, 0.0, h)
    TAP(-1.0, 1.0, i) TAP(0.0, 1.0, j) TAP(1.0, 1.0, k) TAP(2.0, 1.0, l) TAP(0.0, 2.0, n) TAP(1.0, 2.0, o)
    return clamp(sum.rgb / sum.a, min(min(f, g), min(j, k)), max(max(f, g), max(j, k)));
  }
`,I=new h(2,2);I.deleteAttribute(`normal`);var L=new m,R=(e,t)=>t||e.filter===D||e.filter===O,z=class{renderer;light;shot;glance;soft;mixed;past;graded;edged;bloom=new T(new o(1,1),.22,.5,.92);quad=new y;trace;smooth;mix;settle;copy;print;fxaa;smaa=null;finish;before=new u;now=new u;sun=new _;eye=new _;place=new _;was=new d;lamps=Array.from({length:6},()=>new t);lens=[new u,new u];clock=0;frames=0;together=0;fresh=!0;look;beams=0;wide=1;high=1;small=!1;wanted=null;spare=[];constructor(e,t,r){this.renderer=e,this.light=r;let a={type:n,depthBuffer:!1};this.shot=new c(1,1,{type:n,samples:t.smooth,depthTexture:new s(1,1,i)}),[this.glance,this.soft,this.mixed,this.graded,this.edged,...this.past]=Array.from({length:7},()=>new c(1,1,a));let l={uDepth:{value:this.shot.depthTexture},uBack:{value:new u},uProj:{value:new u},uPx:{value:new o},uRoll:{value:0}},f=(e,t)=>new g({uniforms:{...l,...e},vertexShader:M,fragmentShader:t,depthTest:!1,depthWrite:!1});this.trace=f({uShot:{value:this.shot.texture},uSun:{value:new _},uUp:{value:new _},uShaft:{value:new d},uSunAt:{value:new _},uNear:{value:null},uFar:{value:null},uLamps:{value:null},uTints:{value:null},uNearAt:{value:new u},uFarAt:{value:new u}},`
      varying vec2 vUv; uniform sampler2D uShot; uniform vec3 uSun, uUp, uShaft; ${N}
      #ifdef LAMPS
      uniform vec4 uLamps[LAMPS]; uniform vec3 uTints[LAMPS];
      #endif
      vec3 facing(vec2 uv, vec3 p, vec2 d){
        // On each side, the neighbour that lies closest in depth belongs to the same surface.
        vec3 l = p - place(uv - vec2(d.x, 0.0)), r = place(uv + vec2(d.x, 0.0)) - p, b = p - place(uv - vec2(0.0, d.y)), t = place(uv + vec2(0.0, d.y)) - p;
        return normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));
      }
      #if BEAMS == 2
      uniform mat4 uNearAt, uFarAt; uniform vec3 uSunAt;
      #ifdef SOFT
      uniform highp sampler2D uNear, uFar;
      #define LIT(map, c) step(c.z, textureLod(map, c.xy, 0.0).r)
      #else
      uniform highp sampler2DShadow uNear, uFar;
      #define LIT(map, c) textureLod(map, c, 0.0)
      #endif
      // Whether the sun reaches a place in the air. Nobody knows that outside of the pictures of the shadows.
      float sunny(vec3 p){
        vec3 c = (uNearAt * vec4(p, 1.0)).xyz, e = abs(c - 0.5);
        if (max(e.x, max(e.y, e.z)) < 0.5) return LIT(uNear, c);
        #ifdef DISTANT
        c = (uFarAt * vec4(p, 1.0)).xyz; e = abs(c - 0.5);
        if (max(e.x, max(e.y, e.z)) < 0.5) return LIT(uFar, c);
        #endif
        return 1.0;
      }
      #endif
      void main(){
        vec4 here = texture2D(uShot, vUv);
        float raw = texture2D(uDepth, vUv).r;
        float dice = grain(gl_FragCoord.xy);
        vec3 light = vec3(0.0);
        float open = 1.0;
        if (raw < 0.99999) {
          // This picture is half as big, so the middle of its pixels lies on the line between two pixels of the depth. A rounding
          // error would then take a pixel for its own neighbour in some columns, and those would show as stripes.
          vec2 mid = (floor(vUv / uPx - 0.25) + 0.5) * uPx;
          vec3 p = place(mid);
          float away = -p.z;
          vec3 n = facing(mid, p, uPx);
          #ifdef TAPS
          const float R = SHADE_REACH;
          float reach = min(R * uProj[1][1] * 0.5 / away, 0.22);
          if (away < 160.0 && reach > uPx.y * 2.0) {
            float sum = 0.0;
            for (int i = 0; i < TAPS; i++) {
              float a = (float(i) + 0.5) / float(TAPS), turn = (a * 7.0 + dice) * 6.2831853;
              vec3 v = place(mid + vec2(cos(turn) * uProj[0][0] / uProj[1][1], sin(turn)) * a * reach) - p;
              float d = length(v);
              sum += max(dot(v, n) / (d + 0.02) - 0.10 - 0.02 * away / (1.0 + d * 20.0), 0.0) * smoothstep(R, R * 0.25, d);
            }
            open = 1.0 - min(sum * 4.0 * SHADE / float(TAPS), 0.82);
            open = mix(open, 1.0, smoothstep(90.0, 160.0, away));
          }
          #endif
          // How much of the light a surface throws back is not known, so its own colour has to say that.
          vec3 own = here.rgb / (max(here.r, max(here.g, here.b)) + 0.12);
          #ifdef LAMPS
          // Explosions and flames light up whatever is turned towards them.
          vec3 lit = here.rgb / (max(here.r, max(here.g, here.b)) + 0.45);
          for (int i = 0; i < LAMPS; i++) {
            if (uLamps[i].w <= 0.0) break;
            vec3 to = uLamps[i].xyz - p;
            float d = dot(to, to);
            light += lit * uTints[i] * uLamps[i].w * (0.15 + 0.85 * max(dot(n, to) / sqrt(d + 0.01), 0.0)) / (2.0 + d);
          }
          #endif
          #ifdef BOUNCE
          // Light that has hit something nearby goes on from there and takes its colour along. Each step looks further away.
          float around = min(FAR_LIGHT * uProj[1][1] * 0.5 / away, 0.35);
          if (around > uPx.y * 3.0) {
            vec3 sum = vec3(0.0);
            for (int i = 0; i < BOUNCE; i++) {
              float a = (float(i) + 0.5) / float(BOUNCE), turn = (a * 5.0 + dice) * 6.2831853;
              vec2 at = mid + vec2(cos(turn) * uProj[0][0] / uProj[1][1], sin(turn)) * a * around;
              if (any(lessThan(at, vec2(0.0))) || any(greaterThan(at, vec2(1.0)))) continue;
              vec3 v = place(at) - p;
              float d = length(v);
              sum += min(texture2D(uShot, at).rgb, 2.5) * max(dot(v, n) / (d + 0.05) - 0.08, 0.0) * smoothstep(FAR_LIGHT, 1.0, d);
            }
            light += sum / float(BOUNCE) * own * 1.6 * BOUNCED;
          }
          #endif
          #ifdef PUDDLES
          float wet = 1.0 - here.a;
          if (wet > 0.03) {
            // The ground is made of flat pieces, so look further around for its slope, and trust the vertical more.
            vec2 wide = max(uPx, vec2(uProj[0][0], uProj[1][1]) * 0.35 / away);
            vec3 m = normalize(facing(mid, p, wide) + uUp * 1.5);
            vec3 look = normalize(p);
            vec3 rough = vec3(grain(gl_FragCoord.xy + 7.0), grain(gl_FragCoord.yx + 31.0), grain(gl_FragCoord.xy + 59.0)) - 0.5;
            vec3 ray = reflect(look, normalize(m + rough * (0.05 + 0.13 * (1.0 - wet))));
            float t = 0.25 * (0.6 + dice), was = 0.0;
            for (int i = 0; i < PUDDLES; i++) {
              vec3 q = p + ray * t;
              vec4 c = uProj * vec4(q, 1.0);
              vec2 at = c.xy / c.w * 0.5 + 0.5;
              if (c.w <= 0.0 || any(lessThan(at, vec2(0.0))) || any(greaterThan(at, vec2(1.0)))) break;
              float gap = place(at).z - q.z;
              if (gap > 0.0 && gap < 0.4 + (t - was) * 1.6) {
                float lo = was, hi = t;
                for (int j = 0; j < 5; j++) {
                  float mid = (lo + hi) * 0.5;
                  vec4 k = uProj * vec4(p + ray * mid, 1.0);
                  vec2 u = k.xy / k.w * 0.5 + 0.5;
                  if (place(u).z > (p + ray * mid).z) { hi = mid; at = u; } else lo = mid;
                }
                if (texture2D(uDepth, at).r > 0.99999) break;
                vec2 side = smoothstep(0.0, 0.12, at) * smoothstep(1.0, 0.88, at);
                float grazing = 0.08 + 0.92 * pow(1.0 - max(dot(-look, m), 0.0), 3.0);
                light += min(texture2D(uShot, at).rgb, 3.0) * wet * grazing * side.x * side.y;
                break;
              }
              was = t;
              t *= PUDDLE_STEP;
            }
          }
          #endif
        }
        #if BEAMS == 2
        {
          // Goes along the view through the dusty air, and counts how much of it is in the sun.
          vec3 end = place(vUv);
          float whole = length(end), far = min(whole, REACH), sum = 0.0;
          vec3 way = end / whole;
          for (int i = 0; i < BEAM_STEPS; i++) sum += sunny(way * far * (float(i) + dice) / float(BEAM_STEPS));
          float toward = max(dot(way, uSunAt), 0.0);
          sum /= float(BEAM_STEPS);
          // Where nothing casts a shadow there is no beam to see, only haze, and too much of that would wash out the land.
          sum *= mix(0.4, 1.0, min(1.0, 4.0 * sum * (1.0 - sum) + 2.0 * (1.0 - sum)));
          light += BEAM * uShaft * uSun.z * sum * (1.0 - exp(-far * 0.006)) * (0.03 + 0.32 * toward * toward + 0.75 * pow(toward, 10.0));
        }
        #elif BEAMS == 1
        // The sun shines past the edges of things, through dust in the air.
        if (uSun.z > 0.0) {
          vec2 step1 = (uSun.xy - vUv) / 20.0;
          float sum = 0.0;
          for (int i = 0; i < 20; i++) {
            vec2 at = vUv + step1 * (float(i) + dice);
            if (all(greaterThan(at, vec2(0.0))) && all(lessThan(at, vec2(1.0)))) sum += step(0.99999, texture2D(uDepth, at).r) * (1.0 - float(i) / 26.0);
          }
          light += BEAM * uShaft * uSun.z * sum / 20.0 * exp(-length((uSun.xy - vUv) * vec2(uPx.y / uPx.x, 1.0)) * 2.2);
        }
        #endif
        gl_FragColor = vec4(light, open);
      }`),this.smooth=f({uIn:{value:null},uStep:{value:new o}},`
      varying vec2 vUv; uniform sampler2D uIn; uniform vec2 uStep; ${N}
      void main(){
        float z = place(vUv).z;
        vec4 sum = texture2D(uIn, vUv);
        float all = 1.0;
        for (int i = -3; i <= 3; i++) {
          if (i == 0) continue;
          vec2 at = vUv + uStep * float(i);
          float w = exp(-float(i * i) * 0.16) * max(0.0, 1.0 - abs(place(at).z - z) / (0.12 - z * 0.03));
          sum += texture2D(uIn, at) * w;
          all += w;
        }
        gl_FragColor = sum / all;
      }`),this.mix=f({uShot:{value:this.shot.texture},uGlance:{value:this.glance.texture},uBefore:{value:new u},uShift:{value:new o},uFocus:{value:0},uHeat:{value:0},uT:{value:0},uShutter:{value:0}},`
      varying vec2 vUv; uniform sampler2D uShot, uGlance; uniform mat4 uBefore; uniform vec2 uShift; uniform float uFocus, uHeat, uT, uShutter; ${N}
      vec3 lit(vec2 uv){
        vec4 c = texture2D(uShot, uv), g = texture2D(uGlance, uv);
        // Corners get darker, but lamps and lava do not.
        return c.rgb * mix(g.a, 1.0, smoothstep(0.7, 2.0, max(c.r, max(c.g, c.b)))) + g.rgb;
      }
      void main(){
        vec2 uv = vUv;
        vec3 p = place(uv);
        #ifdef HEAT
        // Hot air above lava bends the light from whatever is behind it.
        if (uHeat > 0.0) {
          float much = uHeat * smoothstep(40.0, 260.0, -p.z);
          vec2 wave = vec2(sin(uv.y * 190.0 - uT * 5.0 + sin(uv.x * 60.0 + uT * 1.7) * 2.0), sin(uv.x * 150.0 + uT * 3.1 + sin(uv.y * 90.0 - uT * 2.3) * 2.0));
          uv += wave * much * 0.0011 * HEAT;
        }
        #endif
        vec3 c = lit(uv);
        float dice = grain(gl_FragCoord.xy);
        float kind = texture2D(uShot, uv).a;
        #ifdef STREAKS
        // The land streaks past while the shutter is open.
        vec4 was = uBefore * vec4(p, 1.0);
        vec2 move = (uv - uShift - (was.xy / was.w * 0.5 + 0.5)) * uShutter;
        float far = length(move);
        move *= min(1.0, 0.035 * max(1.0, STREAKS) / max(far, 1e-5));
        if (uFocus > 0.0 || kind > 1.5) far = 0.0;
        #else
        const float far = 0.0;
        #endif
        #ifdef BLUR
        // In the garage, what is far behind the vehicle is out of focus. On the road that is the distance, if anything.
        float sharp = uFocus > 0.0 ? uFocus * 1.3 : 45.0;
        float wide = uFocus > 0.0 ? smoothstep(uFocus * 1.35, uFocus * 3.5, -p.z) * 0.014 : smoothstep(60.0, 420.0, -p.z) * ROAD_BLUR;
        if (wide > max(0.0004, far * 0.5)) {
          float all = 1.0;
          for (int i = 0; i < 28; i++) {
            float a = sqrt((float(i) + 0.5) / 28.0), turn = float(i) * 2.39996 + dice * 6.28;
            vec2 at = uv + vec2(cos(turn) * uPx.x / uPx.y, sin(turn)) * a * wide;
            float w = step(sharp, -place(at).z);
            vec3 s = lit(at);
            // Bright spots stay bright and turn into discs.
            w *= 1.0 + min(max(s.r, max(s.g, s.b)), 6.0);
            c += s * w; all += w;
          }
          c /= all;
        }
        #else
        const float wide = 0.0;
        #endif
        #ifdef STREAKS
        if (far > uPx.y && wide <= max(0.0004, far * 0.5)) {
          float all = 1.0;
          for (int i = 0; i < 9; i++) {
            vec2 at = uv + move * ((float(i) + dice) / 9.0 - 0.5);
            float w = 1.0 - step(1.5, texture2D(uShot, at).a);
            c += lit(at) * w; all += w;
          }
          c /= all;
        }
        #endif
        gl_FragColor = vec4(c, 1.0);
      }`),this.settle=f({uIn:{value:this.mixed.texture},uShot:{value:this.shot.texture},uPast:{value:null},uBefore:this.mix.uniforms.uBefore,uShift:this.mix.uniforms.uShift,uFresh:{value:1}},`
      varying vec2 vUv; uniform sampler2D uIn, uShot, uPast; uniform mat4 uBefore; uniform vec2 uShift; uniform float uFresh; ${N}
      // Bright spots would win over everything around them, so they are squeezed first. Light and colour are kept apart.
      vec3 squeeze(vec3 c){ c /= 1.0 + max(c.r, max(c.g, c.b)); return vec3(dot(c, vec3(0.25, 0.5, 0.25)), c.r - c.b, c.g - (c.r + c.b) * 0.5); }
      vec3 loosen(vec3 c){ float s = c.x - c.z * 0.5; c = vec3(s + c.y * 0.5, c.x + c.z * 0.5, s - c.y * 0.5); return max(c / max(1.0 - max(c.r, max(c.g, c.b)), 0.004), 0.0); }
      // Reads the frames before between their pixels, without making them softer every time.
      vec3 past(vec2 uv){
        vec2 p = uv / uPx, mid = floor(p - 0.5) + 0.5, f = p - mid;
        vec2 a = f * (-0.5 + f * (1.0 - 0.5 * f)), b = 1.0 + f * f * (-2.5 + 1.5 * f), c = f * (0.5 + f * (2.0 - 1.5 * f)), d = f * f * (-0.5 + 0.5 * f);
        vec2 e = b + c, l = (mid - 1.0) * uPx, m = (mid + c / e) * uPx, r = (mid + 2.0) * uPx;
        vec4 s = vec4(texture2D(uPast, m).rgb, 1.0) * e.x * e.y + vec4(texture2D(uPast, vec2(l.x, m.y)).rgb, 1.0) * a.x * e.y + vec4(texture2D(uPast, vec2(r.x, m.y)).rgb, 1.0) * d.x * e.y
          + vec4(texture2D(uPast, vec2(m.x, l.y)).rgb, 1.0) * e.x * a.y + vec4(texture2D(uPast, vec2(m.x, r.y)).rgb, 1.0) * e.x * d.y;
        return max(s.rgb / s.a, 0.0);
      }
      void main(){
        // This frame looks at another spot of every pixel than the one before. What lies nearest says how this place has moved.
        vec3 sum = vec3(0.0), mean = vec3(0.0), square = vec3(0.0);
        vec2 off = uShift / uPx, front = vUv;
        float all = 0.0, near = 2.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 o = vec2(float(x), float(y)), at = vUv + o * uPx;
          vec3 c = squeeze(texture2D(uIn, at).rgb);
          float w = exp(-2.3 * dot(o - off, o - off)), z = texture2D(uDepth, at).r;
          sum += c * w; all += w; mean += c; square += c * c;
          if (z < near) { near = z; front = at; }
        }
        vec3 now = sum / all;
        mean /= 9.0;
        vec3 wide = sqrt(max(square / 9.0 - mean * mean, 0.0)) * 1.1 + 0.002;
        vec4 was = uBefore * vec4(place(front), 1.0);
        vec2 move = front - uShift - (was.xy / was.w * 0.5 + 0.5);
        // Nobody knows how a vehicle moves, but the camera follows the one that people look at.
        // Names go along with it, and have to stay easy to read.
        float kind = max(texture2D(uShot, front).a, texture2D(uShot, vUv).a);
        float moving = kind < 1.5 ? 0.0 : kind < 2.5 ? 0.6 : 0.3;
        if (moving > 0.0) move = vec2(0.0);
        vec2 from = vUv - move;
        float fresh = max(uFresh, step(0.5, max(abs(from.x - 0.5), abs(from.y - 0.5))));
        if (fresh < 0.5) {
          vec3 old = squeeze(past(from));
          // What does not fit in with this frame is something else that was here before, and would leave a ghost.
          vec3 way = old - mean, over = abs(way) / wide;
          old = mean + way / max(1.0, max(over.x, max(over.y, over.z)));
          now = mix(old, now, max(moving, min(0.07 + length(move / uPx) * 0.004, 0.3)));
        }
        gl_FragColor = vec4(loosen(now), 1.0);
      }`),this.copy=f({uIn:{value:null}},`varying vec2 vUv; uniform sampler2D uIn; void main(){ gl_FragColor = texture2D(uIn, vUv); }`),this.print=f({uIn:{value:this.mixed.texture},uT:{value:0},uSun:{value:new _},uFlare:{value:new d},uDamp:x,toneMappingExposure:{value:1}},`
      varying vec2 vUv; uniform sampler2D uIn; uniform float uT, uDamp; uniform vec3 uSun, uFlare; ${N}
      #include <tonemapping_pars_fragment>
      ${P}
      vec3 see(vec2 uv){
        #ifdef FRINGE
        // A cheap lens bends each colour a little differently, and most of all near the edges.
        vec2 q = uv - 0.5;
        q *= dot(q, q) * FRINGE * 0.011;
        return vec3(texture2D(uIn, uv - q).r, texture2D(uIn, uv).g, texture2D(uIn, uv + q).b);
        #else
        return texture2D(uIn, uv).rgb;
        #endif
      }
      void main(){
        vec3 c = see(vUv);
        #ifdef SHARPEN
        // Bring out fine detail, without a bright line along the edges.
        vec3 round1 = (see(vUv + vec2(uPx.x, 0.0)) + see(vUv - vec2(uPx.x, 0.0)) + see(vUv + vec2(0.0, uPx.y)) + see(vUv - vec2(0.0, uPx.y))) * 0.25;
        c = max(c + clamp((c - round1) * 0.45 * SHARPEN, -0.12 * SHARPEN * c, 0.12 * SHARPEN * c + 0.01), 0.0);
        #endif
        // Rain wets the glass at the edges, and what is behind it gets soft. It keeps still, and the middle stays sharp.
        float wet = uDamp * smoothstep(0.42, 0.64, length((vUv - 0.5) * vec2(1.0, 0.95)));
        if (wet > 0.01) {
          vec2 wide = vec2(uPx.x / uPx.y, 1.0) * wet * 0.016;
          vec3 sum = c;
          for (int i = 1; i < 14; i++) sum += texture2D(uIn, vUv + vec2(cos(float(i) * 2.39996), sin(float(i) * 2.39996)) * sqrt(float(i) / 14.0) * wide).rgb;
          c = mix(c, sum / 14.0, min(1.0, wet * 2.0));
        }
        #ifdef FLARE
        if (uSun.z > 0.0) {
          // How much of the sun is not behind something.
          float seen = 0.0;
          for (int i = 0; i < 12; i++) {
            float a = float(i) * 2.39996;
            vec2 at = uSun.xy + vec2(cos(a) * uPx.x / uPx.y, sin(a)) * sqrt((float(i) + 0.5) / 12.0) * 0.012;
            if (all(greaterThan(at, vec2(0.0))) && all(lessThan(at, vec2(1.0)))) seen += step(0.99999, texture2D(uDepth, at).r) / 12.0;
          }
          if (seen > 0.0) {
            // Light bounces between the lenses, and leaves spots on the line from the sun through the middle.
            vec2 wide = vec2(uPx.y / uPx.x, 1.0), from = (uSun.xy - 0.5) * wide, me = (vUv - 0.5) * wide;
            vec3 sum = vec3(0.0);
            for (int i = 0; i < 5; i++) {
              float k = float(i), size = 0.035 + 0.05 * fract(k * 0.618 + 0.3);
              float d = length(me + from * (0.35 + k * 0.38)) / size;
              sum += mix(vec3(1.0, 0.55, 0.25), vec3(0.35, 0.75, 1.0), fract(k * 0.41)) * (smoothstep(1.0, 0.85, d) * (0.35 + 0.65 * d * d));
            }
            vec2 off = me - from;
            sum += vec3(0.6, 0.75, 1.0) * exp(-abs(off.y) * 130.0) * exp(-abs(off.x) * 3.0) * 1.6;
            c += sum * uFlare * uSun.z * seen * 0.05 * FLARE;
          }
        }
        #endif
        // More contrast around the middle, a little less colour in the dark, and darker corners.
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, mix(0.86, 1.04, smoothstep(0.0, 0.25, l)) * COLOURS);
        // Real leaves are far less green than people paint them.
        float leaf = clamp((c.g - max(c.r, c.b)) / max(c.g, 0.01) * 1.8, 0.0, 1.0);
        // Whoever is infected glows in a green that no leaf has.
        leaf *= 1.0 - smoothstep(0.1, 0.3, c.g) * (1.0 - smoothstep(0.12, 0.3, c.r / max(c.g, 0.01)));
        c = mix(c, l * vec3(0.98, 1.06, 0.52), leaf * 0.5);
        c = max(c, 0.0) * pow(max(l, 1e-4) / 0.2, CONTRAST) * BRIGHT;
        #if MOOD == 1
        c *= vec3(1.10, 1.0, 0.84);
        #elif MOOD == 2
        c *= vec3(0.88, 1.0, 1.14);
        #elif MOOD == 3
        // As in the cinema: cold shadows and warm light.
        c *= mix(vec3(0.80, 1.02, 1.20), vec3(1.12, 1.0, 0.84), smoothstep(0.02, 0.6, l));
        #elif MOOD == 4
        c = vec3(dot(c, vec3(0.30, 0.59, 0.11)));
        #endif
        vec2 q = vUv - 0.5;
        c *= max(0.0, 1.0 - dot(q, q) * 0.42 * VIGNETTE);
        gl_FragColor = sRGBTransferOETF(vec4(CURVE(c), 1.0));
        #ifdef GRAIN
        gl_FragColor.rgb += noise(uT) * GRAIN;
        #endif
      }`),this.print.toneMapped=!1,this.fxaa=new g({uniforms:{tDiffuse:{value:this.graded.texture},resolution:{value:new o}},vertexShader:E.vertexShader,fragmentShader:E.fragmentShader,depthTest:!1,depthWrite:!1}),this.finish=f({uIn:{value:null},uT:this.print.uniforms.uT},`
      varying vec2 vUv; uniform sampler2D uIn; uniform vec2 uPx; uniform float uT; ${P}
      #ifdef SMALL
      ${F}
      #define READ larger(uIn, vUv, uPx)
      #else
      #define READ texture2D(uIn, vUv).rgb
      #endif
      void main(){ gl_FragColor = vec4(READ + noise(uT) * GRAIN, 1.0); }`),this.apply(t,!1)}set(e,t=this.small){let n=this.wanted={look:{...e},small:t},r=this.definesFor(e,t),i=[this.trace,this.mix,this.print,this.finish].map((e,t)=>new g({uniforms:e.uniforms,vertexShader:e.vertexShader,fragmentShader:e.fragmentShader,defines:r[t],depthTest:!1,depthWrite:!1,toneMapped:e.toneMapped})),a=R(e,t);this.warm(a?i.slice(0,3):i.slice(0,2),a?i.slice(3):i.slice(2,3)).then(()=>{this.wanted===n&&(this.wanted=null,this.apply(n.look,t)),this.spare.push(...i)})}ready(){let{look:e,bloom:t,later:n}=this,r=n?this.finish:this.print,i=[this.trace,this.smooth,this.mix];return e.filter===k&&i.push(this.settle,this.copy),e.filter===D&&i.push(this.fxaa),n&&i.push(this.print),e.glow&&i.push(t.materialHighPassFilter,...t.separableBlurMaterials,t.compositeMaterial,t.blendMaterial),this.warm(i,[r])}warm(e,t){let{renderer:n}=this,r=n.getRenderTarget(),i=[[e,this.glance],[t,null]].map(([e,t])=>{let r=new f;for(let t of e)r.add(new a(I,t));return n.setRenderTarget(t),n.compileAsync(r,L)});return n.setRenderTarget(r),Promise.all(i)}definesFor(e,t){let{light:n}=this,r=this.beamsFor(e),i=e=>Object.fromEntries(Object.entries(e).filter(([,e])=>e)),a=e=>e.toFixed(4),o=e=>Object.fromEntries(Object.entries(e).filter(([,e])=>e).map(([e,t])=>[e,a(t)])),s=e.fine===2?2.5:1,c={...i({TAPS:Math.round([0,9,18,32][e.corners]*s),PUDDLES:e.puddles&&(s>1?66:34),BOUNCE:e.bounce&&Math.round(16*s),SOFT:Number(this.renderer.shadowMap.type===0),DISTANT:Number(!!n.far),LAMPS:e.fire&&6}),BEAMS:r,BEAM_STEPS:Math.round(28*s),PUDDLE_STEP:s>1?`1.1`:`1.2`,FAR_LIGHT:s>1?`10.0`:`7.0`,REACH:n.far?`170.0`:`70.0`,SHADE:a(e.dark),SHADE_REACH:a(1.3*e.around),BOUNCED:a(e.bounce),BEAM:a(e.rays)},l={...o({HEAT:e.heat,BLUR:e.blur,STREAKS:e.streaks}),ROAD_BLUR:[`0.0`,`0.0`,`0.0022`,`0.0045`][e.blur]},u=a(Math.max(.006,e.grain*.022));return[c,l,{...o({SHARPEN:e.sharpen,FLARE:e.flare,FRINGE:e.fringe}),...R(e,t)?{}:{GRAIN:u},VIGNETTE:a(e.vignette),CURVE:`${j[e.curve]}ToneMapping`,BRIGHT:a(2**(e.bright*.3)),CONTRAST:a(.1+e.contrast*.12),COLOURS:a(1+e.colours*.22),MOOD:e.mood},{GRAIN:u,...t?{SMALL:1}:{}}]}beamsFor(e){return this.light.light.castShadow?e.beams:Math.min(1,e.beams)}apply(e,t){this.look={...e},this.small=t,this.beams=this.beamsFor(e);let{shot:n}=this,r=this.definesFor(e,t);for(let[e,t]of[this.trace,this.mix,this.print,this.finish].entries())t.defines=r[e],t.needsUpdate=!0;e.filter===O&&!this.smaa&&S(async()=>{let{SMAAPass:e}=await import(`./SMAAPass.js`);return{SMAAPass:e}},__vite__mapDeps([0,1,2]),import.meta.url).then(({SMAAPass:e})=>{this.smaa=new e,this.smaa.clear=!0,this.smaa.setSize(this.wide,this.high)}),n.samples!==e.smooth&&(n.samples=e.smooth,n.dispose()),this.fit()}get later(){return R(this.look,this.small)}setSize(e,t,n){[this.wide,this.high]=[e,t],this.fit();let{look:r,small:i}=this.wanted??{look:this.look,small:this.small},a=!!r.upscale&&n.width>e*1.01;a!==i&&this.set(r,a)}get size(){return{width:this.wide,height:this.high}}fit(){let{wide:e,high:t}=this,n=this.look.fine?1:2;this.shot.setSize(e,t),this.mixed.setSize(e,t),this.bloom.setSize(e,t);let{filter:r}=this.look,{later:i}=this;for(let n of this.past)n.setSize(r===k?e:1,r===k?t:1);this.graded.setSize(i?e:1,i?t:1);let a=r===D||r===O;this.edged.setSize(a?e:1,a?t:1),this.fxaa.uniforms.resolution.value.set(1/e,1/t),this.smaa?.setSize(r===O?e:1,r===O?t:1),this.glance.setSize(Math.ceil(e/n),Math.ceil(t/n)),this.soft.setSize(Math.ceil(e/n),Math.ceil(t/n)),this.trace.uniforms.uPx.value.set(1/e,1/t),this.fresh=!0}render(e,t,n,r,i,a){let{renderer:o,trace:s,smooth:c,mix:u,print:d,look:f,beams:p,light:m}=this;this.clock+=r;let{lens:h,past:g}=this,[_,v]=[h[0].copy(t.projectionMatrix),h[1].copy(t.projectionMatrixInverse)],y=u.uniforms.uShift.value;if(y.set(0,0),s.uniforms.uRoll.value=0,f.filter===k){let[e,n]=A[++this.frames%A.length];y.set(e/this.wide,n/this.high),t.projectionMatrix.elements[8]-=y.x*2,t.projectionMatrix.elements[9]-=y.y*2,t.projectionMatrixInverse.copy(t.projectionMatrix).invert(),s.uniforms.uRoll.value=this.frames%32*5.588238}o.setRenderTarget(this.shot),o.render(e,t);let{autoClear:x}=o;o.autoClear=!1,s.uniforms.uBack.value.copy(t.projectionMatrixInverse),s.uniforms.uProj.value.copy(t.projectionMatrix),s.uniforms.uUp.value.set(0,1,0).transformDirection(t.matrixWorldInverse);let S=this.sun.copy(b).multiplyScalar(1e3).add(t.position).project(t),C=t.getWorldDirection(this.eye).dot(b);if(s.uniforms.uSun.value.set(S.x*.5+.5,S.y*.5+.5,p===2?n.shafts:l.smoothstep(C,.25,.7)*n.shafts),s.uniforms.uShaft.value.set(n.sun[0]),d.uniforms.uSun.value.set(S.x*.5+.5,S.y*.5+.5,n.shafts>0?l.smoothstep(C,.3,.6):0),d.uniforms.uFlare.value.set(n.sun[0]),p===2){s.uniforms.uSunAt.value.copy(b).transformDirection(t.matrixWorldInverse);for(let[e,n,r]of[[`uNear`,`uNearAt`,m.light],[`uFar`,`uFarAt`,m.far]])r&&(s.uniforms[e].value=r.shadow.map.depthTexture,s.uniforms[n].value.multiplyMatrices(r.shadow.matrix,t.matrixWorld))}if(f.fire){s.uniforms.uLamps.value=this.lamps,s.uniforms.uTints.value=a.tints;for(let[e,n]of this.lamps.entries()){let{x:r,y:i,z:o,w:s}=a.at[e];this.eye.set(r,i,o).applyMatrix4(t.matrixWorldInverse),n.set(this.eye.x,this.eye.y,this.eye.z,s*f.fire)}}if(f.corners||f.bounce||f.puddles||p||f.fire&&a.at[0].w>0){this.draw(s,this.glance);for(let[e,t,n,r]of[[this.glance,this.soft,1,0],[this.soft,this.glance,0,1]])c.uniforms.uIn.value=e.texture,c.uniforms.uStep.value.set(n/e.width,r/e.height),this.draw(c,t)}else{o.getClearColor(this.was);let e=o.getClearAlpha();o.setRenderTarget(this.glance),o.setClearColor(0,1),o.clear(),o.setClearColor(this.was,e)}if(this.place.distanceToSquared(t.position)>64&&(this.fresh=!0),this.place.copy(t.position),t.projectionMatrix.copy(_),t.projectionMatrixInverse.copy(v),this.now.multiplyMatrices(_,t.matrixWorldInverse),u.uniforms.uBefore.value.multiplyMatrices(this.fresh?this.now:this.before,t.matrixWorld),this.before.copy(this.now),u.uniforms.uFocus.value=i,u.uniforms.uHeat.value=n.heat,u.uniforms.uT.value=this.clock,u.uniforms.uShutter.value=r>0?Math.min(1,.006*f.streaks/r):0,this.draw(u,this.mixed),f.filter===k&&(this.together=this.fresh?1:this.together+1,this.settle.uniforms.uFresh.value=Number(this.fresh),this.settle.uniforms.uPast.value=g[0].texture,this.draw(this.settle,g[1]),g.reverse(),this.copy.uniforms.uIn.value=g[0].texture,this.draw(this.copy,this.mixed)),this.fresh=!1,this.bloom.strength=n.bloom*f.glow,f.glow&&this.bloom.render(o,this.mixed,this.mixed,r,!1),d.uniforms.uT.value=this.clock,d.uniforms.toneMappingExposure.value=o.toneMappingExposure,!this.later)this.draw(d,null);else{let e=f.filter===D||f.filter===O&&this.smaa;this.draw(d,this.graded),f.filter===D?this.draw(this.fxaa,this.edged):e&&this.smaa.render(o,this.edged,this.graded,r,!1),this.finish.uniforms.uIn.value=(e?this.edged:this.graded).texture,this.draw(this.finish,null)}o.autoClear=x;for(let e of this.spare.splice(0))e.dispose()}get settling(){let{filter:e}=this.look;return this.wanted?!0:e===k?this.together<24:e===O&&!this.smaa}cut(){this.fresh=!0}draw(e,t){this.renderer.setRenderTarget(t),this.quad.material=e,this.quad.render(this.renderer)}};p.dithering_fragment+=`
#ifdef MOVING
gl_FragColor.a = ${4 .toFixed(1)};
#endif`;export{z as Film};