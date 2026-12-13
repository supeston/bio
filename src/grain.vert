#version 300 es
precision highp float;

uniform float uTime;
uniform float uCoverPhase;
uniform float uSize;
uniform vec2 uViewScale;
uniform float uEntrance;
uniform vec2 uImpactVel;
uniform float uRadius;
uniform vec4 uBands;
uniform float uPulse;
uniform float uGestures[7];
uniform vec3 uStage;
uniform sampler2D uCover;
uniform sampler2D uTexOut;
uniform sampler2D uTexIn;
uniform highp usampler2DArray uTargets;
uniform vec4 uMorph;
uniform vec4 uFilm;
uniform vec2 uBend;
uniform vec4 uPrint;
uniform vec4 uSlideOut;
uniform vec4 uSlideIn;
uniform bool uSliding;
uniform vec3 uTilt;
uniform vec3 uTouch;
out vec4 vInk;

const float tau = 6.2831853;

vec4 random4(uint index) {
  uvec4 x = index * 22695477u + uvec4(1, 8327, 63463, 4253);
  x = ((x >> 16u) ^ x) * 0x7feb352du;
  x = ((x >> 15u) ^ x) * 0x846ca68bu;
  return vec4((x >> 16u) ^ x) / 4294967296.;
}

mat2 turn(float a) {
  return mat2(cos(a),sin(a),-sin(a),cos(a));
}


float luma(vec3 rgb) {
  return dot(rgb, vec3(.2126,.7152,.0722));
}

void freeFlow(out vec3 pos, out vec4 paint, out float size, vec4 r, vec4 k) {
  float s = 2.*r.y-1.;
  float layer = step(.74, k.z);
  s += layer * .27;
  float t = uTime;
  float a = r.x*tau + t*(.08+.019*s);
  float q = a + .55*s;
  float fold = sin(.22*t);
  float wave = sin(3.*q + fold*.46)*.036 + .016*cos(5.*q - s*3.);
  float twist = 2.*a + .51 + .24*fold + .53*sin(2.*q) + 1.05*s;
  float width = (.164 + .067*cos(a - .53) + wave)*s;
  float turbulence = sin(q*4.+s*17.+t*.23)+.4*cos(a*6.-s*33.)+.25*sin(a*11.+s*71.);
  float grain = pow(r.w,7.)*(.013+.012*cos(3.*a+3.*s)) + .00045 + pow(k.w,47.)*.084;
  float cloud = grain * sqrt(-2.*log(max(k.x,.00001)));
  float radius = .205+.045*cos(2.*a-.79)+.029*cos(3.*a+.2+.53*sin(.13*t))+width*cos(twist)+.002*turbulence;
  float depth = width*sin(twist) + .09*cos(2.*a+s) + .007*sin(q*3.+s*28.);
  vec2 p = vec2(cos(a),sin(a))*radius;
  p.y *= 1.13;
  p.x += .05*p.y;
  vec2 spray = vec2(cos(k.y*tau),sin(k.y*tau))*cloud;
  p += spray;
  pos = vec3(p,depth);
  // Rotate in three dimensions before perspective projection.
  pos.yz = turn(.28+uTilt.y)*pos.yz;
  pos.xz = turn(-.3+uTilt.x)*pos.xz;
  pos.xy = turn(-.91+uTilt.z)*pos.xy;
  pos.x += .23*pos.y;
  pos.y *= 1.-.30*smoothstep(.11,.64,abs(pos.y));
  pos.xy /= 1.-.38*pos.z;
  vec2 d = pos.xy-uTouch.xy;
  float wake = exp(-70.*dot(d,d))*uTouch.z;
  pos.xy += wake*vec2(d.y+d.x*.4,-d.x+d.y*.4);
  pos.xy += wake*grain*vec2(sin(r.z*tau),cos(r.z*tau));

  float light = .5+.5*sin(3.*a + 4.*s + .35*turbulence + t*.11);
  float glint = pow(light,5.)*(.2+.32*k.z);
  float rim = pow(.5+.5*sin(13.*s+a*4.),8.)*max(0.,cos(a));
  float ink = .016 + .018*r.z + glint*.65 + .38*smoothstep(.02,.345,depth) + .3*rim + wake*.12;
  size = (.0013+.0008*r.z*r.z) * (1.+.6*pos.z) + .0035*pow(k.w,650.);
  float opacity = (.43+.54*r.z)*(1.-grain*5.);
  // Thin out only the outer spray to leave space for the controls.
  float fade = smoothstep(.315,.42,abs(pos.y)) + smoothstep(.33,.43,-pos.x);
  paint = vec4(vec3(ink), opacity * max(0.,1.-fade) * (1.-smoothstep(.4,.495,abs(pos.x))));

  if (uEntrance < 1.) {
    // Symmetric variations about the incident velocity keep the plume's
    // mean launch velocity aligned with the droplet.
    vec4 jet = random4((uint(gl_VertexID) >> 7u) + 93041u);
    float age = uEntrance;
    vec2 normal = vec2(-uImpactVel.y, uImpactVel.x);
    float forward = .10 + 1.34*jet.z + .46*k.z;
    float fan = (jet.x-.5)*1.4 + (k.x-.5)*(.025+.45*jet.y);
    vec2 velocity = forward*uImpactVel + fan*sqrt(forward)*normal;
    float speed = max(.001,length(uImpactVel));
    float drag = 2.86*speed;
    vec2 plume = velocity*((1.-exp(-drag*age))/drag);
    // A short, shared kick and rebound in stage space, confined to the ink.
    float shock = sin(72.*age)*exp(-18.*age);
    plume += .017*shock*(uImpactVel/speed);
    plume += .024*smoothstep(.0,.16,age)*vec2(sin(36.*age+jet.y*tau),cos(29.*age+k.z*tau));

    // After free travel, a critically damped attraction takes over. Its
    // initial slope is zero, preserving the spray's incoming velocity.
    float pull = max(0.,age-(.15+.06*jet.w))*(13.+5.*k.x);
    float gather = 1.-(1.+pull)*exp(-pull)*(1.-smoothstep(.64,.84,age));
    vec2 noise = vec2(cos(k.y*tau),sin(k.y*tau))*sqrt(k.z);
    pos.xy = mix(plume,pos.xy,gather) + .56*gather*(1.-gather)*noise;
    paint = mix(vec4(.03,.03,.03,.35+.46*r.z),paint,gather);
    size = mix(.001+.0011*r.z*r.z,size,gather);
  }
}

