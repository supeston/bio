#version 300 es
precision highp float;

uniform float uTime;
uniform float uSize;
uniform float uRadius;
uniform vec4 uBands;
uniform vec4 uForm;
uniform vec4 uDrive;
uniform sampler2D uImage;
uniform highp usampler2DArray uTargets;
uniform vec4 uMorph;
uniform vec2 uFilm;
uniform vec4 uPrint;
uniform vec3 uTilt;
uniform vec3 uTouch;
out vec2 vInk;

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

// All four surfaces share the same two particle coordinates. Only the
// populated lobes run, even when the active phrase is between two forms.
vec3 scoreSurface(vec3 body, float a, float s, float noise, float grain, vec2 spray) {
  float low = uBands.x, voice = uBands.y, air = uBands.z, hit = uBands.w;
  float kick = uDrive.y, weight = uDrive.z, beat = uDrive.w;
  float t = uTime;
  float travel = sin(a*2.-t*1.6+s*2.);
  float ripple = .75*voice*travel + .21*low*cos(3.*a+t) + .18*noise;
  float width = s*(.094+.034*voice);
  float b = a+.36*s+.33*sin(t*.76);
  float curl = 2.*b+s*1.9+.83*t+ripple;
  vec3 shape = vec3(0.);

  if (uForm.x > .0001) {
    // One loop threads through the other, exchanging depth on the vowel.
    vec3 fold = vec3(.246*cos(b), .188*sin(2.*b+ripple*.47), .17*sin(b));
    fold += width*vec3(cos(curl)*cos(b), sin(curl), sin(b)*cos(curl));
    fold.xy = turn(.56+.65*sin(t*.61))*fold.xy;
    shape += uForm.x*fold;
  }
  if (uForm.y > .0001) {
    float h = .285*sin(b)+width*.41*sin(b*3.+t);
    float angle = 7.8*h+.94*t+1.3*s+.45*ripple;
    float span = .214*cos(b)+width*(.36+.31*cos(curl));
    vec3 helix = vec3(span*cos(angle),h,span*sin(angle));
    helix.xy = turn(-.28+.53*sin(t*.54))*helix.xy;
    shape += uForm.y*helix;
  }
  if (uForm.z > .0001) {
    float arc = b+s*.42;
    float lip = 1.5*arc+.46*t+1.1*s;
    float orbit = .23+width*cos(lip*2.)+.04*sin(arc*3.+t*.8)+.027*ripple;
    vec3 disc = vec3(orbit*cos(arc),orbit*sin(arc),width*sin(lip*2.)+.08*cos(2.*arc+t));
    disc.yz = turn(.52+.73*sin(.56*t))*disc.yz;
    disc.xy = turn(.48+.19*t)*disc.xy;
    shape += uForm.z*disc;
  }
  if (uForm.w > .0001) {
    float wing = .5+.5*sin(3.*b-1.6*t+.85*sin(s*3.+a));
    float reach = .118+.176*wing+width*(.65+.25*travel);
    float arc = b+.88*wing+.5*s+.56*t;
    vec3 plume = vec3(reach*cos(arc),reach*sin(arc),.17*sin(2.*b+t+s)+width*.46);
    shape += uForm.w*plume;
  }
  shape.xy += spray;
  shape.yz = turn(uTilt.y+.25*sin(.74*t))*shape.yz;
  shape.xz = turn(uTilt.x+.33*cos(.66*t))*shape.xz;
  shape.xy = turn(uTilt.z)*shape.xy;
  float occupied = dot(uForm,vec4(1.));
  // Preserve the volume of the cloud when two unrelated paths cross.
  float spread = sqrt(dot(uForm,uForm)+(1.-occupied)*(1.-occupied));
  vec3 pos = ((1.-occupied)*body + shape)/max(.74,spread);

  // A travelling torsion wave, with a second, faster path for blown-off dust.
  float crest = .5+.5*cos(3.*a+s*2.-beat*tau*.5);
  float shock = crest*crest*(kick+.47*low);
  pos.xy = turn(.46*shock + .35*ripple + .44*(weight+.18)*sin(4.*s-t*1.74))*pos.xy;
  pos.yz = turn(.45*voice*sin(3.*a+t)+.58*shock)*pos.yz;
  float dust = min(1.,grain*32.);
  pos.xy += vec2(cos(b),sin(b))*(.026*shock+.017*voice*travel);
  pos.xy += vec2(-sin(b),cos(b))*dust*(.15*hit+.095*air)*sin(4.*a+t*3.+s);
  pos.xy += .004*air*noise*vec2(sin(curl),cos(curl));
  pos.x += .065*smoothstep(.30,.47,-pos.x);
  return mix(body,pos,uDrive.x);
}

