using System.Numerics;
using Hs610Controls;
using OpenTabletDriver.Plugin.Platform.Pointer;
using OpenTabletDriver.Plugin.Tablet;
using OpenTabletDriver.Plugin.Tablet.Wheel;

var tests = new (string Name, Action Run)[]
{
    ("config inheritance is per field and app class matching is exact/case-insensitive", ConfigInheritance),
    ("ring bindings use new defaults and legacy scroll fallback", RingBindingInheritance),
    ("disabled mode passes reports through without input", DisabledPassThrough),
    ("express and pen transitions press, release, and suppress stock reports", ExpressAndPenTransitions),
    ("mouse actions use OTD button events", MouseActions),
    ("ring modes cycle on center rising edges and notify", RingModes),
    ("focus changes release old actions before the next press", FocusChangeReleases),
    ("opt-in soft-zone fallback requires hover and an arm switch", SoftZoneSafety),
};

foreach (var (name, run) in tests)
{
    run();
    Console.WriteLine($"PASS {name}");
}

static ConfigSnapshot Parse(string json)
{
    if (!ConfigSnapshot.TryParse(json, out var config, out var error))
        throw new InvalidOperationException(error);
    return config;
}

static Hs610ControlsEngine Engine(FakeInput input, ConfigSnapshot config, FocusInfo? focus = null)
{
    var engine = new Hs610ControlsEngine(input);
    engine.UpdateContext(config, focus ?? new FocusInfo(null, null));
    return engine;
}

static void ConfigInheritance()
{
    var config = Parse("""
    {
      "enabled": true,
      "global": {
        "pressKeys": true,
        "softKeys": false,
        "touchRing": true,
        "pressureGamma": 2,
        "bindings": { "express.1": "Control+Z", "ring.center": "Space" }
      },
      "apps": {
        "Krita": { "bindings": { "express.1": "E", "soft.1": "" }, "touchRing": false }
      }
    }
    """);

    var input = new FakeInput("Control", "Z", "E", "Space");
    using var engine = Engine(input, config, new FocusInfo("org.kde.krita", "kRiTa"));

    var aux = new AuxReport([true]);
    engine.Process(aux, config, new FocusInfo("org.kde.krita", "kRiTa"));
    Assert(aux.AuxButtons[0] == false, "app binding should suppress the stock express report");
    Assert(input.Events.SequenceEqual(["down:E"]), "app override should replace only express.1");

    var center = new CenterReport(true);
    engine.Process(center, config, new FocusInfo("org.kde.krita", "kRiTa"));
    Assert(center.WheelButtons[0][0], "touchRing=false must preserve the center report");
}

static void RingBindingInheritance()
{
    var config = Parse("""
    {
      "enabled": true,
      "global": {
        "touchRing": true,
        "bindings": {
          "ring.cw": "A",
          "ring.ccw": "B",
          "ring.zoom.cw": "Control+Z",
          "ring.brush.ccw": "LeftBracket"
        }
      },
      "apps": {
        "krita": {
          "bindings": {
            "ring.cw": "C",
            "ring.scroll.cw": "",
            "ring.zoom.cw": "Plus"
          }
        }
      }
    }
    """);

    var effective = config.Resolve(new FocusInfo("krita", null));
    Assert(effective.ActionFor("ring.zoom.cw") == "Plus", "new app binding should win");
    Assert(effective.ActionFor("ring.zoom.ccw") == "Minus", "zoom should use its factory default");
    Assert(effective.ActionFor("ring.brush.cw") == "RightBracket", "brush should use its factory default");
    Assert(effective.ActionFor("ring.brush.ccw") == "LeftBracket", "global brush binding should remain");
    Assert(effective.ActionFor("ring.scroll.cw") == "", "explicit empty new binding must win");
    Assert(effective.ActionFor("ring.scroll.ccw") == "B", "scroll should fall back to effective legacy binding");
}

static void DisabledPassThrough()
{
    var config = Parse("{ \"enabled\": false, \"global\": { \"pressKeys\": true, \"bindings\": { \"express.1\": \"A\" } } }");
    var input = new FakeInput("A");
    using var engine = Engine(input, config);
    var aux = new AuxReport([true]);
    engine.Process(aux, config, new FocusInfo(null, null));
    Assert(aux.AuxButtons[0], "disabled mode must not mutate the report");
    Assert(input.Events.Count == 0, "disabled mode must not send virtual input");
}

