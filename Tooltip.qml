import QtQuick
import qs.Commons
import qs.Commons as Commons
import qs.Ui

// The hovered icon's name, drawn in the band the geometry reserves above the
// panel, in the shell's tooltip colours (src/ui/dock.rs show_tip).
BorderSurface {
  id: tip

  property string text: ""
  property var style: null

  width: label.implicitWidth + leftPadding + rightPadding + borderLeft + borderRight
  height: label.implicitHeight + topPadding + bottomPadding + borderTop + borderBottom
  radius: style ? style.tip_radius : 2
  color: style ? style.tip_background : Commons.Color.tooltip.background
  borderSpec: style && style.glass ? Border.flat(style.tip_border_color, style.tip_border_width)
    : Border.surfaceSpec("tooltip", "border", Commons.Color.tooltip.border, Style.normalBorderWidth)
  leftPadding: Math.max(Style.spacing.controlPaddingX, 6)
  rightPadding: leftPadding
  topPadding: Math.max(Style.spacing.xxs, 2)
  bottomPadding: topPadding

  Text {
    textFormat: Text.PlainText
    id: label
    x: tip.contentLeftInset
    y: tip.contentTopInset
    text: tip.text
    color: tip.style ? tip.style.tip_text : Commons.Color.tooltip.text
    font.pixelSize: tip.style ? tip.style.body : 12
  }
}
