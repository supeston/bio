#version 300 es
precision highp float;

uniform float uTime;
uniform float uSize;
uniform float uRadius;
uniform float uBass;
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
  p += vec2(cos(k.y*tau),sin(k.y*tau))*cloud;
  vec3 pos = vec3(p,depth);
  pos *= 1.+uBass*(.018+grain*.85);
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
  float size = (.0013+.0008*r.z*r.z) * (1.+.6*pos.z) + .0035*pow(k.w,650.);
  float opacity = (.43+.54*r.z)*(1.-grain*5.);
  // Thin out only the outer spray to leave space for the controls.
  float fade = smoothstep(.315,.42,abs(pos.y)) + smoothstep(.33,.43,-pos.x);
  gl_PointSize = max(1., size*uSize*uRadius);
  gl_Position = vec4(2.*pos.xy,0.,1.);
  vInk = vec2(ink, opacity*max(0.,1.-fade)*(1.-smoothstep(.4,.495,abs(pos.x))));
}
