import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Theme
import qs.Ui as Shell

Shell.Panel {
  id: root
  moduleName: "viz.hs610-controls"
  ipcTarget: "viz.hs610-controls"

  implicitWidth: icon.implicitWidth
  implicitHeight: icon.implicitHeight

  property var profiles: ({})
  property string profile: ""
  property string status: ""
  property bool ready: false
  property bool dirty: false
  property bool saving: false
  property bool backendReady: false
  property bool savedEnabled: false
  property var runningApps: []
  property string selectedControl: "express.1"
  readonly property var selectedBinding: selected?.bindings?.[selectedControl]
  readonly property bool isInherited: profile !== "" && selectedBinding === undefined
  readonly property string effectiveBinding: selectedBinding ?? profiles.global?.bindings?.[selectedControl] ?? ""
  readonly property string controlName: controls.find(row => row[0] === selectedControl)?.[1] ?? ""

  readonly property var selected: profile ? profiles.apps?.[profile] : profiles.global
  readonly property var profileNames: [""].concat(Object.keys(profiles.apps ?? {}).sort())
  readonly property var controls: [
    ...Array.from({length: 12}, (_, i) => ["express." + (i + 1), qsTr("Express key %1").arg(i + 1)]),
    ["ring.cw", qsTr("Ring clockwise")], ["ring.ccw", qsTr("Ring counterclockwise")],
    ["ring.center", qsTr("Ring center")], ["pen.1", qsTr("Pen button 1")], ["pen.2", qsTr("Pen button 2")],
    ...Array.from({length: 16}, (_, i) => ["soft." + (i + 1), qsTr("Soft key %1").arg(i + 1)])
  ]

  function readSettings() {
    try {
      const raw = config.text();
      if (raw.length > 262144) throw Error("oversized");
      const value = JSON.parse(raw);
      if (typeof value.enabled !== "boolean" || !isRecord(value.global) || !isRecord(value.apps))
        throw Error("invalid profile");
      root.profiles = value;
      root.savedEnabled = value.enabled;
      root.status = "";
      root.ready = true;
      root.dirty = false;
      if (!root.profileNames.includes(root.profile)) root.profile = "";
    } catch (_) {
      root.ready = false;
      root.status = qsTr("The settings file could not be read.");
    }
  }

  function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function change(edit) {
    const copy = JSON.parse(JSON.stringify(root.profiles));
    edit(copy, root.profile ? copy.apps[root.profile] : copy.global);
    root.profiles = copy;
    root.dirty = true;
    root.status = "";
  }

  function addProfile(input) {
    const key = input.trim().toLowerCase();
    if (!key || key.length > 200 || /[\x00-\x1f]/.test(key)) return;
    const existing = root.profileNames.find(name => name.toLowerCase() === key);
    if (!existing)
      root.change(copy => Object.defineProperty(copy.apps, key, {value: {bindings: {}}, enumerable: true, writable: true, configurable: true}));
    root.profile = existing || key;
    return true;
  }

  function setBinding(key, action) {
    root.change((copy, current) => {
      if (!root.isRecord(current.bindings)) current.bindings = {};
      if (action === undefined) delete current.bindings[key];
      else current.bindings[key] = action.trim();
    });
  }

  function shortcut(event) {
    const modifiers = [];
    if (event.modifiers & Qt.ControlModifier) modifiers.push("Control");
    if (event.modifiers & Qt.AltModifier) modifiers.push("Alt");
    if (event.modifiers & Qt.ShiftModifier) modifiers.push("Shift");
    if (event.modifiers & Qt.MetaModifier) modifiers.push("Application");
    if ([Qt.Key_Control, Qt.Key_Alt, Qt.Key_Shift, Qt.Key_Meta].includes(event.key)) return "";
    const names = {
      [Qt.Key_Space]: "Space", [Qt.Key_Tab]: "Tab", [Qt.Key_Return]: "Enter",
      [Qt.Key_Enter]: "Enter", [Qt.Key_Escape]: "Escape", [Qt.Key_Backspace]: "Backspace",
      [Qt.Key_Delete]: "Delete", [Qt.Key_Up]: "Up", [Qt.Key_Down]: "Down",
      [Qt.Key_Left]: "Left", [Qt.Key_Right]: "Right", [Qt.Key_Home]: "Home",
      [Qt.Key_End]: "End", [Qt.Key_PageUp]: "PageUp", [Qt.Key_PageDown]: "PageDown",
      [Qt.Key_Minus]: "Minus", [Qt.Key_Equal]: "Equal", [Qt.Key_Comma]: "Comma",
      [Qt.Key_Period]: "Period", [Qt.Key_BracketLeft]: "LeftBracket",
      [Qt.Key_BracketRight]: "RightBracket"
    };
    let key = names[event.key];
    if (event.key >= Qt.Key_A && event.key <= Qt.Key_Z) key = String.fromCharCode(event.key);
    if (event.key >= Qt.Key_0 && event.key <= Qt.Key_9) key = "D" + String.fromCharCode(event.key);
    if (event.key >= Qt.Key_F1 && event.key <= Qt.Key_F12) key = "F" + (event.key - Qt.Key_F1 + 1);
    return key ? modifiers.concat(key).join("+") : "";
  }

  function save() {
    root.saving = true;
    config.setText(JSON.stringify(root.profiles, null, 2) + "\n");
  }

  FileView {
    id: config
    path: (Quickshell.env("XDG_CONFIG_HOME") || Quickshell.env("HOME") + "/.config") + "/hs610-controls/settings.json"
    atomicWrites: true
    printErrors: false
    watchChanges: true
    onFileChanged: reload()
    onLoaded: { if (!root.dirty && !root.saving) root.readSettings() }
    onLoadFailed: {
      root.ready = false;
      root.status = qsTr("The settings file is unavailable. Run the HS610 installer.");
    }
    onSaved: {
      root.saving = false;
      root.savedEnabled = root.profiles.enabled;
      root.dirty = false;
      root.status = qsTr("Settings saved");
    }
    onSaveFailed: {
      root.saving = false;
      root.status = qsTr("Could not save settings.");
    }
  }

  Process {
    id: filterCheck
    command: ["otd", "getfilters", "Huion HS610"]
    stdout: StdioCollector { id: filters; waitForEnd: true }
    onExited: code => root.backendReady = code === 0 && filters.text.includes("HS610 Controls")
  }

  Process {
    id: appCheck
    command: ["hyprctl", "-j", "clients"]
    stdout: StdioCollector { id: clients; waitForEnd: true }
    onExited: code => {
      if (code !== 0) return;
      try {
        const values = JSON.parse(clients.text).flatMap(client => [client.class, client.initialClass]);
        root.runningApps = [...new Set(values.filter(value => typeof value === "string" && value.length > 0))].sort();
      } catch (_) {
        root.runningApps = [];
      }
    }
  }

  onOpenedChanged: {
    if (opened) {
      filterCheck.running = true;
      appCheck.running = true;
    }
  }

  Shell.BarIconButton {
    id: icon
    anchors.fill: parent
    bar: root.bar
    text: "󰽉"
    active: root.savedEnabled && root.backendReady
    tooltipText: qsTr("HS610 Controls")
    onPressed: root.toggle()
  }

  component TabletKey: Shell.Button {
    required property string control
    selected: root.selectedControl === control
    bordered: true
    focusable: true
    horizontalPadding: Style.space(5)
    verticalPadding: Style.space(3)
    tooltipText: root.controls.find(row => row[0] === control)?.[1] ?? ""
    Accessible.name: tooltipText
    onClicked: root.selectedControl = control
  }

  Shell.KeyboardPanel {
    id: popup
    anchorItem: icon
    owner: root
    bar: root.bar
    open: root.opened
    contentWidth: popup.fittedContentWidth(Style.space(540))
    contentHeight: popup.fittedContentHeight(Style.space(525), Style.space(525))
    focusTarget: popup.loadedContent

    content: ColumnLayout {
      id: content
      anchors.fill: parent
      spacing: Style.space(8)

      RowLayout {
        Layout.fillWidth: true
        ColumnLayout {
          Layout.fillWidth: true
          Label {
            text: qsTr("Huion HS610")
            font.pixelSize: Style.space(20)
            font.weight: Font.DemiBold
          }
          Label {
            text: !root.backendReady ? qsTr("OpenTabletDriver filter unavailable")
                                    : root.savedEnabled ? qsTr("Custom controls active") : qsTr("Using OpenTabletDriver controls")
            color: Theme.Color.muted
            font.pixelSize: Style.space(12)
          }
        }
        Switch {
          text: qsTr("Custom controls")
          checked: root.profiles.enabled === true
          enabled: root.ready && !root.saving && (root.backendReady || checked)
          onToggled: root.change(copy => copy.enabled = checked)
        }
      }

      RowLayout {
        Layout.fillWidth: true
        enabled: root.ready && !root.saving
        ComboBox {
          Layout.preferredWidth: Style.space(156)
          model: root.profileNames.map(value => value || qsTr("All apps"))
          currentIndex: root.profileNames.indexOf(root.profile)
          Accessible.name: qsTr("Profile")
          onActivated: index => root.profile = root.profileNames[index]
        }
        ComboBox {
          id: appEntry
          Layout.fillWidth: true
          editable: true
          model: root.runningApps
          currentIndex: -1
          Accessible.name: qsTr("Hyprland app class")
          Component.onCompleted: if (contentItem) contentItem.placeholderText = qsTr("App window class")
          onAccepted: { if (root.addProfile(editText)) editText = ""; }
        }
        Shell.Button {
          text: qsTr("Add app")
          focusable: true
          enabled: appEntry.editText.trim().length > 0
          onClicked: { if (root.addProfile(appEntry.editText)) appEntry.editText = ""; }
        }
        Shell.Button {
          text: qsTr("Remove")
          focusable: true
          visible: root.profile !== ""
          onClicked: {
            root.change(copy => delete copy.apps[root.profile]);
            root.profile = "";
          }
        }
      }

      Rectangle {
        Layout.fillWidth: true
        Layout.preferredHeight: Style.space(191)
        radius: Style.space(12)
        color: Qt.tint(Theme.Color.background, Qt.rgba(0.5, 0.5, 0.5, 0.13))
        border.color: Qt.alpha(Theme.Color.foreground, 0.19)

        RowLayout {
          anchors.fill: parent
          anchors.margins: Style.space(10)
          spacing: Style.space(9)

          GridLayout {
            columns: 2
            columnSpacing: Style.space(3)
            rowSpacing: Style.space(2)
            Repeater {
              model: 12
              TabletKey {
                required property int index
                control: "express." + (index + 1)
                text: String(index + 1)
                Layout.preferredWidth: Style.space(30)
              }
            }
          }

          ColumnLayout {
            Layout.fillWidth: true
            RowLayout {
              Layout.fillWidth: true
              spacing: 1
              Repeater {
                model: 16
                TabletKey {
                  required property int index
                  control: "soft." + (index + 1)
                  text: String(index + 1)
                  fontSize: Style.space(10)
                  horizontalPadding: 0
                  Layout.fillWidth: true
                  Layout.minimumWidth: Style.space(16)
                  Layout.preferredWidth: Style.space(19)
                }
              }
            }
            Rectangle {
              Layout.fillWidth: true
              Layout.fillHeight: true
              radius: Style.space(7)
              color: Qt.alpha(Theme.Color.foreground, 0.035)
              border.color: Qt.alpha(Theme.Color.foreground, 0.13)

              ColumnLayout {
                anchors.centerIn: parent
                spacing: Style.space(4)
                RowLayout {
                  Layout.alignment: Qt.AlignHCenter
                  TabletKey { control: "ring.ccw"; text: "↶" }
                  TabletKey { control: "ring.center"; text: qsTr("Ring center") }
                  TabletKey { control: "ring.cw"; text: "↷" }
                }
                RowLayout {
                  Layout.alignment: Qt.AlignHCenter
                  TabletKey { control: "pen.1"; text: qsTr("Pen 1") }
                  TabletKey { control: "pen.2"; text: qsTr("Pen 2") }
                }
              }
            }
          }
        }
      }

      ColumnLayout {
        Layout.fillWidth: true
        Layout.fillHeight: true
        enabled: root.ready && !root.saving
        spacing: Style.space(6)

        RowLayout {
          Layout.fillWidth: true
          Label { text: root.controlName; font.weight: Font.DemiBold }
          Item { Layout.fillWidth: true }
          Label {
            color: Theme.Color.muted
            text: root.isInherited ? qsTr("Inherited from All apps") : root.profile ? qsTr("App override") : ""
          }
        }

        RowLayout {
          Layout.fillWidth: true
          TextField {
            id: action
            Layout.fillWidth: true
            Accessible.name: qsTr("Action for %1").arg(root.controlName)
            text: root.effectiveBinding
            placeholderText: qsTr("Unassigned")
            maximumLength: 120
            onTextEdited: root.setBinding(root.selectedControl, text)
          }
          Shell.Button {
            id: capture
            property bool listening: activeFocus && armed
            property bool armed: false
            text: listening ? qsTr("Press keys…") : qsTr("Capture")
            focusable: true
            bordered: true
            onClicked: { armed = true; forceActiveFocus(); }
            onActiveFocusChanged: { if (!activeFocus) armed = false; }
            Keys.priority: Keys.BeforeItem
            Keys.onPressed: event => {
              if (!listening) return;
              event.accepted = true;
              const keys = root.shortcut(event);
              if (keys) {
                root.setBinding(root.selectedControl, keys);
                armed = false;
              }
            }
          }
          ComboBox {
            Layout.preferredWidth: Style.space(80)
            displayText: qsTr("Actions")
            Accessible.name: qsTr("Mouse and scroll actions")
            currentIndex: -1
            model: [qsTr("Left click"), qsTr("Middle click"), qsTr("Right click"),
                    qsTr("Scroll up"), qsTr("Scroll down")]
            onActivated: index => {
              root.setBinding(root.selectedControl, ["MouseLeft", "MouseMiddle", "MouseRight", "ScrollUp", "ScrollDown"][index]);
              currentIndex = -1;
            }
          }
          Shell.Button {
            text: qsTr("Clear")
            focusable: true
            enabled: root.effectiveBinding !== ""
            onClicked: root.setBinding(root.selectedControl, "")
          }
          Shell.Button {
            text: qsTr("Inherit")
            focusable: true
            visible: root.profile !== ""
            enabled: !root.isInherited
            onClicked: root.setBinding(root.selectedControl, undefined)
          }
        }

        RowLayout {
          Layout.fillWidth: true
          Repeater {
            model: [
              ["pressKeys", qsTr("Express"), true],
              ["softKeys", qsTr("Soft zones"), false],
              ["touchRing", qsTr("Ring"), true]
            ]
            delegate: CheckBox {
              required property var modelData
              readonly property string group: modelData[0]
              readonly property bool inherited: root.profile !== "" && root.selected?.[group] === undefined
              text: modelData[1]
              tristate: root.profile !== ""
              checkState: inherited ? Qt.PartiallyChecked : (root.selected?.[group] ?? modelData[2]) ? Qt.Checked : Qt.Unchecked
              Accessible.description: inherited ? qsTr("Inherits global setting") : ""
              onClicked: root.change((copy, current) => {
                if (checkState === Qt.PartiallyChecked) delete current[group];
                else current[group] = checkState === Qt.Checked;
              })
            }
          }
          Item { Layout.fillWidth: true }
        }

        RowLayout {
          Layout.fillWidth: true
          Label { id: pressureLabel; text: qsTr("Pressure gamma") }
          SpinBox {
            id: pressure
            from: 25
            to: 400
            stepSize: 5
            editable: true
            value: Math.round(100 * (root.selected?.pressureGamma ?? root.profiles.global?.pressureGamma ?? 1))
            Accessible.name: pressureLabel.text
            textFromValue: (value, locale) => Number(value / 100).toLocaleString(locale, "f", 2)
            valueFromText: (text, locale) => Math.round(100 * Number.fromLocaleString(locale, text))
            validator: DoubleValidator { bottom: 0.25; top: 4; decimals: 2; locale: pressure.locale.name }
            onValueModified: root.change((copy, current) => current.pressureGamma = value / 100)
          }
          Shell.Button {
            text: qsTr("Inherit")
            focusable: true
            visible: root.profile !== ""
            enabled: root.selected?.pressureGamma !== undefined
            onClicked: root.change((copy, current) => delete current.pressureGamma)
          }
          Item { Layout.fillWidth: true }
        }
        Item { Layout.fillHeight: true }
      }

      RowLayout {
        Layout.fillWidth: true
        Label {
          Layout.fillWidth: true
          textFormat: Text.PlainText
          text: root.status || (root.dirty ? qsTr("Unsaved changes") : "")
          color: Theme.Color.muted
        }
        Shell.Button {
          text: qsTr("Discard")
          focusable: true
          enabled: root.dirty && !root.saving
          onClicked: { root.dirty = false; config.reload(); }
        }
        Shell.Button {
          text: qsTr("Save")
          focusable: true
          bordered: true
          enabled: root.ready && root.dirty && !root.saving
          onClicked: root.save()
        }
      }
    }
  }
}
