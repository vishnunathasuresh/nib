using System.Globalization;
using System.Text.Json;
using OpenTabletDriver.Plugin;

namespace Hs610Controls;

internal static class BindingKeys
{
    public const int ExpressCount = 12;
    public const int PenCount = 2;
    public const int SoftCount = 16;

    public static string Express(int index) => $"express.{index + 1}";
    public static string Pen(int index) => $"pen.{index + 1}";
    public static string Soft(int index) => $"soft.{index + 1}";

    public const string RingZoomClockwise = "ring.zoom.cw";
    public const string RingZoomCounterClockwise = "ring.zoom.ccw";
    public const string RingBrushClockwise = "ring.brush.cw";
    public const string RingBrushCounterClockwise = "ring.brush.ccw";
    public const string RingScrollClockwise = "ring.scroll.cw";
    public const string RingScrollCounterClockwise = "ring.scroll.ccw";
}

internal sealed class FocusInfo : IEquatable<FocusInfo>
{
    public FocusInfo(string? clientClass, string? initialClass)
    {
        ClientClass = Clean(clientClass);
        InitialClass = Clean(initialClass);
    }

    public string? ClientClass { get; }
    public string? InitialClass { get; }

    public bool Equals(FocusInfo? other)
    {
        return other != null
            && string.Equals(ClientClass, other.ClientClass, StringComparison.OrdinalIgnoreCase)
            && string.Equals(InitialClass, other.InitialClass, StringComparison.OrdinalIgnoreCase);
    }

    public override bool Equals(object? obj) => obj is FocusInfo other && Equals(other);

    public override int GetHashCode() => HashCode.Combine(
        ClientClass?.ToUpperInvariant(),
        InitialClass?.ToUpperInvariant());

    private static string? Clean(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}

internal sealed class SettingsOverride
{
    public bool? PressKeys { get; set; }
    public bool? SoftKeys { get; set; }
    public bool? TouchRing { get; set; }
    public double? PressureGamma { get; set; }
    public Dictionary<string, string> Bindings { get; } = new(StringComparer.OrdinalIgnoreCase);
}

internal sealed class SoftZoneSettings
{
    public static SoftZoneSettings Disabled { get; } = new(false, 6, 1);

    public SoftZoneSettings(bool enabled, double heightPercent, int armPenButton)
    {
        Enabled = enabled;
        HeightPercent = Math.Clamp(heightPercent, 1, 20);
        ArmPenButton = Math.Clamp(armPenButton, 1, BindingKeys.PenCount);
    }

    public bool Enabled { get; }
    public double HeightPercent { get; }
    public int ArmPenButton { get; }
}

internal sealed class EffectiveSettings
{
    public EffectiveSettings(
        bool enabled,
        bool pressKeys,
        bool softKeys,
        bool touchRing,
        double pressureGamma,
        Dictionary<string, string> bindings,
        SoftZoneSettings softZones)
    {
        Enabled = enabled;
        PressKeys = pressKeys;
        SoftKeys = softKeys;
        TouchRing = touchRing;
        PressureGamma = pressureGamma;
        Bindings = bindings;
        SoftZones = softZones;
    }

    public bool Enabled { get; }
    public bool PressKeys { get; }
    public bool SoftKeys { get; }
    public bool TouchRing { get; }
    public double PressureGamma { get; }
    public IReadOnlyDictionary<string, string> Bindings { get; }
    public SoftZoneSettings SoftZones { get; }

    public string ActionFor(string key) => Bindings.TryGetValue(key, out var action) ? action : string.Empty;
}

internal sealed class ConfigSnapshot
{
    private ConfigSnapshot(bool enabled, SettingsOverride global, Dictionary<string, SettingsOverride> apps, SoftZoneSettings softZones)
    {
        Enabled = enabled;
        Global = global;
        Apps = apps;
        SoftZones = softZones;
    }

    public static ConfigSnapshot Disabled { get; } = new(
        false,
        new SettingsOverride(),
        new Dictionary<string, SettingsOverride>(StringComparer.OrdinalIgnoreCase),
        SoftZoneSettings.Disabled);

    public bool Enabled { get; }
    public SettingsOverride Global { get; }
    public IReadOnlyDictionary<string, SettingsOverride> Apps { get; }
    public SoftZoneSettings SoftZones { get; }

