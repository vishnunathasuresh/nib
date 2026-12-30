using System.Numerics;
using System.Reflection;
using Hs610Controls;
using OpenTabletDriver.Plugin;
using OpenTabletDriver.Plugin.Attributes;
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
    ("supported platform attribute targets Windows, Linux, and macOS", SupportedPlatformsAttribute),
    ("cross-platform config path resolution and per-tablet slug fallback", CrossPlatformConfigPaths),
    ("arbitrary aux button counts press, release, and suppress beyond 12", ArbitraryAuxButtons),
    ("arbitrary pen button counts respect tablet specs and explicit bindings", ArbitraryPenButtons),
    ("relative wheel reports emit mode-aware deltas and suppress stock events", RelativeWheelReports),
    ("multi-wheel absolute reports track each wheel independently", MultiAbsoluteWheels),
    ("macOS focus parser and notification script escaping are safe", MacOsHelpers),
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

static void SupportedPlatformsAttribute()
{
    var attr = typeof(Hs610ControlsFilter).GetCustomAttribute<SupportedPlatformAttribute>();
    Assert(attr != null, "SupportedPlatformAttribute must be present");
    var expected = PluginPlatform.Windows | PluginPlatform.Linux | PluginPlatform.MacOS;
    Assert((attr!.Platform & expected) == expected, $"expected Windows|Linux|MacOS, got {attr.Platform}");
}

static void CrossPlatformConfigPaths()
{
    Assert(ConfigMonitor.SlugifyTabletName("Huion HS610") == "huion-hs610", "HS610 slug mismatch");
    Assert(ConfigMonitor.SlugifyTabletName("Wacom Intuos Pro (M)") == "wacom-intuos-pro-m", "punctuation slug mismatch");
    Assert(ConfigMonitor.SlugifyTabletName("   XP-Pen  Deco 01 V2!! ") == "xp-pen-deco-01-v2", "whitespace/punctuation slug mismatch");
    Assert(ConfigMonitor.SlugifyTabletName("!!!") == string.Empty, "symbol-only name should yield empty slug");

    // Linux: XDG_CONFIG_HOME overrides HOME, prefers per-tablet then falls back to hs610-controls
    var linuxEnv = new Dictionary<string, string?> { ["XDG_CONFIG_HOME"] = "/tmp/xdg", ["HOME"] = "/home/alex" };
    var linuxCandidates = ConfigMonitor.GetCandidatePaths("Wacom Intuos Pro", ConfigPlatform.Linux, k => linuxEnv.GetValueOrDefault(k), "/home/alex");
    Assert(
        linuxCandidates.SequenceEqual([
            "/tmp/xdg/tablet-controls/wacom-intuos-pro/settings.json",
            "/tmp/xdg/hs610-controls/settings.json",
        ]),
        $"unexpected Linux candidates: {string.Join(", ", linuxCandidates)}");
    Assert(
        ConfigMonitor.ResolvePath(
            "Wacom Intuos Pro",
            ConfigPlatform.Linux,
            k => linuxEnv.GetValueOrDefault(k),
            "/home/alex",
            path => path == "/tmp/xdg/hs610-controls/settings.json") == "/tmp/xdg/hs610-controls/settings.json",
        "Linux should fall back to legacy hs610-controls path when per-tablet file is absent");

    var linuxHomeCandidates = ConfigMonitor.GetCandidatePaths(null, ConfigPlatform.Linux, k => k == "HOME" ? "/home/alex" : null, "/home/alex");
    Assert(
        linuxHomeCandidates.SequenceEqual(["/home/alex/.config/hs610-controls/settings.json"]),
        $"unexpected Linux HOME fallback: {string.Join(", ", linuxHomeCandidates)}");

    // macOS: Application Support first, then ~/.config fallback (both per-tablet then legacy)
    var macCandidates = ConfigMonitor.GetCandidatePaths("Huion HS610", ConfigPlatform.MacOS, k => k == "HOME" ? "/Users/alex" : null, "/Users/alex");
    Assert(
        macCandidates.SequenceEqual([
            "/Users/alex/Library/Application Support/tablet-controls/huion-hs610/settings.json",
            "/Users/alex/.config/tablet-controls/huion-hs610/settings.json",
            "/Users/alex/Library/Application Support/hs610-controls/settings.json",
            "/Users/alex/.config/hs610-controls/settings.json",
        ]),
        $"unexpected macOS candidates: {string.Join(", ", macCandidates)}");
    Assert(
        ConfigMonitor.ResolvePath(
            "Huion HS610",
            ConfigPlatform.MacOS,
            k => k == "HOME" ? "/Users/alex" : null,
            "/Users/alex",
            path => path == "/Users/alex/.config/hs610-controls/settings.json") == "/Users/alex/.config/hs610-controls/settings.json",
        "macOS should fall back to ~/.config/hs610-controls/settings.json");

    // Windows: %APPDATA% first, then UserProfile\AppData\Roaming
    var winCandidates = ConfigMonitor.GetCandidatePaths("XP-Pen Deco", ConfigPlatform.Windows, k => k == "APPDATA" ? @"C:\Users\alex\AppData\Roaming" : null, @"C:\Users\alex");
    Assert(
        winCandidates.SequenceEqual([
            @"C:\Users\alex\AppData\Roaming\tablet-controls\xp-pen-deco\settings.json",
            @"C:\Users\alex\AppData\Roaming\hs610-controls\settings.json",
        ]),
        $"unexpected Windows candidates: {string.Join(", ", winCandidates)}");
    var winFallback = ConfigMonitor.GetCandidatePaths(null, ConfigPlatform.Windows, _ => null, @"C:\Users\alex");
    Assert(
        winFallback.SequenceEqual([@"C:\Users\alex\AppData\Roaming\hs610-controls\settings.json"]),
        $"unexpected Windows fallback candidates: {string.Join(", ", winFallback)}");
}

