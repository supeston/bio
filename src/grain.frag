#version 300 es
precision mediump float;
in vec4 vInk;
out vec4 color;
void main() {
  vec2 p = gl_PointCoord*2.-1.;
  float alpha = (1.-smoothstep(.35,1.,dot(p,p))) * vInk.a;
  color = vec4(vInk.rgb,alpha);
}
