.pragma library

// A program that could not even be started (no memory or no room for another
// process, as at a busy login) has done nothing, whatever it was for, so it
// can always be started again.

var DELAYS_MS = [500, 1000, 2000, 4000]
var SLOW_MS = 30000

// How long to wait after the nth failed start in a row (from 1), or null when
// it is time to give up: the program may not be there at all.
function delay(misses) {
  return misses >= 1 && misses <= DELAYS_MS.length ? DELAYS_MS[misses - 1] : null
}

// The same for what the dock cannot do without: it is never given up.
function steadyDelay(misses) {
  var ms = delay(misses)
  return ms === null ? SLOW_MS : ms
}