    public EffectiveSettings Resolve(FocusInfo focus)
    {
        SettingsOverride? app = null;
        if (focus.ClientClass != null && Apps.TryGetValue(focus.ClientClass, out var classOverride))
            app = classOverride;
        else if (focus.InitialClass != null && Apps.TryGetValue(focus.InitialClass, out var initialClassOverride))
            app = initialClassOverride;

        var bindings = new Dictionary<string, string>(Global.Bindings, StringComparer.OrdinalIgnoreCase);
        if (app != null)
        {
            foreach (var (key, action) in app.Bindings)
                bindings[key] = action;
        }

        SetEffectiveBinding(
            bindings,
            BindingKeys.RingZoomClockwise,
            ResolveBinding(app, Global, BindingKeys.RingZoomClockwise) ?? "Plus");
        SetEffectiveBinding(
            bindings,
            BindingKeys.RingZoomCounterClockwise,
            ResolveBinding(app, Global, BindingKeys.RingZoomCounterClockwise) ?? "Minus");
        SetEffectiveBinding(
            bindings,
            BindingKeys.RingBrushClockwise,
            ResolveBinding(app, Global, BindingKeys.RingBrushClockwise) ?? "RightBracket");
        SetEffectiveBinding(
            bindings,
            BindingKeys.RingBrushCounterClockwise,
            ResolveBinding(app, Global, BindingKeys.RingBrushCounterClockwise) ?? "LeftBracket");
        SetEffectiveBinding(
            bindings,
            BindingKeys.RingScrollClockwise,
            ResolveBinding(app, Global, BindingKeys.RingScrollClockwise)
                ?? ResolveBinding(app, Global, "ring.cw")
                ?? "ScrollUp");
        SetEffectiveBinding(
            bindings,
            BindingKeys.RingScrollCounterClockwise,
            ResolveBinding(app, Global, BindingKeys.RingScrollCounterClockwise)
                ?? ResolveBinding(app, Global, "ring.ccw")
                ?? "ScrollDown");

        return new EffectiveSettings(
            Enabled,
            app?.PressKeys ?? Global.PressKeys ?? false,
            app?.SoftKeys ?? Global.SoftKeys ?? false,
            app?.TouchRing ?? Global.TouchRing ?? false,
            app?.PressureGamma ?? Global.PressureGamma ?? 1,
            bindings,
            SoftZones);
    }

    public static bool TryParse(string json, out ConfigSnapshot snapshot, out string error)
    {
        snapshot = Disabled;
        error = string.Empty;

        try
        {
            using var document = JsonDocument.Parse(json, new JsonDocumentOptions
            {
                AllowTrailingCommas = false,
                CommentHandling = JsonCommentHandling.Disallow,
                MaxDepth = 32,
            });

            if (document.RootElement.ValueKind != JsonValueKind.Object)
                throw new FormatException("The configuration root must be an object.");

            var enabled = ReadOptionalBool(document.RootElement, "enabled") ?? false;
            var global = new SettingsOverride();
            if (document.RootElement.TryGetProperty("global", out var globalElement))
                ReadOverride(globalElement, global, "global");

            var apps = new Dictionary<string, SettingsOverride>(StringComparer.OrdinalIgnoreCase);
            if (document.RootElement.TryGetProperty("apps", out var appsElement))
            {
                Require(appsElement, JsonValueKind.Object, "apps");
                foreach (var app in appsElement.EnumerateObject())
                {
                    if (string.IsNullOrWhiteSpace(app.Name))
                        throw new FormatException("App keys must not be empty.");

                    var appOverride = new SettingsOverride();
                    ReadOverride(app.Value, appOverride, $"apps.{app.Name}");
                    apps[app.Name] = appOverride;
                }
            }

            var softZones = ReadSoftZones(document.RootElement);
            snapshot = new ConfigSnapshot(enabled, global, apps, softZones);
            return true;
        }
        catch (Exception ex) when (ex is FormatException or JsonException or InvalidOperationException)
        {
            error = ex.Message;
            return false;
        }
    }