// A progressive low-discrepancy sequence keeps the print evenly dusted at
// every particle budget. The color and displacement use the same coordinates.
vec2 paper(uint id) {
  return vec2(id*uvec2(0xc13fa9a9u,0x91e10da5u)) / 4294967296.;
}

void album(out vec3 pos, out vec4 paint, out float size, vec2 uv, vec4 r, vec4 k) {
  vec3 rgb = textureLod(uCover,uv,0.).rgb;
  float light = luma(rgb);
  float fine = luma(textureLod(uCover,uv,2.).rgb);
  float field = luma(textureLod(uCover,uv,4.8).rgb);
  float detail = abs(light-fine);
  float ridge = smoothstep(.012,.32,abs(fine-field)+.65*detail);
  vec2 p = (uv-.5)*vec2(1.,-1.);
  // Monotonic cover phase accelerates the existing drift smoothly on beats
  // without reversing phase when the envelope decays.
  float t = uCoverPhase;
  float beat = uPulse;
  float phase = tau*r.z;
  vec2 grain = vec2(cos(phase),sin(phase));
  float current = sin(p.y*13.+t)+.58*sin(p.x*19.-p.y*7.-t*1.3);
  float border = max(abs(p.x),abs(p.y)) + .22*abs(p.x*p.y);
  float edge = smoothstep(.31,.55,border + .029*current + .012*sin(34.*p.y+t));
  float loose = edge*edge*(.25+.75*k.y) + .36*step(.96,k.w);
  float vapor = pow(k.x,4.) * loose;
  float haze = (.0021 + .084*vapor) * (.3 + .7*r.w);
  float curl = 1.3*current + 3.*p.x + t*.52;
  vec2 flow = vec2(cos(curl),sin(curl));
  // Broad hills follow the long-scale light. Contrast cuts terraces into
  // these hills, while the fine highlights keep a thin, sharp crest.
  float z = .113*(field-.34)+.035*(fine-field)+.014*ridge;
  z += .046*(1.+.24*beat)*(.25-dot(p,p)) + (.007+.042*loose)*(r.w-.5);
  z += .006*uBands.y*sin(p.y*9.+t);
  pos = vec3(p*uStage.z*(1.+.009*sin(t*1.4)+.005*beat),z);
  pos.xy += flow*loose*(.019+.006*beat) + grain*haze;
  pos.yz = turn(.068*cos(.67*t)+uTilt.y*.86)*pos.yz;
  pos.xz = turn(.155*sin(.58*t)+uTilt.x*1.18)*pos.xz;
  pos.xy = turn(.018*sin(t*.63)+uTilt.z*.48)*pos.xy;
  pos.xy = uStage.xy + pos.xy/(1.-.42*pos.z);

  vec2 d = pos.xy-uTouch.xy;
  float wake = uTouch.z*exp(-110.*dot(d,d));
  pos.xy += wake*(vec2(d.y,-d.x)*.38 + grain*(.003+.009*k.x));
  float alpha = (.78+.21*k.z)*(1.-.85*edge)*(1.-.46*loose);
  rgb *= 1.+.14*(light-field)+.075*(k.w-.5);
  paint = vec4(rgb,alpha);
  size = (.00168+.00064*r.y)*(.9+uStage.z*.25)*(1.+.3*vapor);
}