static void ArbitraryAuxButtons()
{
    var config = Parse("""
    {
      "enabled": true,
      "global": {
        "pressKeys": true,
        "bindings": { "express.1": "A", "express.17": "B", "express.20": "C" }
      }
    }
    """);
    var input = new FakeInput("A", "B", "C");
    using var engine = Engine(input, config);
    var focus = new FocusInfo(null, null);

    var downButtons = new bool[20];
    downButtons[0] = true;
    downButtons[16] = true;
    downButtons[19] = true;
    var downReport = new AuxReport(downButtons);
    engine.Process(downReport, config, focus);
    Assert(downReport.AuxButtons.All(pressed => !pressed), "all 20 aux buttons must be suppressed");
    Assert(input.Events.SequenceEqual(["down:A", "down:B", "down:C"]), "express.1, express.17, and express.20 must press");

    var upReport = new AuxReport(new bool[20]);
    engine.Process(upReport, config, focus);
    Assert(input.Events.SequenceEqual(["down:A", "down:B", "down:C", "up:A", "up:B", "up:C"]), "express.1, express.17, and express.20 must release");
}

static void ArbitraryPenButtons()
{
    var config = Parse("""
    {
      "enabled": true,
      "global": {
        "pressKeys": true,
        "softKeys": true,
        "softZones": { "enabled": true, "heightPercent": 10, "armPenButton": 3 },
        "bindings": { "pen.3": "E", "soft.1": "S" }
      }
    }
    """);
    var input = new FakeInput("E", "S");
    using var engine = Engine(input, config);
    engine.SetTablet(new TabletReference
    {
        Properties = new TabletConfiguration
        {
            Name = "Wacom Pro Pen 3 Test",
            DigitizerIdentifiers = [],
            Specifications = new TabletSpecifications
            {
                Digitizer = new DigitizerSpecifications { MaxX = 10000, MaxY = 10000 },
                Pen = new PenSpecifications { MaxPressure = 8191, ButtonCount = 3 },
            },
        },
    });
    var focus = new FocusInfo(null, null);

    var pen = new TabletReport(new Vector2(100, 100), 0, [false, false, true, true]);
    engine.Process(pen, config, focus);
    Assert(!pen.PenButtons[0] && !pen.PenButtons[1] && !pen.PenButtons[2] && pen.PenButtons[3],
        "tablet spec with 3 pen buttons must suppress indices 0..2 and preserve extra bit 3");
    Assert(input.Events.SequenceEqual(["down:S", "up:S", "down:E"]),
        "pen button 3 should both arm soft-zone hover and emit its configured binding");
}