    private static SoftZoneSettings ReadSoftZones(JsonElement root)
    {
        // The base JSON shape does not need this optional object. It exists only
        // for the explicitly opt-in, pressure-safe pen-zone fallback documented in
        // IMPLEMENTATION_NOTES.md.
        if (!root.TryGetProperty("global", out var globalObject)
            || globalObject.ValueKind != JsonValueKind.Object
            || !globalObject.TryGetProperty("softZones", out var softZonesElement))
            return SoftZoneSettings.Disabled;

        Require(softZonesElement, JsonValueKind.Object, "global.softZones");
        var enabled = ReadOptionalBool(softZonesElement, "enabled") ?? false;
        var height = ReadOptionalDouble(softZonesElement, "heightPercent") ?? 6;
        var armPen = ReadOptionalInt(softZonesElement, "armPenButton") ?? 1;
        if (!double.IsFinite(height) || height <= 0)
            throw new FormatException("global.softZones.heightPercent must be a positive number.");
        if (armPen is < 1 or > BindingKeys.PenCount)
            throw new FormatException($"global.softZones.armPenButton must be between 1 and {BindingKeys.PenCount}.");

        return new SoftZoneSettings(enabled, height, armPen);
    }

    private static void ReadOverride(JsonElement element, SettingsOverride target, string path)
    {
        Require(element, JsonValueKind.Object, path);
        target.PressKeys = ReadOptionalBool(element, "pressKeys");
        target.SoftKeys = ReadOptionalBool(element, "softKeys");
        target.TouchRing = ReadOptionalBool(element, "touchRing");
        target.PressureGamma = ReadOptionalDouble(element, "pressureGamma");
        if (target.PressureGamma is { } gamma && (!double.IsFinite(gamma) || gamma <= 0))
            throw new FormatException($"{path}.pressureGamma must be a positive number.");

        if (!element.TryGetProperty("bindings", out var bindingsElement))
            return;

        Require(bindingsElement, JsonValueKind.Object, $"{path}.bindings");
        foreach (var binding in bindingsElement.EnumerateObject())
        {
            var normalized = binding.Name.ToLowerInvariant();
            if (!IsKnownBinding(normalized))
                continue;
            Require(binding.Value, JsonValueKind.String, $"{path}.bindings.{binding.Name}");
            target.Bindings[normalized] = binding.Value.GetString() ?? string.Empty;
        }
    }

    private static bool IsKnownBinding(string key)
    {
        if (key.StartsWith("express.", StringComparison.Ordinal))
            return TryIndex(key, "express.", BindingKeys.ExpressCount);
        if (key.StartsWith("pen.", StringComparison.Ordinal))
            return TryIndex(key, "pen.", BindingKeys.PenCount);
        if (key.StartsWith("soft.", StringComparison.Ordinal))
            return TryIndex(key, "soft.", BindingKeys.SoftCount);
        return key is "ring.cw"
            or "ring.ccw"
            or "ring.center"
            or BindingKeys.RingZoomClockwise
            or BindingKeys.RingZoomCounterClockwise
            or BindingKeys.RingBrushClockwise
            or BindingKeys.RingBrushCounterClockwise
            or BindingKeys.RingScrollClockwise
            or BindingKeys.RingScrollCounterClockwise;
    }

    private static string? ResolveBinding(
        SettingsOverride? app,
        SettingsOverride global,
        string key)
    {
        if (app?.Bindings.TryGetValue(key, out var appValue) == true)
            return appValue;
        if (global.Bindings.TryGetValue(key, out var globalValue))
            return globalValue;
        return null;
    }

    private static void SetEffectiveBinding(Dictionary<string, string> bindings, string key, string value)
    {
        var existing = bindings.Keys.FirstOrDefault(candidate =>
            candidate.Equals(key, StringComparison.OrdinalIgnoreCase));
        bindings[existing ?? key] = value;
    }

    private static bool TryIndex(string key, string prefix, int count)
    {
        return int.TryParse(key[prefix.Length..], NumberStyles.None, CultureInfo.InvariantCulture, out var index)
            && index is >= 1 and <= 16
            && index <= count;
    }

    private static bool? ReadOptionalBool(JsonElement element, string property)
    {
        if (!element.TryGetProperty(property, out var value))
            return null;
        Require(value, JsonValueKind.True, property, JsonValueKind.False);
        return value.GetBoolean();
    }

