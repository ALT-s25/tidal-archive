// Tidal Archive. A small orthographic planet renderer in a single WebGL 2 pass.
// Lengths are in planet radii. The eye looks down -Z, +Y points up.
// The shader works in display-referred RGB so the palettes are easy to tune.
const Space = (() => {
  'use strict';
  const vertex = `#version 300 es
  void main() {
    vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(p * 2. - 1., 0., 1.);
  }`;

  const fragment = `#version 300 es
  precision highp float;
  precision highp sampler2D;
  out vec4 pixel;
  uniform vec2 size, center, pointer;
  uniform float radius, t, spin, latitude, tilt, phase, transit;
  uniform int world;
  uniform bool preview;
  uniform sampler2D relief, faults, dust, clouds, bands;

  const float PI = 3.14159265;
  const float TAU = 6.28318531;
  float sat(float x) { return clamp(x, 0., 1.); }
  float sq(float x) { return x*x; }
  float hash(vec2 p) {
    vec3 q = fract(p.xyx * .1031);
    q += dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float noise(vec2 p) {
    vec2 i=floor(p), u=fract(p);
    u=u*u*(3.-2.*u);
    return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),
               mix(hash(i+vec2(0,1)),hash(i+1.),u.x),u.y);
  }
  vec2 rotate(vec2 p,float a) {
    float c=cos(a),s=sin(a);
    return mat2(c,s,-s,c)*p;
  }
  vec2 lonLat(vec3 n) {
    return vec2(.5+atan(n.x,n.z)/TAU,.5-asin(clamp(n.y,-1.,1.))/PI);
  }
  vec3 local(vec3 n) {
    n.xy=rotate(n.xy,-tilt);
    n.yz=rotate(n.yz,-latitude);
    return n;
  }
  vec3 tint() {
    if(world==0) return vec3(.13,.63,1.);
    if(world==1) return vec3(1.,.255,.063);
    if(world==2) return vec3(.13,.96,.85);
    if(world==3) return vec3(1.,.741,.42);
    return vec3(.486,.326,1.);
  }
  vec3 sunDirection() {
    float angle = world==1 ? .31 : world==2 ? .65 : world==3 ? .78 : .67;
    float z = world==0 ? .35 : world==1 ? -.27 : world==2 ? -.18 : world==3 ? .43 : -.43;
    return normalize(vec3(-cos(angle),sin(angle),mix(z,-.92,phase)));
  }

  // The sky has three independent parallax scales. Leave the dust field low
  // frequency and compute star cores at physical pixel resolution.
  vec3 stars(vec2 p, float density, float seed) {
    vec2 q=p*density+seed;
    vec2 id=floor(q);
    float r=hash(id);
    vec2 off=vec2(hash(id+23.),hash(id-11.));
    vec2 v=(fract(q)-.16-.68*off)*size.y/density;
    float intensity=pow(r,6.);
    float sigma=(.31+.79*intensity)*clamp(size.y/1060.,.82,1.45);
    float d=length(v)/sigma;
    float core=exp(-d*d*1.28)+.19*exp(-d*.51);
    if(r>.985) {
      core+=.25*exp(-abs(v.x)-abs(v.y)*.19);
      core+=.25*exp(-abs(v.y)-abs(v.x)*.19);
    }
    float twinkle=.86+.14*sin(t*(.4+off.x)+r*182.);
    vec3 color=mix(vec3(.52,.78,1.),vec3(1.,.827,.65),off.y);
    return color*twinkle*(.045+intensity)*core;
  }
  vec3 deepSpace(vec2 screen, vec2 p, vec3 hue) {
    vec2 uv=(screen-.5)*.94+.5;
    uv.x+=(pointer.x*.007+sin(spin)*.005);
    uv.y-=pointer.y*.009;
    float nebula=texture(dust,vec2(uv.x,1.-uv.y)).r;
    float mist=texture(dust,vec2(.97-uv.y*.76,.99-uv.x*.81)).r;
    vec3 base=vec3(.009,.016,.032);
    base+=mix(hue,vec3(.31,.42,.59),.45)*nebula*.44;
    base+=vec3(.15,.13,.23)*mist*.23;
    base+=vec3(.97,.73,.55)*pow(nebula,2.6)*.37;
    vec2 st=(screen-.5)*vec2(size.x/size.y,1.);
    base+=stars(st+pointer*.005,99.,21.)*.35;
    base+=stars(st+pointer*.011,39.,73.)*.6;
    base+=stars(st+pointer*.018,13.,49.)*.83;
    return base;
  }

  // Optical depth of an inclined equatorial annulus, including narrow gaps.
  float opticalDepth(float d) {
    if(world==3) {
      float fw=clamp(radius/510.,.0,1.);
      float wave=.64+.15*fw*sin(264.*d)+.088*fw*fw*cos(573.*d)+.1*sin(91.*d);
      float broad=smoothstep(1.20,1.57,d)*(1.-smoothstep(1.87,1.91,d));
      float belt=smoothstep(1.97,1.98,d)*(1.-smoothstep(2.27,2.32,d));
      float gap=smoothstep(.002,.012,abs(d-2.163));
      float inner=exp(-sq((d-1.39)*8.))*.28;
      float thread=exp(-abs(d-2.415)*280.);
      return sat((broad+.72*belt)*wave*gap+inner+thread*.6);
    }
    float sharp=min(210.,radius*.46);
    float arc=.27*exp(-sq((d-1.404)*sharp))+.16*exp(-sq((d-1.435)*sharp));
    arc+=.09*exp(-sq((d-1.48)*17.))*(1.+.3*sin(166.*d));
    return world==0 ? arc : 0.;
  }
  float ringAngle() {
    return world==0 ? .27 : clamp(.33-latitude*.54,-.78,.88);
  }
  vec3 rings(vec3 bg,vec2 p,vec3 sun,float z) {
    if(world!=0 && world!=3) return bg;
    float a=ringAngle();
    vec2 q=rotate(p,-tilt);
    float depth=-q.y*cos(a)/max(.025,abs(sin(a)))*sign(a);
    if(depth<z) return bg;
    vec3 pos=vec3(p,depth);
    float d=length(pos);
    if(d>2.44 || d<1.19) return bg;
    float alpha=opticalDepth(d);
    // Offset the shadow test towards the star, along its actual ray.
    float k=max(0.,-dot(pos,sun));
    float shadow=smoothstep(.93,1.03,length(pos+sun*k));
    float dustBits=hash(floor(gl_FragCoord.xy));
    vec3 col=mix(vec3(.68,.76,.85),vec3(1.,.79,.57),.5+.4*sin(31.*d));
    if(world==0) col=mix(vec3(.57,.78,.95),vec3(.98,.86,.71),sat(-p.x));
    col*=mix(.25,1.15,shadow)*(.89+.23*dustBits);
    if(world==0) {
      alpha*=.68;
      alpha+=pow(dustBits,28.)*.44*exp(-abs(d-1.42)*22.);
    }
    return mix(bg,col,min(.95,alpha));
  }
  float ringShadow(vec3 pos,vec3 sun){
    if(world!=3) return 0.;
    vec2 n=rotate(vec2(0,1),tilt);
    vec3 plane=vec3(n*cos(ringAngle()),sin(ringAngle()));
    float dst=-dot(pos,plane)/(dot(sun,plane)+.0001);
    return dst>0. ? opticalDepth(length(pos+sun*dst))*.58 : 0.;
  }

  // Height gradients in the tangent plane of the screen-facing hemisphere.
  float slopeLight(float h,vec3 n,vec3 light,float amount) {
    vec2 grad=vec2(dFdx(h),dFdy(h))*radius;
    vec3 b=normalize(n-vec3(grad,0.)*amount);
    return dot(b,light);
  }
  vec3 aurora(vec2 uv,float lat,float night) {
    float lon=uv.x*TAU;
    float curve=.94+.105*sin(lon*3.+.3*t)+.06*sin(lon*8.+.14*t);
    curve+=.035*sin(lon*16.-.37*t)+.021*sin(lon*25.+.15*t);
    float d=abs(lat)-curve;
    float rays=noise(vec2(uv.x*1160.,t*.75));
    float curtain=exp(-abs(d)*28.)*(.36+.8*rays);
    float veil=exp(-abs(d-.074)*13.)*(.2+.34*rays);
    return (curtain*vec3(.05,1.,.59)+veil*vec3(.31,.29,.95))*night;
  }
  vec3 ground(vec3 n, vec3 sun, vec3 hue, float lod) {
    vec3 body=local(n);
    vec2 uv=lonLat(body);
    uv.x+=spin/TAU;
    float h=textureLod(relief,uv,lod).r;
    float details=textureLod(relief,uv*vec2(4.,3.),lod+1.).r;
    float line=textureLod(faults,uv,lod).r;
    float ndl=dot(sun,n);
    float lit=smoothstep(-.15,.21,ndl);
    float night=1.-smoothstep(-.36,.22,ndl);
    float bump=slopeLight(h,n,sun,.023);
    float lambert=pow(max(.002,ndl),.52);
    float edge=pow(1.-n.z,3.);
    vec3 col;
    if(world==0) {
      // Lagoons grading from sapphire to shallow turquoise, white reef edges.
      float land=smoothstep(.591,.607,h);
      float shallows=smoothstep(.38,.597,h);
      vec3 ocean=mix(vec3(.012,.106,.279),vec3(.017,.331,.552),smoothstep(.2,.5,h));
      ocean=mix(ocean,vec3(.12,.886,.824),pow(shallows,3.3));
      ocean+=exp(-abs(h-.593)*140.)*vec3(.47,.18,.12);
      vec3 rock=mix(vec3(.55,.52,.306),vec3(.073,.255,.19),smoothstep(.587,.65,h));
      rock=mix(rock,vec3(.48,.416,.27),smoothstep(.64,.84,h));
      rock=mix(rock,vec3(.88,.94,.97),smoothstep(.785,.91,h));
      rock*=clamp(.82+bump*.77,.34,1.68);
      col=mix(ocean,rock,land);
      col*=.096+lambert*1.13;
      vec3 halfDir=normalize(sun+vec3(0,0,1));
      float glint=pow(max(0.,dot(n,halfDir)),77.);
      col+=vec3(1.1,.893,.685)*glint*(.25+.66*details)*(1.-land);
      float lights=textureLod(faults,uv*vec2(3.,4.),lod+.15).r;
      float coast=exp(-abs(h-.625)*45.);
      float city=pow(sat(lights*1.1),2.)*coast*night;
      col+=vec3(1.,.53,.18)*city*(.58+details);
    } else if(world==1) {
      float crust=sat(.56+bump*.47);
      float fire=sat(line*1.35);
      float hot=textureLod(faults,uv,lod+3.).r;
      float glow=textureLod(faults,uv,lod+5.).r;
      col=mix(vec3(.055,.036,.038),vec3(.41,.29,.223),lambert)*crust*(.47+.9*h);
      col+=vec3(1.,.212,.02)*(.58*fire+.75*hot+.58*glow);
      col+=vec3(.91,.74,.25)*pow(fire,4.)*(.67+.23*sin(t*.93+glow*14.));
      col+=vec3(.42,.168,.11)*smoothstep(.63,.81,h)*lambert;
    } else if(world==2) {
      float ice=smoothstep(.352,.52,h+abs(body.y)*.18);
      col=mix(vec3(.035,.235,.35),vec3(.78,.93,.99),ice);
      col=mix(col,vec3(.51,.84,1.),line*.79);
      col*=vec3(.093,.163,.264)+lambert*vec3(.85,.99,1.)*(.78+.47*bump);
      col+=vec3(.066,.42,.49)*line*night;
    } else if(world==3) {
      uv.x+=t*.00064*sin(uv.y*34.);
      col=textureLod(bands,uv,lod).rgb;
      col=pow(col,vec3(1.14))*(vec3(.081,.074,.089)+1.19*lambert);
      col*=1.-ringShadow(n,sun);
    } else {
      float filaments=textureLod(faults,uv.yx*vec2(2.,2.),lod+.3).r;
      float tide=smoothstep(.2,.6,h);
      col=mix(vec3(.023,.026,.145),vec3(.24,.127,.46),tide)*(.42+lambert);
      float shore=exp(-abs(h-.507)*53.);
      float living=(.16+.94*filaments+.3*sin(18.*h+t))*shore;
      col+=vec3(.044,.86,1.31)*living*(.6+.49*night);
      col+=vec3(.533,.164,1.)*(pow(line,1.6)+.29*textureLod(faults,uv,lod+3.).r);
    }

    if(world!=3) {
      vec2 air=uv+vec2(t*.00031,.0013*sin(t*.15+uv.x*TAU));
      if(world==4) air.x+=.36;
      float vapor=textureLod(clouds,air,lod).r;
      vapor*=.78+.42*details;
      float shadow=textureLod(clouds,air+vec2(-.0016,-.0025),lod+.6).r;
      float billow=slopeLight(vapor,n,sun,.0031);
      float strength=world==0?.98:world==1?.19:world==2?.65:.48;
      col*=1.-shadow*lit*.52*strength;
      vec3 top=mix(vec3(.028,.068,.122),vec3(1.,.996,.974),lambert);
      top*=.87+.34*billow;
      if(world==1) top=top*vec3(.8,.47,.31)+vec3(.12,.032,.016);
      if(world==4) top*=vec3(.74,.59,1.);
      col=mix(col,top,sat(vapor*1.21)*strength);
      if(world==2 || world==0) {
        float polar=world==2?.64+.36*night:night;
        col+=aurora(uv,asin(body.y),polar)*(world==2?1.26:.25+phase*.84);
      }
    }
    float forward=pow(sat(dot(n.xy,normalize(sun.xy))),5.);
    col+=hue*(edge*(.23+.62*lit)+.42*forward*pow(1.-n.z,1.62));
    col+=hue*exp(-abs(ndl)*8.)*(world==1?.32:.12);
    col+=pow(1.-n.z,12.)*(.3+.8*forward)*vec3(.64,.81,1.);
    return col;
  }

  vec3 moon(vec3 bg,vec2 p,vec2 where,float r,vec3 sun,vec3 hue) {
    vec2 q=(p-where)/r;
    float d=length(q);
    if(d>1.03) return bg;
    vec3 n=vec3(q,sqrt(max(0.,1.-d*d)));
    float h=textureLod(relief,lonLat(n)*vec2(1.,.73)+.17,2.).r;
    float dlight=max(0.,dot(n,sun));
    vec3 color=(.58+h)*mix(vec3(.025,.026,.046),vec3(.71,.684,.616),sqrt(dlight));
    color+=hue*pow(d,7.)*.081;
    return mix(bg,color,1.-smoothstep(1.-1./(radius*r),1.,d));
  }
  vec3 bloom(vec2 p,vec3 sun,vec3 hue) {
    vec2 q=p-normalize(sun.xy)*1.007;
    float r=length(q);
    float glow=.016/(r+.012)+.5*exp(-r*12.)+.13*exp(-r*2.);
    float core=2.2*exp(-r*67.);
    float streak=.37*exp(-abs(q.y)*610.-abs(q.x)*5.);
    streak+=.17*exp(-abs(q.y)*90.-abs(q.x)*7.);
    float diffraction=pow(.5+.5*cos(atan(q.y,q.x)*8.),42.)*.33*exp(-r*14.);
    return (mix(hue,vec3(1.),.23)*glow+vec3(1.,.912,.73)*(core+diffraction)+hue*streak)
           * (1.-phase*.88);
  }

  // Radial acceleration streaks in polar space, only during a jump.
  vec3 jumpTrails(vec2 p) {
    float r=length(p);
    float a=atan(p.y,p.x)*112.;
    float sector=floor(a);
    float offset=hash(vec2(sector,3.));
    float path=fract(log(max(.01,r))*.6-t*1.8+offset);
    float wire=1.-smoothstep(.001,.09,abs(fract(a)-.5));
    float sparkle=pow(hash(vec2(sector,7.)),4.)*pow(path,5.);
    return mix(tint(),vec3(1.),offset)*sparkle*wire*smoothstep(.1,.75,r);
  }
  void main() {
    vec2 screen=gl_FragCoord.xy/size;
    vec2 p=(gl_FragCoord.xy-center)/radius;
    float d=length(p);
    vec3 hue=tint(),sun=sunDirection();
    vec3 col=preview?vec3(0):deepSpace(screen,p,hue);
    float luminance=pow(max(0.,dot(normalize(p+.0001),normalize(sun.xy))),1.85);
    if(!preview){
      float drift=t*.009;
      if(world!=3) col=moon(col,p,(world==2?vec2(-1.02,.81):vec2(1.087,.733))+vec2(.088*sin(drift),.11*cos(drift)),
                            world==4?.064:.105,sun,hue);
      if(world==1||world==4) col=moon(col,p,(world==4?vec2(1.,-.74):vec2(-1.21,-.52)),.163,sun,hue);
    }
    float outer=max(0.,d-1.);
    float haze=.45*exp(-outer*33.)+.137*exp(-outer*4.8);
    col+=hue*(.14+1.27*luminance)*(haze+.25*exp(-outer*175.));
    float z=-12.;
    if(d<1.002){
      vec3 n=vec3(p,sqrt(max(0.,1.-d*d)));
      z=n.z;
      float lod=clamp(log2(650./radius)+.35*log2(1./max(n.z,.06))-.28,0.,4.5);
      vec3 surface=ground(n,sun,hue,lod);
      col=mix(col,surface,1.-smoothstep(1.-.9/radius,1.+.4/radius,d));
    }
    col=rings(col,p,sun,z);
    if(!preview) {
      col+=bloom(p,sun,hue)*(world==1?1.:.73);
      float vignette=smoothstep(.07,.78,length(screen-.5));
      col*=1.-.32*vignette;
      col+=(hash(gl_FragCoord.xy)-.5)*.014;
      col*=1.-transit;
      if(transit>.01) col+=jumpTrails(p)*transit;
    }
    // A soft shoulder keeps white clouds, lava and the stellar limb luminous.
    col=mix(col,1.-.19*exp(-(col-.81)/.19),step(.81,col));
    pixel=vec4(col,1.);
  }`;

  const assets = {
    relief: 'assets/relief.webp',
    dust: 'assets/dust.webp',
    faults: 'assets/faults.webp',
    clouds: 'assets/clouds.webp',
    bands: 'assets/bands.webp',
  };

  async function create(canvas) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL 2 unavailable');

    function compile(type, src) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(shader));
      }
      return shader;
    }

    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program));
    }
    gl.useProgram(program);
    const uniforms = {};
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const name = gl.getActiveUniform(program, i).name;
      uniforms[name] = gl.getUniformLocation(program, name);
    }

    await Promise.all(
      Object.entries(assets).map(async ([name, url], i) => {
        const image = new Image();
        image.src = url;
        await image.decode();
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        const rgb = name === 'bands';
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          rgb ? gl.RGBA : gl.R8,
          rgb ? gl.RGBA : gl.RED,
          gl.UNSIGNED_BYTE,
          image,
        );
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.uniform1i(uniforms[name], i);
      }),
    );

    function draw(state) {
      const { width, height } = canvas;
      gl.viewport(0, 0, width, height);
      gl.uniform2f(uniforms.size, width, height);
      gl.uniform2f(uniforms.center, state.x * width, (1 - state.y) * height);
      gl.uniform2f(uniforms.pointer, state.mx || 0, state.my || 0);
      gl.uniform1i(uniforms.world, state.world);
      gl.uniform1i(uniforms.preview, state.preview ? 1 : 0);
      for (const key of ['t', 'radius', 'spin', 'latitude', 'tilt', 'phase', 'transit']) {
        gl.uniform1f(uniforms[key], state[key] || 0);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    return { draw, maxSize: Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), 4096) };
  }
  return { create };
})();