void symbol(out vec3 pos, out vec4 paint, out float size, vec4 r, vec4 k) {
  ivec2 cell = min(ivec2(r.yx*256.),ivec2(255));
  vec3 acc = vec3(0.);
  vec2 ink = vec2(0.);
  float weight = 0.;
  for (int i=1;i<4;i++) {
    if (uMorph[i] <= .0) continue;
    uvec4 data = texelFetch(uTargets,ivec3(cell,i),0);
    acc += uMorph[i]*(vec3(data.xyz)/65535.-.5);
    ink += uMorph[i]*vec2(data.w & 255u, data.w >> 8u)/255.;
    weight += uMorph[i];
  }
  pos = acc/max(weight,.00001);
  ink /= max(weight,.00001);
  pos.z *= .5;
  float t = uTime;
  float halo = step(.952,k.w);
  float phase = tau*(r.z+k.w);
  pos.xy *= 1.+.011*sin(t*1.15)+.015*uPulse;
  pos.xy += vec2(cos(t*1.45+phase),sin(t*1.25+phase*1.17))*
    (mix(.0021,.0007,ink.y)+halo*(.008+.016*r.w));
  pos.yz = turn(uTilt.y*.58+.052*cos(t*.39))*pos.yz;
  pos.xz = turn(uTilt.x*.64+.085*sin(t*.47))*pos.xz;
  pos.xy = uStage.xy+turn(uTilt.z*.35+.018*sin(t*.31))*pos.xy/(1.-.42*pos.z);
  float shade = .012+.062*(1.-ink.x)+.055*smoothstep(.01,.14,pos.z)*(1.-ink.y*.68);
  paint = vec4(vec3(shade),(.46+.44*r.z)*(.72+.28*ink.y)*(1.-halo*.72));
  size = (.00112+.00056*r.z*r.z)*(1.+.45*pos.z)*(1.-.18*ink.y)+halo*.0006;
}