// Condense grains organically into a volumetric ink target (album cover echo
// or Telegram / GitHub / Discord marks). Direct target-to-target shifts keep
// total weight near 1 so particles glide symbol-to-symbol with zero snaps.
void morphInto(inout vec3 pos, inout vec2 ink, inout float size, vec4 r, vec4 k) {
  float total = uMorph.x + uMorph.y + uMorph.z + uMorph.w;
  if (total <= .0001) return;

  ivec2 cell = ivec2(
    clamp(int(r.y * 256.), 0, 255),
    clamp(int(r.x * 256.), 0, 255)
  );

  vec3 accPos = vec3(0.);
  float accTone = 0.;
  float accEdge = 0.;
  float invTotal = 1. / total;

  if (uMorph.x > .0001) {
    uvec4 t0 = texelFetch(uTargets, ivec3(cell, 0), 0);
    vec3 p0 = vec3(float(t0.x)/65535. - .5, float(t0.y)/65535. - .5, float(t0.z)/65535. * .5 - .25);
    accPos += uMorph.x * p0;
    accTone += uMorph.x * (float(t0.w & 255u) / 255.);
    accEdge += uMorph.x * (float((t0.w >> 8u) & 255u) / 255.);
  }
  if (uMorph.y > .0001) {
    uvec4 t1 = texelFetch(uTargets, ivec3(cell, 1), 0);
    vec3 p1 = vec3(float(t1.x)/65535. - .5, float(t1.y)/65535. - .5, float(t1.z)/65535. * .5 - .25);
    accPos += uMorph.y * p1;
    accTone += uMorph.y * (float(t1.w & 255u) / 255.);
    accEdge += uMorph.y * (float((t1.w >> 8u) & 255u) / 255.);
  }
  if (uMorph.z > .0001) {
    uvec4 t2 = texelFetch(uTargets, ivec3(cell, 2), 0);
    vec3 p2 = vec3(float(t2.x)/65535. - .5, float(t2.y)/65535. - .5, float(t2.z)/65535. * .5 - .25);
    accPos += uMorph.z * p2;
    accTone += uMorph.z * (float(t2.w & 255u) / 255.);
    accEdge += uMorph.z * (float((t2.w >> 8u) & 255u) / 255.);
  }
  if (uMorph.w > .0001) {
    uvec4 t3 = texelFetch(uTargets, ivec3(cell, 3), 0);
    vec3 p3 = vec3(float(t3.x)/65535. - .5, float(t3.y)/65535. - .5, float(t3.z)/65535. * .5 - .25);
    accPos += uMorph.w * p3;
    accTone += uMorph.w * (float(t3.w & 255u) / 255.);
    accEdge += uMorph.w * (float((t3.w >> 8u) & 255u) / 255.);
  }

  vec3 target = accPos * invTotal;
  float tone = accTone * invTotal;
  float edge = accEdge * invTotal;
  float coverShare = uMorph.x * invTotal;

  float t = uTime;
  float low = uBands.x, voice = uBands.y, air = uBands.z, hit = uBands.w;
  float kick = uDrive.y;
  float playing = uDrive.x;

  // Gentle breathing and musical pulse keep the locked form sculptural.
  float breath = 1. + .011 * sin(t * 1.15) + playing * (.028 * kick + .014 * low);
  target.xy *= breath;
  target.z *= 1. + playing * (.28 * voice + .16 * low);

  float phase = r.z * tau + k.w * tau;
  float halo = step(mix(.952, .982, coverShare), k.w);
  float baseMicro = mix(mix(.0021, .0007, edge), mix(.00095, .00035, edge), coverShare);
  float haloDrift = mix(.008 + .016 * r.w, .0045 + .007 * r.w, coverShare);
  float microAmp = baseMicro
    + halo * haloDrift
    + playing * (.0022 * air + .0045 * hit * halo);
  target.xy += vec2(cos(t * 1.45 + phase), sin(t * 1.25 + phase * 1.17)) * microAmp;
  target.z += sin(t * 1.1 + r.x * 12. + k.y * tau) * mix(.0035 + .0055 * (1. - edge), .0025, coverShare);

  // Ambient parallax sway plus pointer tilt reveal the sculpted Z-depth.
  float yaw = uTilt.x * .64 + .085 * sin(t * .47);
  float pitch = uTilt.y * .58 + .052 * cos(t * .39);
  float roll = uTilt.z * .35 + .018 * sin(t * .31);
  target.yz = turn(pitch) * target.yz;
  target.xz = turn(yaw) * target.xz;
  target.xy = turn(roll) * target.xy;
  target.xy /= 1. - .42 * target.z;

  // Keep cursor wake turbulence alive even while locked into a symbol.
  vec2 d = target.xy - uTouch.xy;
  float wake = exp(-80. * dot(d, d)) * uTouch.z;
  target.xy += wake * vec2(d.y + d.x * .35, -d.x + d.y * .35) * .68;
  target.xy += wake * (.004 + .012 * k.x) * vec2(sin(r.z * tau), cos(r.z * tau));

  float clampTotal = min(1., total);
  float delay = .22 * k.z + .09 * r.y;
  float arrive = smoothstep(delay, delay + .69, clampTotal);

  float dominant = max(max(uMorph.x, uMorph.y), max(uMorph.z, uMorph.w)) * invTotal;
  float swapArc = clamp(1. - dominant, 0., .5) * 2.;
  float flightArc = sin(arrive * 3.14159265);
  vec2 delta = target.xy - pos.xy;
  vec2 perp = vec2(-delta.y, delta.x);
  vec2 swirl = perp * (.24 * flightArc * (k.x - .5) + .11 * flightArc * sin(r.x * tau + k.w * 4.));
  swirl += swapArc * vec2(
    cos(r.x * tau + t * 1.4 + k.y * 3.),
    sin(r.x * tau + t * 1.4 + k.z * 3.)
  ) * (.024 + .032 * k.x);

  pos.xy = mix(pos.xy, target.xy, arrive) + swirl;
  pos.z = mix(pos.z, target.z, arrive);

  // High-contrast monochrome ink stippling with volumetric chiaroscuro.
  float reliefLight = smoothstep(.01, .14, target.z) * (1. - edge * .68);
  float iconInk = .012 + .062 * (1. - tone) + .055 * reliefLight + wake * .08;
  float coverInk = .010 + .17 * (1. - tone) + .022 * reliefLight + wake * .08;
  float targetInk = mix(iconInk, coverInk, coverShare);

  float iconAlpha = (.46 + .44 * r.z) * (.72 + .28 * edge);
  float coverAlpha = (.18 + .42 * r.z) * pow(tone, 1.25) * (.66 + .34 * edge);
  float targetAlpha = mix(iconAlpha, coverAlpha, coverShare);
  targetAlpha *= 1. - halo * .72;
  float edgeMask = (1. - smoothstep(.43, .495, abs(pos.x))) * (1. - smoothstep(.43, .495, abs(pos.y)));
  targetAlpha *= edgeMask;

  float targetSize = mix(
    (.00112 + .00056 * r.z * r.z) * (1. + .45 * target.z) * (1. - .18 * edge),
    (.00084 + .00044 * r.z * r.z) * (1. + .35 * target.z) * (1. - .26 * edge),
    coverShare
  ) + halo * .0006;

  ink = mix(ink, vec2(targetInk, min(.95, targetAlpha)), arrive);
  size = mix(size, targetSize, arrive);
}

