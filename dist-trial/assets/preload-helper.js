import{Bt as e,C as t,D as n,Dt as r,F as i,It as a,Q as o,R as s,Z as c,_ as l,gt as u,mt as d,q as f,r as p,ut as m,w as h,xt as g,z as _,zt as v}from"./three.js";import{M as y,U as b,a as x,u as S,v as C}from"./rock.js";var w={ground:1,sky:2},T={value:0},E={value:0},D={transparent:!0,blending:5,blendSrc:204,blendDst:205,blendSrcAlpha:201,blendDstAlpha:201};function O(e,t={}){let n=new o(new r(1500,32,16),new g({side:1,depthWrite:!1,uniforms:t,fragmentShader:e,vertexShader:`varying vec3 vD; void main(){ vD = normalize(position); gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww; }`}));return n.renderOrder=w.sky,n}function k(e){let[n,r]=[e.world.nx+1,e.world.nz+1],a=new Uint16Array(n*r);for(let t=0;t<n;t++)for(let i=0;i<r;i++)a[i*n+t]=h.toHalfFloat(e.heights[t*r+i]);let o=new t(a,n,r,u,i);return o.minFilter=o.magFilter=f,o.needsUpdate=!0,o}var A=e=>`
uniform sampler2D uGround;
float groundAt(vec2 p){ return texture2D(uGround, ((p + vec2(${e.halfX.toFixed(1)}, ${e.halfZ.toFixed(1)})) / ${e.cell.toFixed(1)} + 0.5) / vec2(${(e.nx+1).toFixed(1)}, ${(e.nz+1).toFixed(1)})).r; }
`;function j(e,n,r,a,o,s){let[c,l]=[e.world.halfX*2,e.world.halfZ*2],u=new Uint16Array(c*l*4),p=h.toHalfFloat,m=(t,n)=>{for(let r=0;r<6.2;r+=.8)if(e.heightAt(t.x+Math.cos(r)*n,t.z+Math.sin(r)*n)<2)return!0;return!1},g=n.filter(e=>e.y<3&&m(e,Math.max(e.sx,e.sz))),_=r.filter(e=>e.kind===`rock`&&e.y<3&&e.y+e.scale*.6>2&&m(e,e.scale)),v=o.length?o:[{x:1e6,z:0}],x=b(v.map(e=>[e.x,e.z])),S=s??v[0];for(let t=0;t<c;t++)for(let n=0;n<l;n++){let[r,i]=[t+.5-e.world.halfX,n+.5-e.world.halfZ];if(e.heightAt(r,i)>3.5)continue;let o=x(r,i),s=(v[o].x-r)**2+(v[o].z-i)**2,[l,d]=[v[Math.max(0,o-2)],v[Math.min(v.length-1,o+2)]],f=Math.hypot(d.x-l.x,d.z-l.z)||1,m=2.4/(1+s/120),h=0;for(let e of g)for(let[t,n]of[[2.2,.3],[1.4,.65],[.6,1]])n>h&&y(e,r,i,t)&&(h=n);for(let e of _)h=Math.max(h,1-Math.max(0,Math.hypot(e.x-r,e.z-i)-e.scale*.9)/1.8);h=Math.max(h,1.1-Math.hypot(r-S.x,i-S.z)/24);let b=(n*c+t)*4;u[b]=p((d.x-l.x)/f*m),u[b+1]=p((d.z-l.z)/f*m),u[b+2]=p(h),u[b+3]=p(a.sun(r,2,i,1.5))}let C=new t(u,c,l,d,i);return C.minFilter=C.magFilter=f,C.needsUpdate=!0,C}var M={shallow:`0.10, 0.68, 0.70`,deep:`0.01, 0.30, 0.60`,low:`0.60, 0.82, 0.95`,high:`0.08, 0.38, 0.86`,land:[`0.16, 0.40, 0.20`,`0.55, 0.30, 0.18`]};function N(e,t,n,r,i,s=M,l,u=e.river){let d={...a.clone(p.fog),uT:{value:0},uGround:{value:i},uRiver:{value:j(e,t,n,r,u,l)},uTile:{value:S()},uSun:{value:x},uMirror:{value:null},uMirrorAt:{value:new c},uMirrorOn:{value:0}},f=new g({uniforms:d,transparent:!0,fog:!0,depthWrite:!1,vertexShader:`
      varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
        vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,fragmentShader:`
      uniform float uT; uniform sampler2D uTile, uRiver, uMirror; uniform mat4 uMirrorAt; uniform float uMirrorOn; uniform vec3 uSun; varying vec3 vW;
      #include <common>
      #include <fog_pars_fragment>
      ${A(e.world)}
      float wave(vec2 p){ return texture2D(uTile, p * 0.024).r + 0.32 * texture2D(uTile, p * 0.083 + 0.4).r; }
      vec3 swell(vec2 p){ const float e = 0.22; float a = wave(p); return vec3(a - wave(p + vec2(e, 0.0)), a - wave(p + vec2(0.0, e)), a); }
      float lace(vec2 p){ return texture2D(uTile, p * 0.045).g * 0.6 + texture2D(uTile, p * 0.11 + 0.3).g * 0.4; }
      void main(){
        vec2 p = vW.xz;
        float ground = groundAt(p);
        float depth = ${2 .toFixed(1)} - ground;
        if (depth < -0.12) discard;
        vec4 river = texture2D(uRiver, (p + vec2(${e.world.halfX.toFixed(1)}, ${e.world.halfZ.toFixed(1)})) / vec2(${(e.world.halfX*2).toFixed(1)}, ${(e.world.halfZ*2).toFixed(1)}));
        // The pattern is carried along by the river. Two copies take turns, so that neither gets stretched for long.
        float turn = uT * 0.32 + texture2D(uTile, p * 0.006).r;
        float t1 = fract(turn), t2 = fract(turn + 0.5), k = abs(t1 * 2.0 - 1.0);
        vec2 p1 = p - river.xy * (t1 - 0.5) * 3.1, p2 = p - river.xy * (t2 - 0.5) * 3.1 + 17.3;
        vec3 s = mix(swell(p1), swell(p2), k);
        float far = length(cameraPosition - vW);
        vec3 n = normalize(vec3(s.x, 0.10 + far * 0.0011, s.y));
        vec3 v = normalize(cameraPosition - vW);

        // The bed shows through where it is shallow, with moving lines of light on it.
        float deep = smoothstep(0.05, 1.45, depth);
        vec3 col = mix(vec3(${s.shallow}), vec3(${s.deep}), deep);
        col *= 0.86 + 0.3 * smoothstep(0.35, 0.95, s.z);
        float net = min(texture2D(uTile, p1 * 0.05 + s.xy).g, texture2D(uTile, p2 * 0.043 - s.xy).g);
        float light = (1.0 - smoothstep(0.02, 0.17, net)) * smoothstep(0.0, 0.25, depth) * (1.0 - smoothstep(0.5, 1.5, depth)) * river.a * (1.0 - smoothstep(25.0, 70.0, far));
        col += vec3(0.42, 0.50, 0.36) * light;
        col *= 0.62 + 0.38 * river.a;

        // The mirror image: sky, or the land when something tall is in the way.
        vec3 r = reflect(-v, n); r.y = max(r.y, 0.03);
        vec3 sky = mix(vec3(${s.low}), vec3(${s.high}), smoothstep(0.0, 0.6, r.y));
        // The land is mirrored more calmly than the sky, or it breaks up into spots.
        vec3 q = reflect(-v, normalize(vec3(n.x * 0.35, n.y, n.z * 0.35))); q.y = max(q.y, 0.02);
        vec2 out2 = normalize(q.xz); float up = q.y / length(q.xz);
        float hit = 0.0, top = 0.0;
        for (int i = 0; i < 4; i++) { float d = 7.0 * pow(2.0, float(i)); float h = groundAt(p + out2 * d) - ${2 .toFixed(1)};
          float c = smoothstep(-0.10, 0.10, h / d - up); hit = max(hit, c); top = max(top, h * c); }
        vec3 land = mix(vec3(${s.land[0]}), vec3(${s.land[1]}), smoothstep(4.0, 12.0, top)) * (0.8 + 0.5 * s.z);
        float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, v), 0.0), 4.0);
        vec3 seen = mix(sky, land, hit);
        // On a fast machine there is a true picture of the land upside down, and the waves push it about.
        vec4 m = uMirrorAt * vec4(vW, 1.0);
        vec2 at = m.xy / m.w + n.xz * vec2(0.022, 0.05) * smoothstep(0.0, 12.0, far) / (1.0 + far * 0.012);
        seen = mix(seen, min(texture2D(uMirror, clamp(at, 0.002, 0.998)).rgb, vec3(1.6)), uMirrorOn);
        col = mix(col, seen, mix(fres * 0.7, min(0.7, 0.06 + fres * 0.9), uMirrorOn));
        col += vec3(1.0, 0.95, 0.82) * pow(max(dot(r, uSun), 0.0), 220.0) * 2.2 * river.a;

        // Foam laps at the banks, gathers around rocks and runs in streaks down the middle.
        float bubbles = 1.0 - mix(lace(p1), lace(p2), k) * 1.5;
        float lap = sin(uT * 1.3 + texture2D(uTile, p * 0.013).r * 14.0) * 0.05;
        float much = max(0.82 * (1.0 - smoothstep(-0.02, 0.32, depth + lap)), river.b * (0.78 + lap * 3.0));
        vec2 along = normalize(river.xy + 1e-4) * 0.9;
        float streak = (texture2D(uTile, p1 * 0.05).b + texture2D(uTile, (p1 + along) * 0.05).b + texture2D(uTile, (p1 - along) * 0.05).b) / 3.0;
        much = max(much, smoothstep(0.60, 0.80, streak) * 0.62 * smoothstep(0.7, 2.0, length(river.xy)) * (1.0 - k * 0.6));
        float foam = smoothstep(1.0 - much, 1.22 - much, bubbles + 0.12);
        col = mix(col, vec3(0.93, 0.99, 1.0) * (0.66 + 0.34 * river.a), foam * 0.93);
        float clear = mix(0.42, 0.95, deep);
        gl_FragColor = vec4(col, max(max(clear, fres), foam * 0.93) * smoothstep(-0.12, 0.03, depth + lap * 0.5));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`}),h=new o(new m(e.world.halfX*2,e.world.halfZ*2).rotateX(-Math.PI/2),f);return h.position.y=2,h.renderOrder=1,h.userData.own=[d.uRiver.value],{mesh:h,stream:u,reflect:e=>void Object.assign(d,e.uniforms),tick:e=>d.uT.value=e}}var P=1600,F=7,I={dust:0,drop:1,foam:2,glow:3,sheet:4},L=class{limit;mesh;list=[];lamps={at:Array.from({length:6},()=>new e),tints:Array.from({length:6},()=>new v)};pos=new s(new Float32Array(P*4),4);col=new s(new Float32Array(P*4),4);more=new s(new Float32Array(P*4),4);vel=new s(new Float32Array(P*3),3);geo=new _;colours=new Map;constructor(e,t,r){this.limit=e;let i=new m(1,1);this.geo.index=i.index,this.geo.setAttribute(`position`,i.attributes.position);for(let[e,t]of[[`iPos`,this.pos],[`iCol`,this.col],[`iMore`,this.more],[`iVel`,this.vel]])t.setUsage(n),this.geo.setAttribute(e,t);this.mesh=new o(this.geo,new g({transparent:!0,depthWrite:!1,side:2,uniforms:{uTile:{value:S()},uGround:{value:t},uSun:{value:x}},vertexShader:`
        attribute vec4 iPos, iCol, iMore; attribute vec3 iVel; uniform vec3 uSun;
        varying vec2 vU; varying vec4 vC, vM; varying vec3 vP; varying vec2 vS; varying float vSize;
        void main(){
          vU = position.xy * 2.0; vC = iCol; vM = iMore; vSize = iPos.w;
          float a = iMore.y * 6.283; mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
          vec4 m;
          if (iMore.x > 1.5 && iMore.x < 2.5) {
            vec2 q = turn * position.xy * iPos.w;
            m = viewMatrix * vec4(iPos.xyz + vec3(q.x, 0.0, q.y), 1.0);
          } else {
            m = viewMatrix * vec4(iPos.xyz, 1.0);
            vec2 q = position.xy * iPos.w;
            if (iMore.x > 0.5 && iMore.x < 1.5) {
              vec2 d = (viewMatrix * vec4(iVel, 0.0)).xy; float l = length(d);
              d = l > 0.01 ? d / l : vec2(0.0, 1.0);
              // Drops near the camera stay small on the screen.
              q *= clamp(-m.z / 11.0, 0.12, 1.0);
              q = d * q.y * (1.0 + min(l * 0.3, 3.0)) + vec2(d.y, -d.x) * q.x * 0.7;
            } else if (iMore.x > 3.5) {
              vec2 d = (viewMatrix * vec4(iVel, 0.0)).xy; float l = length(d);
              d = l > 0.01 ? d / l : vec2(0.0, 1.0);
              q = d * q.y * (1.0 + min(l * 0.1, 1.1)) + vec2(d.y, -d.x) * q.x;
              vC.a *= smoothstep(1.0, 6.0, -m.z);
            }
            m.xy += q;
            // Clouds close to the camera would hide the road.
            if (iMore.x < 0.5) vC.a *= smoothstep(2.0, 17.0, -m.z);
          }
          vS = normalize((viewMatrix * vec4(uSun, 0.0)).xy + 1e-4);
          vP = (vec4(m.xyz - viewMatrix[3].xyz, 0.0) * viewMatrix).xyz;
          gl_Position = projectionMatrix * m;
        }`,fragmentShader:`
        varying vec2 vU; varying vec4 vC, vM; varying vec3 vP; varying vec2 vS; varying float vSize; uniform sampler2D uTile;
        ${A(r)}
        void main(){
          float d = length(vU), a; vec3 c = vC.rgb;
          if (vM.x < 0.5) {
            // Lumps are worn away as the cloud gets older, and its sunny side is brighter.
            vec2 o = vec2(vM.y * 7.1, vM.y * 3.7);
            float n = texture2D(uTile, vU * 0.045 + o).r * 0.65 + texture2D(uTile, vU * 0.13 + o + vM.w * 0.03).r * 0.35;
            float body = (1.0 - d * d) + (n - 0.5) * 1.5;
            a = smoothstep(0.05 + vM.w * 0.25, 0.75 + vM.w * 0.25, body) * smoothstep(1.0, 0.75, d);
            float lit = dot(vU, vS) * 0.55 + (n - 0.5) * 1.1 + 0.55;
            c *= mix(0.70, 1.14, smoothstep(0.0, 1.0, lit)) * mix(0.78, 1.0, vM.z);
            a *= smoothstep(-0.05, 0.25 + vSize * 0.22, vP.y - groundAt(vP.xz));
          } else if (vM.x < 1.5) {
            a = smoothstep(1.0, 0.55, d);
            c *= (0.82 + 0.3 * smoothstep(-0.6, 0.6, dot(vU, vS))) * mix(0.7, 1.0, vM.z);
          } else if (vM.x < 2.5) {
            if (groundAt(vP.xz) > ${2 .toFixed(2)}) discard;
            float n = texture2D(uTile, vP.xz * 0.075 + vM.y).g * 0.55 + texture2D(uTile, vP.xz * 0.15 + vM.y).g * 0.45;
            a = smoothstep(0.0, 0.25, 1.0 - d * d - n * (0.8 + vM.w * 1.6));
            c *= mix(0.7, 1.0, vM.z);
          } else if (vM.x > 3.5) {
            // Threads run along the way that the water flies. It starts as a closed film, and ends as drops.
            vec2 o = vec2(vM.y * 5.3, vM.y * 9.1);
            float web = texture2D(uTile, vec2(vU.x * 0.21, vU.y * 0.06) + o).r * 0.6 + texture2D(uTile, vec2(vU.x * 0.5, vU.y * 0.17) + o * 1.7).r * 0.4;
            float drops = texture2D(uTile, vU * 0.42 + o.yx).r;
            float body = (1.0 - d * d) * 0.62 + mix(web, drops, vM.w * 0.8) - 0.42 - vM.w * 0.34;
            a = smoothstep(0.0, 0.14, body) * smoothstep(1.0, 0.7, d);
            // Thin water lets the land through, and its rims and threads catch the sun.
            float rim = smoothstep(0.0, 0.05, body) * (1.0 - smoothstep(0.05, 0.22, body));
            c *= mix(0.62, 1.0, vM.z) * mix(0.72, 1.3, rim);
            a *= mix(0.42, 1.0, rim) * smoothstep(-0.02, 0.12, vP.y - groundAt(vP.xz));
          } else a = smoothstep(1.0, 0.25, d);
          a *= vC.a;
          if (a < 0.01) discard;
          gl_FragColor = vec4(c, a);
          #include <colorspace_fragment>
        }`})),this.mesh.frustumCulled=!1,this.mesh.renderOrder=3}emit(e,t,n){if(this.list.length>=this.limit){let[e,t]=[0,this.list[0].t];for(let n=1;n<this.list.length;n++){let{t:r}=this.list[n];r>t&&([e,t]=[n,r])}this.list[e]=this.list[this.list.length-1],this.list.pop()}let r=()=>(Math.random()-.5)*2*(n.spread??1),i=this.colours.get(n.colour);i||this.colours.set(n.colour,i=new l(n.colour));let a=n.kind===`foam`;this.list.push({p:new v(e.x+r()*.2,e.y+(a?0:Math.random()*.15),e.z+r()*.2),v:new v(t.x+r(),a?0:t.y+r()*.5,t.z+r()),age:0,life:(n.life??1)*(.7+Math.random()*.6),size:n.size*(.7+Math.random()*.6),grow:n.grow??1.5,alpha:n.alpha??.5,gravity:n.gravity??0,colour:i,kind:I[n.kind??`dust`],seed:Math.random(),sun:n.sun??1,far:0,t:0})}burst(e,t,n,r,i){for(let a=0;a<t;a++){let t=Math.random()*Math.PI*2,a=n*(.4+Math.random()*.8);this.emit(e,{x:Math.cos(t)*a,y:r*(.3+Math.random()),z:Math.sin(t)*a},i)}}glow(e){let{lamps:t}=this,n=new Map;for(let e of this.list){if(e.kind!==I.glow)continue;let{p:t,colour:r}=e,i=(e.size*(1+e.grow*e.t))**2*e.alpha*(1-e.t),a=`${Math.round(t.x/F)},${Math.round(t.y/F)},${Math.round(t.z/F)}`,o=n.get(a);o||n.set(a,o={x:0,y:0,z:0,r:0,g:0,b:0,much:0}),o.x+=t.x*i,o.y+=t.y*i,o.z+=t.z*i,o.r+=r.r*i,o.g+=r.g*i,o.b+=r.b*i,o.much+=i}let r=[...n.values()].filter(e=>e.much>.05).map(t=>({o:t,near:t.much/(400+(t.x/t.much-e.x)**2+(t.z/t.much-e.z)**2)})).sort((e,t)=>t.near-e.near);for(let e=0;e<6;e++){let n=r[e]?.o;n?(t.at[e].set(n.x/n.much,n.y/n.much,n.z/n.much,Math.min(26,.9*n.much**.55)),t.tints[e].set(n.r/n.much,n.g/n.much,n.b/n.much)):t.at[e].w=0}}tick(e,t){let n=t.position;this.list=this.list.filter(t=>(t.age+=e)<t.life);for(let t of this.list)t.t=t.age/t.life,t.v.y-=t.gravity*e,t.v.multiplyScalar(1-Math.min(1,e*(t.gravity?.4:1.8))),t.p.addScaledVector(t.v,e),t.far=t.p.distanceToSquared(n)+(t.kind===2?1e7:0);C.fire&&this.glow(n),this.list.sort((e,t)=>t.far-e.far),this.list.forEach((e,t)=>{let{t:n}=e;this.pos.setXYZW(t,e.p.x,e.p.y,e.p.z,e.size*(1+e.grow*(e.kind===0?Math.sqrt(n):n))),this.col.setXYZW(t,e.colour.r,e.colour.g,e.colour.b,e.alpha*Math.min(1,n*8)*(e.kind===1||e.kind===4?Math.min(1,(1-n)*3):1-n)),this.more.setXYZW(t,e.kind,e.seed,e.sun,n),this.vel.setXYZ(t,e.v.x,e.v.y,e.v.z)}),this.geo.instanceCount=this.list.length,this.pos.needsUpdate=this.col.needsUpdate=this.more.needsUpdate=this.vel.needsUpdate=!0}},R=`modulepreload`,z=function(e,t){return new URL(e,t).href},B={},V={},H=function(e){return e.pathname.endsWith(`.css`)},U=function(e,t,n){if(t in e)return e[t];let r=n();if(!r){e[t]=void 0;return}let i=r.then(()=>{e[t]=void 0},n=>{throw delete e[t],n});return e[t]=i,i},W=function(e,t,n){let r=Promise.resolve();if(t&&t.length>0){let e,i=document.querySelector(`meta[property=csp-nonce]`),a=i?.nonce||i?.getAttribute(`nonce`);r=function(e){return Promise.all(e.map(e=>Promise.resolve(e).then(e=>({status:`fulfilled`,value:e}),e=>({status:`rejected`,reason:e}))))}(t.map(t=>{var r;t=z(t,n);let i=(r=t,import.meta.resolve?new URL(import.meta.resolve(r)):new URL(r,import.meta.url)),o=H(i);return U(B,i.href,()=>{if(e===void 0){e={all:new Set,styles:new Set};let t=document.getElementsByTagName(`link`);for(let n=t.length-1;n>=0;n--){let r=t[n];e.all.add(r.href),r.rel===`stylesheet`&&e.styles.add(r.href)}}let t=o?e.styles:e.all,n=o?V[i.href]:void 0;if(!n&&t.has(i.href))return;let r=document.createElement(`link`);if(r.rel=o?`stylesheet`:R,o||(r.as=`script`),r.crossOrigin=``,r.href=i.href,a&&r.setAttribute(`nonce`,a),n&&delete V[i.href],n?.isConnected?n.replaceWith(r):document.head.appendChild(r),o)return new Promise((e,t)=>{let n=a=>{r.removeEventListener(`load`,n),r.removeEventListener(`error`,n),a.type===`error`?(V[i.href]=r,t(Error(`Unable to preload CSS for ${i}`))):e(a)};r.addEventListener(`load`,n),r.addEventListener(`error`,n)})})}).filter(e=>e!==void 0))}function i(e){let t=new Event(`vite:preloadError`,{cancelable:!0});if(t.payload=e,window.dispatchEvent(t),!t.defaultPrevented)throw e}return r.then(t=>{for(let e of t||[])e.status===`rejected`&&i(e.reason);return e().catch(i)})};export{k as a,w as c,A as i,D as l,L as n,E as o,N as r,T as s,W as t,O as u};