void sculpture(out vec3 pos, out vec4 paint, out float size, vec2 uv, vec4 r, vec4 k) {
  float total = dot(uMorph,vec4(1.));
  if (total < .9999) freeFlow(pos,paint,size,r,k);
  else {pos=vec3(0.);paint=vec4(0.);size=0.;}
  if (total <= .0001) return;
  float share = uMorph.x/total;
  vec3 point = vec3(0.);
  vec4 color = vec4(0.);
  float width = 0.;
  if (share < .9999) symbol(point,color,width,r,k);
  if (share > .0) {
    vec3 albumPoint;
    vec4 pigment;
    float diameter;
    album(albumPoint,pigment,diameter,uv,r,k);
    point = mix(point,albumPoint,share);
    color = mix(color,pigment,share);
    width = mix(width,diameter,share);
  }

  float delay = .22*k.z+.09*r.y;
  float arrive = smoothstep(delay,delay+.69,total);
  float dominant = max(max(uMorph.x,uMorph.y),max(uMorph.z,uMorph.w))/total;
  float arc = sin(3.14159*arrive)+min(1.,2.*(1.-dominant));
  pos = mix(pos,point,arrive);
  pos.xy += arc*vec2(cos(r.x*tau+uTime+k.y*3.),sin(r.x*tau+uTime+k.z*3.))*(.023+.032*k.x);
  paint = mix(paint,color,arrive);
  size = mix(size,width,arrive);
}

// Each row bends a different coordinate of the plate. Weights follow rapid
// retargeting continuously, without queuing the previous row's animation.
vec2 bend(vec2 p, float phase, vec4 k) {
  float radius = length(p);
  float line = p.y*16.+phase*4.;
  vec2 tangent = vec2(-p.y,p.x);
  vec2 offset = uGestures[0]*(turn(2.7*exp(-radius*4.))*p-p);
  offset += uGestures[1]*vec2(.115*sin(floor(p.y*65.)*13.+k.x*.5),.012*cos(line));
  offset += uGestures[2]*p*(.69*cos(phase*4.2+radius*6.));
  offset += uGestures[3]*vec2(.042*cos(line),.096*sin(p.x*12.-phase*5.+p.y*3.));
  offset += uGestures[4]*(turn(1.7*sin(8.*p.x+phase*3.)*(1.-radius))*p-p);
  offset += uGestures[5]*vec2(p.x*(cos(10.*p.y+phase*3.)-1.),.078*sin(19.*p.x+phase*5.));
  offset += uGestures[6]*(tangent*(k.y-.5)*2.+p*.53*sin(32.*radius-phase*6.));
  return offset;
}

