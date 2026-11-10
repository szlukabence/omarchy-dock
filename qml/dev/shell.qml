import Quickshell
import "plugin" as Dock

// Runs the QML dock in its own Quickshell instance, with live reload,
// beside the user's shell rather than inside it: `qs -p qml/dev`.
ShellRoot {
  Dock.Service { allowBesideBerth: true }
}
