.pragma library

// Two-click arming for destructive rows (src/ui/stack.rs on_second_click).
// The first click on a key arms it; a second on the same key inside
// CONFIRM_MS fires. Another key, or waiting too long, arms afresh.

var CONFIRM_MS = 4000

function newArming() {
  return { key: null, at: 0 }
}

function armed(state, key, now) {
  return state.key !== null && state.key === key && now - state.at <= CONFIRM_MS
}

function arm(state, key, now) {
  if (armed(state, key, now)) return { state: newArming(), fire: true }
  return { state: { key: key, at: now }, fire: false }
}