// A grain lands on a particular sample of the moving negative or monochrome
// work plate. The outer emulsion comes loose first and drifts beyond the frame.
void expose(inout vec3 pos, inout vec2 ink, inout float size, vec4 r, vec4 k) {
  vec2 uv = r.xy;
  float luma = dot(textureLod(uImage,uv,0.).rgb,vec3(.2126,.7152,.0722));
  vec2 local = (uv-.5)*vec2(1.,-1.);
  float refDim = max(uPrint.z,uPrint.w);
  vec2 margin = (.5-abs(local))*(uPrint.zw/max(refDim,.001));
  float edge = min(margin.x,margin.y);
  float t = uTime;
  float work = uFilm.y;
  float wind = sin(uv.y*13.+t*.78)+.58*sin(uv.x*22.-uv.y*8.-t*1.1);
  float frayBand = mix(.19,.048,work);
  float fray = 1.-smoothstep(.006,frayBand,edge+mix(.023,.010,work)*wind);
  float loose = fray*fray*(.2+.8*k.y*k.y);
  vec2 dest = uPrint.xy+local*uPrint.zw;
  vec2 d = dest-uTouch.xy;
  float shear = uTouch.z*exp(-120.*dot(d,d));
  float scatter = loose*mix(.016+.105*k.x*k.x,.009+.052*k.x*k.x,work)+.004*shear;
  float drift = wind*.8 + r.z*tau + t*.38;
  dest += vec2(cos(drift)+.83*wind, .52*sin(drift))*scatter;
  dest += shear*vec2(d.y,-d.x)*.35;
  float delay = .26*k.z + .13*uv.y;
  float arrive = smoothstep(delay,delay+.61,uFilm.x);
  vec2 path = mix(pos.xy,dest,arrive);
  path += sin(arrive*3.14159)*vec2(.094*cos(5.*r.y+2.*k.w),.102*sin(5.*r.x+t));
  pos.xy = path;
  float pigment = 1.-smoothstep(.035,.97,luma);
  float edges = smoothstep(-.012,mix(.06,.018,work),edge+mix(.028,.012,work)*wind);
  float density = (mix(.027,.034,work)+mix(.35,.29,work)*fray+.07*shear)*pow(pigment,1.35)*(.34+.66*edges);
  density *= 1.-smoothstep(.49,.56,abs(dest.y-uPrint.y)/max(uPrint.w,.001));
  density *= 1.-smoothstep(.465,.498,abs(pos.x));
  density *= 1.-smoothstep(.465,.498,abs(pos.y));
  ink = mix(ink,vec2(.042+.12*luma,min(.94,density)*(.65+.35*r.z)),arrive);
  size = mix(size,mix(.00119,.00105,work)+.00076*k.x+.0013*loose,arrive);
}