    private static double? ReadOptionalDouble(JsonElement element, string property)
    {
        if (!element.TryGetProperty(property, out var value))
            return null;
        if (value.ValueKind != JsonValueKind.Number || !value.TryGetDouble(out var result))
            throw new FormatException($"{property} must be a number.");
        return result;
    }

    private static int? ReadOptionalInt(JsonElement element, string property)
    {
        if (!element.TryGetProperty(property, out var value))
            return null;
        if (value.ValueKind != JsonValueKind.Number || !value.TryGetInt32(out var result))
            throw new FormatException($"{property} must be an integer.");
        return result;
    }

    private static void Require(JsonElement value, JsonValueKind expected, string path, params JsonValueKind[] alsoExpected)
    {
        if (value.ValueKind == expected || alsoExpected.Contains(value.ValueKind))
            return;
        throw new FormatException($"{path} has an invalid JSON type.");
    }
}

internal sealed class ConfigMonitor : IDisposable
{
    private readonly string _path;
    private readonly CancellationTokenSource _stop = new();
    private readonly object _sync = new();
    private Task? _worker;
    private FileStamp? _lastAttempted;
    private ConfigSnapshot _current = ConfigSnapshot.Disabled;

    public ConfigMonitor(string? path = null)
    {
        _path = path ?? ResolveDefaultPath();
        TryLoad(force: true);
    }

    public ConfigSnapshot Current
    {
        get
        {
            lock (_sync)
                return _current;
        }
    }

    public event Action<ConfigSnapshot>? Changed;

    public void Start()
    {
        _worker ??= Task.Run(WatchAsync);
    }

    private async Task WatchAsync()
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(250));
        try
        {
            while (await timer.WaitForNextTickAsync(_stop.Token).ConfigureAwait(false))
                TryLoad(force: false);
        }
        catch (OperationCanceledException) when (_stop.IsCancellationRequested)
        {
        }
    }

    private void TryLoad(bool force)
    {
        FileStamp stamp;
        try
        {
            var info = new FileInfo(_path);
            stamp = info.Exists
                ? new FileStamp(info.LastWriteTimeUtc.Ticks, info.Length)
                : new FileStamp(0, 0);
        }
        catch
        {
            return;
        }

        lock (_sync)
        {
            if (!force && _lastAttempted == stamp)
                return;
            _lastAttempted = stamp;
        }

        if (!stamp.Exists)
        {
            Publish(ConfigSnapshot.Disabled);
            return;
        }

        string json;
        try
        {
            json = ReadWithRetries(_path);
        }
        catch
        {
            return;
        }

        if (ConfigSnapshot.TryParse(json, out var parsed, out var error))
        {
            Publish(parsed);
        }
        else
        {
            Log.Write("HS610 Controls", $"Ignoring invalid config '{_path}': {error}", LogLevel.Warning);
        }
    }

    private void Publish(ConfigSnapshot snapshot)
    {
        Action<ConfigSnapshot>? changed;
        lock (_sync)
        {
            if (ReferenceEquals(_current, snapshot))
                return;
            _current = snapshot;
            changed = Changed;
        }
        changed?.Invoke(snapshot);
    }

    private static string ReadWithRetries(string path)
    {
        Exception? last = null;
        for (var attempt = 0; attempt < 3; attempt++)
        {
            try
            {
                using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                using var reader = new StreamReader(stream);
                return reader.ReadToEnd();
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                last = ex;
                Thread.Sleep(5);
            }
        }
        throw last ?? new IOException("Could not read configuration.");
    }

    private static string ResolveDefaultPath()
    {
        var configHome = Environment.GetEnvironmentVariable("XDG_CONFIG_HOME");
        if (string.IsNullOrWhiteSpace(configHome))
        {
            var home = Environment.GetEnvironmentVariable("HOME")
                ?? Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            configHome = Path.Combine(home, ".config");
        }
        return Path.Combine(configHome, "hs610-controls", "settings.json");
    }

    public void Dispose()
    {
        _stop.Cancel();
        try
        {
            _worker?.Wait(TimeSpan.FromSeconds(1));
        }
        catch (AggregateException)
        {
        }
        _stop.Dispose();
    }

    private readonly record struct FileStamp(long LastWriteTicks, long Length)
    {
        public bool Exists => LastWriteTicks != 0 || Length != 0;
    }
}
