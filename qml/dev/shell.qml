import Quickshell
import "plugin" as Dock

// Runs the QML dock in its own Quickshell instance, with live reload,
// beside the user's shell rather than inside it: `qs -p qml/dev`.
ShellRoot {
  Dock.Service {
    allowBesideBerth: true
    // Log-only unless asked: real calls switch the user's real plugins.
    shellCalls: Quickshell.env("OMARCHY_DOCK_QML_SHELL_CALLS") === "1"
  }
}