void expose(inout vec3 pos, inout vec4 paint, inout float size, uint id, vec2 uv, vec4 r, vec4 k) {
  float work = uFilm.y;
  float level = uFilm.w;
  float delay = .17*k.z+.1*uv.y;
  float arrive = smoothstep(delay,delay+.73,uFilm.x);
  float flight = sin(3.14159*arrive);
  vec2 local = (uv-.5)*vec2(1.,-1.);
  float wind = sin(uv.y*13.+uTime*.78)+.58*sin(uv.x*22.-uv.y*8.-uTime*1.1);
  float drift = wind*.8+r.z*tau+uTime*.38;
  vec2 grain = vec2(cos(drift),sin(drift));

  if (work > .5) {
    float phase = uFilm.z;
    float roll = uBend.x;
    vec3 rgb = textureLod(uTexIn,uv,0.).rgb;
    if (phase < 1.) {
      vec3 previous = textureLod(uTexOut,uv,0.).rgb;
      float wipe = smoothstep(.08+.34*uv.y,.58+.34*uv.y,phase);
      rgb = mix(previous,rgb,wipe);
    }
    vec2 p = local*uPrint.zw;
    vec2 margin = (.5-abs(local))*uPrint.zw/max(uPrint.z,uPrint.w);
    float edge = min(margin.x,margin.y);
    float fray = 1.-smoothstep(-.008,.045,edge+.008*wind);
    float loose = fray*fray*(.2+.8*k.y*k.y);
    vec2 move = (grain+vec2(.62*wind,0.))*loose;
    float veil = max(flight,roll);
    float light = luma(rgb);
    rgb = vec3(.032+.16*light);
    float opacity = (.038+.29*fray+.84*veil)*pow(1.-light,1.25);
    p += move*(.008+.037*k.x*k.x);
    if (phase < .56) opacity = max(opacity,.82*(1.-light));
    if (veil > .001) p += veil*(bend(p,uBend.y,k)+grain*.018*k.z);
    pos.xy = mix(pos.xy,uPrint.xy+p,arrive);
    pos.xy += flight*vec2(.067*cos(5.*r.y+2.*k.w),.072*sin(5.*r.x+uTime));
    paint = mix(paint,vec4(rgb,opacity*(.69+.31*r.z)),arrive);
    size = mix(size,.00126+.00086*k.x+.001*loose+.00068*veil,arrive);
    return;
  }

  // Tape mode: single living frame halo at rest, or dual outgoing/incoming
  // clips flying in lockstep with their colored particle fringes during switch.
  bool incoming = !uSliding || ((id & 1u) != 0u);
  vec4 rect = uSliding ? (incoming ? uSlideIn : uSlideOut) : uPrint;
  vec3 rgb = incoming ? textureLod(uTexIn,uv,0.).rgb : textureLod(uTexOut,uv,0.).rgb;

  vec2 p = local*rect.zw;
  vec2 margin = (.5-abs(local))*rect.zw/max(rect.z,rect.w);
  float edge = min(margin.x,margin.y);
  float fray = 1.-smoothstep(-.008,.079,edge+.014*wind);
  float loose = fray*fray*(.2+.8*k.y*k.y);
  float scale = rect.w / max(uPrint.w,.0001);
  if (uSliding) {
    // Keep the fringe in local frame space. A screen-space velocity offset
    // would pull even the innermost grains away from the leading edge.
    float spread = (.021+.092*k.x*k.x+.032*level)*rect.w;
    p += grain*loose*spread;
    arrive = 1.;
    flight = 0.;
  } else {
    p += (grain+vec2(.62*wind,0.))*loose*(.012+.065*k.x*k.x+.023*level);
  }

  float veil = flight;
  float fringeAlpha = (uSliding ? .6 : .51)*fray;
  float opacity = mix(fringeAlpha,.92,smoothstep(.0,.58,veil));
  // Preserve optical ink mass across the 50/50 outgoing/incoming split.
  float densityAlpha = uSliding ? 1.32 : 1.;
  float densitySize = uSliding ? 1.20 : 1.;
  float depthFade = uSliding ? (.76 + .24*clamp((scale-.85)/.15,0.,1.)) : 1.;

  pos.xy = mix(pos.xy,rect.xy+p,arrive);
  pos.xy += flight*vec2(.067*cos(5.*r.y+2.*k.w),.072*sin(5.*r.x+uTime));
  paint = mix(paint,vec4(rgb,min(1.,opacity*densityAlpha*depthFade)*(.69+.31*r.z)),arrive);
  size = mix(size,(.00126+.00086*k.x+.001*loose+.00068*veil)*densitySize*(.85+.15*scale),arrive);
}

void main() {
  uint id = uint(gl_VertexID);
  vec4 r = random4(id);
  vec4 k = random4(id + 4312746u);
  vec2 uv = paper(id);
  vec3 pos = vec3(0.);
  vec4 paint = vec4(0.);
  float size = 0.;
  if (uFilm.x < 1.) sculpture(pos,paint,size,uv,r,k);
  if (uFilm.x > .0) expose(pos,paint,size,id,uv,r,k);
  if (!uSliding) {
    float edgeStart = (uFilm.x > .0 && uFilm.y < .5) ? .475 : .46;
    paint.a *= 1.-smoothstep(edgeStart,.499,max(abs(pos.x),abs(pos.y)));
  }
  if (uFilm.x > .0 && uFilm.y < .5 && paint.a <= .0001) {
    gl_PointSize = 0.;
    gl_Position = vec4(2.,2.,0.,1.);
    vInk = vec4(0.);
    return;
  }
  gl_PointSize = clamp(size*uSize*uRadius,1.,14.);
  gl_Position = vec4(2.*pos.xy*uViewScale,0.,1.);
  vInk = paint;
}