static void RelativeWheelReports()
{
    var config = Parse("""
    {
      "enabled": true,
      "global": { "touchRing": true }
    }
    """);
    var input = new FakeInput("Plus", "Minus", "RightBracket", "LeftBracket");
    using var engine = Engine(input, config);
    var focus = new FocusInfo(null, null);

    var cw = new RelativeWheelReport([2]);
    engine.Process(cw, config, focus);
    Assert(cw.AnalogDeltas[0] == 0, "relative wheel delta must be suppressed");
    Assert(input.Events.SequenceEqual(["down:Plus", "up:Plus", "down:Plus", "up:Plus"]), "positive delta should pulse clockwise twice");

    input.Events.Clear();
    var ccw = new RelativeWheelReport([-1]);
    engine.Process(ccw, config, focus);
    Assert(ccw.AnalogDeltas[0] == 0, "negative relative wheel delta must be suppressed");
    Assert(input.Events.SequenceEqual(["down:Minus", "up:Minus"]), "negative delta should pulse counter-clockwise once");

    // Ensure int.MinValue does not throw OverflowException and is clamped to burst limit.
    input.Events.Clear();
    var extreme = new RelativeWheelReport([int.MinValue]);
    engine.Process(extreme, config, focus);
    Assert(extreme.AnalogDeltas[0] == 0, "extreme delta must be suppressed");
    Assert(input.Events.Count == 128, $"extreme delta should be capped to 64 pulses (128 down/up events), got {input.Events.Count}");
}

static void MultiAbsoluteWheels()
{
    var config = Parse("""
    {
      "enabled": true,
      "global": { "touchRing": true }
    }
    """);
    var input = new FakeInput("Plus", "Minus");
    using var engine = Engine(input, config);
    var focus = new FocusInfo(null, null);

    var seed = new MultiWheelReport([5, 2]);
    engine.Process(seed, config, focus);
    Assert(seed.AnalogPositions.All(p => p == null), "all absolute wheel positions must be suppressed");
    Assert(input.Events.Count == 0, "initial touch on both wheels must not emit deltas");

    var move = new MultiWheelReport([4, 3]); // wheel 0 CW (+), wheel 1 CCW (-)
    engine.Process(move, config, focus);
    Assert(input.Events.SequenceEqual(["down:Plus", "up:Plus", "down:Minus", "up:Minus"]), "each wheel must track its own previous position independently");
}

static void MacOsHelpers()
{
    var normal = PlatformFocusTracker.ParseMacOsFrontmost("Krita, org.kde.krita\n");
    Assert(normal.ClientClass == "Krita" && normal.InitialClass == "org.kde.krita", "normal macOS output should parse name and bundle ID");

    var withComma = PlatformFocusTracker.ParseMacOsFrontmost("Foo, Bar App, com.example.foobar");
    Assert(withComma.ClientClass == "Foo, Bar App" && withComma.InitialClass == "com.example.foobar", "comma in app name should split on last comma");

    var missingBundle = PlatformFocusTracker.ParseMacOsFrontmost("Preview, missing value");
    Assert(missingBundle.ClientClass == "Preview" && missingBundle.InitialClass == null, "missing value should become null");

    var script = PlatformRingModeNotifier.BuildMacOsNotificationScript("My \"Tab\" \\ 1", "Brush\nSize");
    Assert(script == "display notification \"Brush Size\" with title \"My \\\"Tab\\\" \\\\ 1\"", $"unexpected AppleScript: {script}");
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

sealed class MultiWheelReport : IAbsoluteWheelReport
{
    public MultiWheelReport(uint?[] positions)
    {
        AnalogPositions = positions;
    }

    public byte[] Raw { get; set; } = [];
    public uint?[] AnalogPositions { get; set; }
}

sealed class RelativeWheelReport : IRelativeWheelReport
{
    public RelativeWheelReport(int[] deltas)
    {
        AnalogDeltas = deltas;
    }

    public byte[] Raw { get; set; } = [];
    public int[] AnalogDeltas { get; set; }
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