static void ExpressAndPenTransitions()
{
    var config = Parse("""
    {
      "enabled": true,
      "global": { "pressKeys": true, "pressureGamma": 2,
        "bindings": { "express.1": "Control+Z", "pen.1": "" } }
    }
    """);
    var input = new FakeInput("Control", "Z");
    using var engine = Engine(input, config);
    var focus = new FocusInfo(null, null);

    var auxDown = new AuxReport([true]);
    engine.Process(auxDown, config, focus);
    Assert(!auxDown.AuxButtons[0], "custom express keys must be hidden from stock OTD bindings");
    Assert(input.Events.SequenceEqual(["down:Control", "down:Z"]), "chord should press all OTD keys");

    var auxUp = new AuxReport([false]);
    engine.Process(auxUp, config, focus);
    Assert(input.Events.SequenceEqual(["down:Control", "down:Z", "up:Control", "up:Z"]), "chord should release all OTD keys");

    var pen = new TabletReport(new Vector2(1000, 1000), 4096, [true, false, true]);
    engine.Process(pen, config, focus);
    Assert(!pen.PenButtons[0] && pen.PenButtons[2], "configured pen switches are suppressed without touching an extra parser bit");
    Assert(pen.Pressure < 3000 && pen.Pressure > 1000, "pressure gamma should be applied only while enabled");
    Assert(input.Events.Count == 4, "empty pen action must not send input");
}

static void RingModes()
{
    var config = Parse("{ \"enabled\": true, \"global\": { \"touchRing\": true, \"bindings\": { \"ring.center\": \"Space\" } } }");
    var input = new FakeInput("Plus", "Minus", "RightBracket", "LeftBracket", "Space");
    var notifier = new FakeRingModeNotifier();
    using var engine = new Hs610ControlsEngine(input, notifier);
    engine.SetTablet(null);
    engine.UpdateContext(config, new FocusInfo(null, null));
    var focus = new FocusInfo(null, null);

    engine.Process(new WheelReport(null), config, focus); // touch lift
    engine.Process(new WheelReport(5), config, focus); // establish position
    engine.Process(new WheelReport(4), config, focus); // clockwise: Canvas Zoom
    engine.Process(new CenterReport(true), config, focus);
    focus = new FocusInfo("krita", null);
    engine.UpdateContext(config, focus);
    engine.Process(new CenterReport(true), config, focus); // held center is not repeated
    engine.Process(new CenterReport(false), config, focus);
    engine.Process(new WheelReport(5), config, focus); // mode transition re-establishes touch
    engine.Process(new WheelReport(4), config, focus); // clockwise: Brush Size
    engine.Process(new CenterReport(true), config, focus);
    engine.Process(new CenterReport(false), config, focus);
    engine.Process(new WheelReport(5), config, focus);
    engine.Process(new WheelReport(6), config, focus); // counter-clockwise: Page Scroll

    Assert(input.Events.SequenceEqual(["down:Plus", "up:Plus", "down:RightBracket", "up:RightBracket", "scroll:120"]), "ring modes should select their configured direction actions");
    Assert(notifier.Modes.SequenceEqual([RingMode.BrushSize, RingMode.PageScroll]), "notifications should start only after center rising edges");
    Assert(engine.CurrentRingMode == RingMode.PageScroll, "mode should remain active after a normal profile/focus reload");

    var reloaded = Parse("{ \"enabled\": true, \"global\": { \"touchRing\": true } }");
    engine.UpdateContext(reloaded, new FocusInfo("krita", null));
    Assert(engine.CurrentRingMode == RingMode.PageScroll, "mode must survive normal context reloads");

    var off = Parse("{ \"enabled\": true, \"global\": { \"touchRing\": false, \"bindings\": { \"ring.center\": \"Space\" } } }");
    var center = new CenterReport(true);
    engine.Process(center, off, focus);
    Assert(center.WheelButtons[0][0], "ring-off mode must preserve stock center behavior");

    engine.Process(new CenterReport(true), config, focus);
    Assert(notifier.Modes.Count == 2, "enabling remapping during a held press must not cycle modes");
    engine.Process(new CenterReport(false), config, focus);
    engine.Process(new CenterReport(true), config, focus);
    Assert(notifier.Modes.Last() == RingMode.CanvasZoom && notifier.Modes.Count == 3, "the next physical press must wrap to Canvas Zoom");
}

