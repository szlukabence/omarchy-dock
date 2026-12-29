.pragma library

// Reads one of the user's own files for the shell, in a process of its own:
// only a regular file of at most 1 MiB. FileView has neither limit, and what
// it loads is the shell's memory.

// The exit code for a file that is not there. Any other failure is 1, with
// the reason on stderr: it is not "missing". Nor is one behind a symlink that
// leads nowhere, itself or a folder of its path (UNREACHABLE): what it points
// at may only be unmounted, and be there later.
var MISSING = 3
var UNREACHABLE = 4

var SCRIPT = 'why=$(LC_ALL=C stat -L -- "$1" 2>&1 >/dev/null) || {\n' +
  'case "$why" in *": No such file or directory") ;; *) printf "%s\\n" "${why##*: }" >&2; exit 1 ;; esac\n' +
  'p=$1\n' +
  'while [ ! -e "$p" ]; do\n' +
  '[ -L "$p" ] && { printf "%s\\n" "$p is a symlink to nothing" >&2; exit 4; }\n' +
  'p=$(dirname -- "$p")\n' +
  'done\n' +
  'exit 3; }\n' +
  '[ -f "$1" ] || { echo "not a regular file" >&2; exit 1; }\n' +
  'n=$(stat -L -c %s -- "$1") || exit 1\n' +
  '[ "$n" -le 1048576 ] || { echo "over 1 MiB" >&2; exit 1; }\n' +
  // It may have grown since: never more than the limit.
  'exec head -c 1048576 -- "$1"'

// Whether the answer is final until the file changes: read, missing, or
// unreadable. UNREACHABLE can end without the file's own folder changing, and
// any other end (never started, stopped midway) is no answer.
function answered(code) { return code === 0 || code === 1 || code === MISSING }

function readArgv(path) {
  return ["sh", "-c", SCRIPT, "sh", String(path)]
}
