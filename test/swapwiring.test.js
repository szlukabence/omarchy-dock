const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

const text = fs.readFileSync(path.join(__dirname, "..", "Service.qml"), "utf8")

function block(startPattern) {
  const start = text.search(startPattern)
  assert.ok(start >= 0, "Service.qml has " + startPattern)
  let depth = 0
  for (let i = text.indexOf("{", start); i < text.length; i++) {
    if (text[i] === "{") depth++
    else if (text[i] === "}" && --depth === 0) return text.slice(start, i + 1)
  }
  assert.fail("unbalanced block after " + startPattern)
}

test("the_service_gives_the_swap_back_on_destruction", () => {
  const b = block(/Component\.onDestruction:/)
  assert.match(b, /execDetached/)
  assert.match(b, /exitArgvs/)
  assert.doesNotMatch(b, /mayAct|berthChecked/)
  assert.match(b, /shellCalls/)
})

test("the_berth_check_runs_even_beside_berth", () => {
  const timer = block(/Timer\s*\{\s*\n\s*interval: Swap\.berthCheckMs\(root\.berthChecked, root\.berthRunning\)/)
  assert.doesNotMatch(timer, /allowBesideBerth/)
  assert.match(timer, /repeat: true/)
  assert.match(timer, /triggeredOnStart: true/)
  assert.match(timer, /running: true/)
  assert.match(text, /readonly property bool blockedByBerth:\s*berthRunning && !allowBesideBerth/)
})

test("berth_opening_its_layer_is_looked_at_at_once", () => {
  const b = block(/function onRawEvent/)
  assert.match(b, /event\.name === "openlayer" && event\.data === "berth" && !berthCheck\.running\) berthCheck\.running = true/)
})

test("the_swap_waits_for_the_berth_check", () => {
  assert.match(text, /property bool berthChecked: false/)
  assert.match(block(/id: berthCheck/), /berthChecked = true/)
  assert.match(text, /Timer\s*\{\s*\n\s*id: swapDebounce\s*\n\s*interval: 300\s*\n\s*repeat: false/)
})

test("the_dev_harness_is_log_only_unless_asked", () => {
  const shell = fs.readFileSync(path.join(__dirname, "..", "dev", "shell.qml"), "utf8")
  assert.match(shell, /shellCalls: Quickshell\.env\("OMARCHY_DOCK_QML_SHELL_CALLS"\) === "1"/)
  assert.match(shell, /allowBesideBerth: true/)
  assert.match(text, /property bool shellCalls: true/)
  assert.match(text, /dryEffects/)
})

test("the_record_effects_retry_while_the_swap_lock_is_busy", () => {
  const b = block(/function busyRetry/)
  assert.match(b, /code === 4/)
  for (const verb of ["read", "write", "delete"])
    assert.match(text, new RegExp('busyRetry\\(function\\(done\\) \\{ runTool\\(\\[helper, "record", "' + verb + '"'))
})

test("the_swap_gate_carries_the_config_loaded_flag", () => {
  assert.match(block(/function swapGate/), /configLoaded = configLoaded/)
  assert.match(text, /property bool configLoaded: false/)
  assert.match(block(/function applyConfig/), /configLoaded = true/)
  assert.match(text, /onConfigLoadedChanged: swapDebounce\.restart\(\)/)
})

test("only_pgrep_exit_0_or_1_answers_the_berth_check", () => {
  const b = block(/id: berthCheck/)
  assert.match(b, /code !== 0 && code !== 1\) return/)
  assert.ok(b.indexOf("code !== 0 && code !== 1") < b.indexOf("berthChecked = true"))
})

test("the_welcome_card_is_checked_once_and_never_beside_berth", () => {
  assert.match(text, /function checkWelcome\(\) \{\n    if \(welcomeChecked \|\| !berthChecked \|\| berthRunning\) return\n    if \(allowBesideBerth && !devWelcome\) return\n    welcomeChecked = true\n/)
  assert.match(text, /Integration\.checkWelcome\(integrationIo, welcomeCtx\(\)/)
  assert.match(text, /onBerthCheckedChanged: \{ swapDebounce\.restart\(\); checkWelcome\(\) \}/)
  assert.match(text, /onBerthRunningChanged: \{ swapGate\(\); swapDebounce\.restart\(\); checkWelcome\(\) \}/)
  // the harness only with its own marker file, never the real one
  // An unset variable is not "", so each must be truthy: all three files
  // pointed elsewhere, or no card at all.
  assert.match(text, /readonly property bool devWelcome: allowBesideBerth\n    && !!Quickshell\.env\("OMARCHY_DOCK_QML_WELCOME_FILE"\)\n    && !!Quickshell\.env\("OMARCHY_DOCK_QML_MENU_FILE"\)\n    && !!Quickshell\.env\("OMARCHY_DOCK_QML_BINDINGS_FILE"\)\n/)
  assert.ok(!/Quickshell\.env\([^)]*\) !== ""/.test(text))
  // closing it records that it was seen
  assert.match(text, /function closeWelcome\(\) \{\n    welcomeLoader\.active = false\n    Integration\.markWelcomeSeen\(integrationIo, welcomeCtx\(\)/)
  assert.ok(!/migrationNotice/.test(text))
})
