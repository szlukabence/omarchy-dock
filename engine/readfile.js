.pragma library

// Reads one of the user's own files for the shell, in a process of its own:
// only a regular file of at most 1 MiB. FileView has neither limit, and what
// it loads is the shell's memory.

// The exit code for a file that is not there. Any other failure is 1, with
// the reason on stderr: it is not "missing".
var MISSING = 3

var SCRIPT = '[ -e "$1" ] || exit 3\n' +
  '[ -f "$1" ] || { echo "not a regular file" >&2; exit 1; }\n' +
  'n=$(stat -L -c %s -- "$1") || exit 1\n' +
  '[ "$n" -le 1048576 ] || { echo "over 1 MiB" >&2; exit 1; }\n' +
  // It may have grown since: never more than the limit.
  'exec head -c 1048576 -- "$1"'

function readArgv(path) {
  return ["sh", "-c", SCRIPT, "sh", String(path)]
}