void main() {
  uint id = uint(gl_VertexID);
  // Persistent per-grain coordinates keep the surface coherent during motion.
  vec4 r = random4(id);
  vec4 k = random4(id + 4312746u);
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
  vec3 pos = vec3(p,depth);
  // Rotate in three dimensions before perspective projection.
  pos.yz = turn(.28+uTilt.y)*pos.yz;
  pos.xz = turn(-.3+uTilt.x)*pos.xz;
  pos.xy = turn(-.91+uTilt.z)*pos.xy;
  pos.x += .23*pos.y;
  if (uDrive.x > .0001) {
    pos = scoreSurface(pos, a, s, turbulence, grain, spray);
    depth = mix(depth,pos.z,uDrive.x);
  }
  pos.y *= 1.-.30*smoothstep(.11,.64,abs(pos.y));
  pos.xy /= 1.-.38*pos.z;
  vec2 d = pos.xy-uTouch.xy;
  float wake = exp(-70.*dot(d,d))*uTouch.z;
  pos.xy += wake*vec2(d.y+d.x*.4,-d.x+d.y*.4);
  pos.xy += wake*grain*vec2(sin(r.z*tau),cos(r.z*tau));

  float clearance = smoothstep(-.22,.06,pos.x)*uDrive.x;
  pos.y += .052*clearance*smoothstep(.215,.44,-pos.y);

  float light = .5+.5*sin(3.*a + 4.*s + .35*turbulence + t*.11);
  float glint = pow(light,5.)*(.2+.32*k.z);
  float rim = pow(.5+.5*sin(13.*s+a*4.),8.)*max(0.,cos(a));
  float ink = .016 + .018*r.z + glint*.65 + .38*smoothstep(.02,.345,depth) + .3*rim + wake*.12;
  float size = (.0013+.0008*r.z*r.z) * (1.+.6*pos.z) + .0035*pow(k.w,650.);
  float opacity = (.43+.54*r.z)*(1.-grain*5.);
  // Thin out only the outer spray to leave space for the controls.
  float fade = smoothstep(.315,.42,abs(pos.y)) + smoothstep(.33,.43-.035*uDrive.x,-pos.x);
  fade += clearance*(1.-smoothstep(-.33,-.28,pos.y));
  vec2 printInk = vec2(ink, opacity*max(0.,1.-fade)*(1.-smoothstep(.4,.495,abs(pos.x))));
  morphInto(pos,printInk,size,r,k);
  if (uFilm.x > .0) expose(pos,printInk,size,r,k);
  gl_PointSize = max(1., size*uSize*uRadius);
  gl_Position = vec4(2.*pos.xy,0.,1.);
  vInk = printInk;
}