static void MouseActions()
{
    var config = Parse("{ \"enabled\": true, \"global\": { \"pressKeys\": true, \"bindings\": { \"express.1\": \"MouseRight\" } } }");
    var input = new FakeInput();
    using var engine = Engine(input, config);
    var focus = new FocusInfo(null, null);
    engine.Process(new AuxReport([true]), config, focus);
    engine.Process(new AuxReport([false]), config, focus);
    Assert(input.Events.SequenceEqual(["down:Right", "up:Right"]), "mouse actions should use OTD mouse button events");
}

static void FocusChangeReleases()
{
    var config = Parse("""
    { "enabled": true, "global": { "pressKeys": true, "bindings": { "express.1": "A" } },
      "apps": { "krita": { "bindings": { "express.1": "E" } } } }
    """);
    var input = new FakeInput("A", "E");
    using var engine = Engine(input, config, new FocusInfo("krita", null));
    var oldFocus = new FocusInfo("krita", null);
    var newFocus = new FocusInfo("org.gnome.Terminal", null);
    engine.Process(new AuxReport([true]), config, oldFocus);
    engine.UpdateContext(config, newFocus);
    Assert(input.Events.SequenceEqual(["down:E", "up:E"]), "focus change must release the app-specific action");
    engine.Process(new AuxReport([true]), config, newFocus);
    Assert(input.Events.SequenceEqual(["down:E", "up:E", "down:A"]), "the next report should use the new app binding");
}

static void SoftZoneSafety()
{
    var config = Parse("""
    { "enabled": true, "global": {
        "softKeys": true,
        "softZones": { "enabled": true, "heightPercent": 6, "armPenButton": 1 },
        "bindings": { "soft.1": "A" }
      } }
    """);
    var input = new FakeInput("A");
    using var engine = Engine(input, config);
    var focus = new FocusInfo(null, null);

    engine.Process(new TabletReport(new Vector2(100, 100), 0, [true, false]), config, focus);
    Assert(input.Events.SequenceEqual(["down:A", "up:A"]), "armed hover in the calibrated strip should pulse soft.1");
    engine.Process(new TabletReport(new Vector2(100, 100), 1, [true, false]), config, focus);
    Assert(input.Events.Count == 2, "pressure-bearing drawing must not trigger soft-zone emulation");
}

static void Assert(bool condition, string message)
{
    if (!condition)
        throw new InvalidOperationException(message);
}

sealed class FakeInput : IInputSink
{
    public FakeInput(params string[] keys)
    {
        SupportedKeys = new HashSet<string>(keys, StringComparer.Ordinal);
    }

    public IReadOnlySet<string> SupportedKeys { get; }
    public List<string> Events { get; } = [];

    public void PressKeys(IReadOnlyList<string> keys)
    {
        Events.AddRange(keys.Select(key => $"down:{key}"));
    }

    public void ReleaseKeys(IReadOnlyList<string> keys)
    {
        Events.AddRange(keys.Select(key => $"up:{key}"));
    }

    public void MouseDown(MouseButton button) => Events.Add($"down:{button}");
    public void MouseUp(MouseButton button) => Events.Add($"up:{button}");
    public void Scroll(int amount) => Events.Add($"scroll:{amount}");
}

sealed class FakeRingModeNotifier : IRingModeNotifier
{
    public List<RingMode> Modes { get; } = [];

    public void Notify(RingMode mode) => Modes.Add(mode);
}

sealed class AuxReport : IAuxReport
{
    public AuxReport(bool[] buttons)
    {
        AuxButtons = buttons;
    }

    public byte[] Raw { get; set; } = [];
    public bool[] AuxButtons { get; set; }
}

sealed class CenterReport : IWheelButtonReport
{
    public CenterReport(bool pressed)
    {
        WheelButtons = [[pressed]];
    }

    public byte[] Raw { get; set; } = [];
    public bool[][] WheelButtons { get; set; }
}

sealed class WheelReport : IAbsoluteWheelReport
{
    public WheelReport(uint? position)
    {
        AnalogPositions = [position];
    }

    public byte[] Raw { get; set; } = [];
    public uint?[] AnalogPositions { get; set; }
}

sealed class TabletReport : ITabletReport
{
    public TabletReport(Vector2 position, uint pressure, bool[] penButtons)
    {
        Position = position;
        Pressure = pressure;
        PenButtons = penButtons;
    }

    public byte[] Raw { get; set; } = [];
    public Vector2 Position { get; set; }
    public uint Pressure { get; set; }
    public bool[] PenButtons { get; set; }
}
