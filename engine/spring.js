.pragma library

// A damped harmonic oscillator, integrated semi-implicitly (src/anim.rs).
// Interruptible, unlike a fixed-duration ease: when the pointer leaves
// early the icon reverses from wherever it is, carrying its velocity.
//
// Spring: {pos, vel, target}

// Longest frame the integrator accepts. A compositor stall or a resume
// would otherwise give a huge dt and blow the spring up.
var MAX_DT = 1 / 30

function springAt(v) { return { pos: v, vel: 0, target: v } }

function stepSpring(s, dt, stiffness, damping) {
  var d = Math.max(0, Math.min(MAX_DT, dt))
  var accel = stiffness * (s.target - s.pos) - damping * s.vel
  s.vel += accel * d
  s.pos += s.vel * d
}

function settled(s) {
  return Math.abs(s.target - s.pos) < 0.0005 && Math.abs(s.vel) < 0.0005
}

// Snaps exactly onto the target, so a settled item draws the same each
// frame and the frame loop can stop.
function settle(s) {
  s.pos = s.target
  s.vel = 0
}

// The damping for a stiffness and a damping ratio, as Config::damping
// computes it: 2·√stiffness·ratio.
function dampingFor(stiffness, ratio) {
  return 2 * Math.sqrt(stiffness) * ratio
}
