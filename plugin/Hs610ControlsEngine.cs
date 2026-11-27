using OpenTabletDriver.Plugin;
using OpenTabletDriver.Plugin.Tablet;
using OpenTabletDriver.Plugin.Tablet.Wheel;

namespace Hs610Controls;

internal sealed class Hs610ControlsEngine : IDisposable
{
    private const int DefaultRingPositions = 12;
    private const uint DefaultMaxPressure = 8191;
    private const uint DefaultMaxX = 50800;
    private const uint DefaultMaxY = 31750;

    private readonly object _sync = new();
    private readonly IInputSink _input;
    private readonly IRingModeNotifier _ringModeNotifier;
    private readonly HeldAction[] _express = CreateHeldActions(BindingKeys.ExpressCount);
    private readonly HeldAction[] _pen = CreateHeldActions(BindingKeys.PenCount);

    private ConfigSnapshot _config = ConfigSnapshot.Disabled;
    private FocusInfo _focus = new(null, null);
    private EffectiveSettings _settings = ConfigSnapshot.Disabled.Resolve(new(null, null));
    private Dictionary<string, InputAction?> _actions = new(StringComparer.OrdinalIgnoreCase);
    private int? _ringPosition;
    private RingMode _ringMode = RingMode.CanvasZoom;
    private bool _ringCenterDown;
    private int _softZone = -1;
    private uint _maxPressure = DefaultMaxPressure;
    private uint _maxX = DefaultMaxX;
    private uint _maxY = DefaultMaxY;
    private int _ringPositionCount = DefaultRingPositions;
    private bool _disposed;

    public Hs610ControlsEngine(IInputSink input, IRingModeNotifier? ringModeNotifier = null)
    {
        _input = input;
        _ringModeNotifier = ringModeNotifier ?? NullRingModeNotifier.Instance;
    }

    internal RingMode CurrentRingMode
    {
        get
        {
            lock (_sync)
                return _ringMode;
        }
    }

    public void SetTablet(TabletReference? tablet)
    {
        lock (_sync)
        {
            if (tablet?.Properties.Specifications is not { } specifications)
                return;

            _maxPressure = specifications.Pen.MaxPressure > 0 ? specifications.Pen.MaxPressure : DefaultMaxPressure;
            _maxX = specifications.Digitizer.MaxX > 0 ? (uint)specifications.Digitizer.MaxX : DefaultMaxX;
            _maxY = specifications.Digitizer.MaxY > 0 ? (uint)specifications.Digitizer.MaxY : DefaultMaxY;
            if (specifications.Wheels is { Count: > 0 } && specifications.Wheels[0].AbsoluteWheelMax is { } max)
                _ringPositionCount = checked((int)max + 1);
        }
    }

    public void UpdateContext(ConfigSnapshot config, FocusInfo focus)
    {
        lock (_sync)
        {
            ThrowIfDisposed();
            if (ReferenceEquals(_config, config) && _focus.Equals(focus))
                return;

            ReleaseAllLocked();
            _config = config;
            _focus = focus;
            _settings = config.Resolve(focus);
            _actions = ResolveActions(_settings);
            _ringPosition = null;
            _softZone = -1;
        }
    }

    public void Process(IDeviceReport report, ConfigSnapshot config, FocusInfo focus)
    {
        lock (_sync)
        {
            ThrowIfDisposed();
            if (!ReferenceEquals(_config, config) || !_focus.Equals(focus))
            {
                ReleaseAllLocked();
                _config = config;
                _focus = focus;
                _settings = config.Resolve(focus);
                _actions = ResolveActions(_settings);
                _ringPosition = null;
                _softZone = -1;
            }

            if (report is IWheelButtonReport wheelButtonReport)
                ProcessWheelButtonLocked(wheelButtonReport);

            if (!_settings.Enabled)
            {
                ReleaseAllLocked();
                _ringPosition = null;
                return;
            }

            if (report is OutOfRangeReport)
            {
                ReleaseAllLocked();
                _ringPosition = null;
                _softZone = -1;
                return;
            }

            if (report is ITabletReport tabletReport)
                ProcessTabletLocked(tabletReport);
            if (report is IAuxReport auxReport)
                ProcessAuxLocked(auxReport);
            if (report is IAbsoluteWheelReport absoluteWheelReport)
                ProcessAbsoluteWheelLocked(absoluteWheelReport);
        }
    }

    private void ProcessTabletLocked(ITabletReport report)
    {
        var pressureBeforeGamma = report.Pressure;

        if (_settings.SoftKeys && _settings.SoftZones.Enabled)
            ProcessSoftZoneLocked(report, pressureBeforeGamma);

        if (_settings.PressureGamma != 1 && _maxPressure > 0)
        {
            var normalized = Math.Clamp(report.Pressure / (double)_maxPressure, 0, 1);
            report.Pressure = (uint)Math.Round(Math.Pow(normalized, _settings.PressureGamma) * _maxPressure);
        }

        if (!_settings.PressKeys)
            return;

        var buttons = report.PenButtons ?? [];
        var copy = (bool[])buttons.Clone();
        for (var index = 0; index < Math.Min(BindingKeys.PenCount, buttons.Length); index++)
        {
            HandleHeldLocked(_pen[index], buttons[index], ActionFor(BindingKeys.Pen(index)));
            // HS610's official configuration exposes two pen switches. The
            // parser may carry a third bit; leave it untouched rather than
            // guessing whether a future firmware uses it.
            copy[index] = false;
        }
        report.PenButtons = copy;
    }

    private void ProcessAuxLocked(IAuxReport report)
    {
        if (!_settings.PressKeys)
            return;

        var buttons = report.AuxButtons ?? [];
        var copy = (bool[])buttons.Clone();
        for (var index = 0; index < Math.Min(BindingKeys.ExpressCount, buttons.Length); index++)
        {
            HandleHeldLocked(_express[index], buttons[index], ActionFor(BindingKeys.Express(index)));
            copy[index] = false;
        }
        report.AuxButtons = copy;
    }

    private void ProcessWheelButtonLocked(IWheelButtonReport report)
    {
        if (report.WheelButtons.Length == 0 || report.WheelButtons[0].Length == 0)
            return;

        var source = report.WheelButtons[0][0];
        var pressed = source && !_ringCenterDown;
        _ringCenterDown = source;

        if (!_settings.Enabled || !_settings.TouchRing)
            return;

        if (pressed)
        {
            _ringMode = _ringMode.Next();
            _ringPosition = null;
            _ringModeNotifier.Notify(_ringMode);
        }
        var copy = report.WheelButtons.Select(buttons => (bool[])buttons.Clone()).ToArray();
        copy[0][0] = false;
        report.WheelButtons = copy;
    }

    private void ProcessAbsoluteWheelLocked(IAbsoluteWheelReport report)
    {
        if (!_settings.TouchRing || report.AnalogPositions.Length == 0)
            return;

        var source = report.AnalogPositions[0];
        if (source is { } current)
        {
            var currentPosition = (int)current;
            if (_ringPosition is { } previous)
                EmitRingDeltaLocked(previous, currentPosition);
            _ringPosition = currentPosition;
        }
        else
        {
            // Null is the 0xF0 touch-lift/idle state in the official parser.
            _ringPosition = null;
        }

        var copy = (uint?[])report.AnalogPositions.Clone();
        copy[0] = null;
        report.AnalogPositions = copy;
    }

    private void EmitRingDeltaLocked(int previous, int current)
    {
        var count = Math.Max(2, _ringPositionCount);
        previous = Mod(previous, count);
        current = Mod(current, count);
        var clockwiseSteps = Mod(previous - current, count);
        var counterClockwiseSteps = Mod(current - previous, count);
        if (clockwiseSteps == 0)
            return;

        // HS610 recordings show the reported ring value increasing during the
        // documented counter-clockwise example. Keep this orientation explicit
        // so a future calibration can change one line if a device revision differs.
        var direction = clockwiseSteps <= counterClockwiseSteps
            ? RingDirection.Clockwise
            : RingDirection.CounterClockwise;
        var steps = clockwiseSteps <= counterClockwiseSteps ? clockwiseSteps : counterClockwiseSteps;

        for (var i = 0; i < steps; i++)
            PulseLocked(ActionFor(_ringMode.BindingKey(direction)));
    }

    private void ProcessSoftZoneLocked(ITabletReport report, uint pressure)
    {
        var buttons = report.PenButtons ?? [];
        var armIndex = _settings.SoftZones.ArmPenButton - 1;
        var armed = pressure == 0 && armIndex < buttons.Length && buttons[armIndex];
        var nextZone = -1;
        if (armed && _maxX > 0 && _maxY > 0)
        {
            var zoneHeight = _maxY * (_settings.SoftZones.HeightPercent / 100d);
            if (report.Position.Y >= 0 && report.Position.Y <= zoneHeight)
            {
                nextZone = Math.Clamp((int)(report.Position.X / _maxX * BindingKeys.SoftCount), 0, BindingKeys.SoftCount - 1);
            }
        }

        if (nextZone != _softZone && nextZone >= 0)
            PulseLocked(ActionFor(BindingKeys.Soft(nextZone)));
        _softZone = nextZone;
    }

    private Dictionary<string, InputAction?> ResolveActions(EffectiveSettings settings)
    {
        var actions = new Dictionary<string, InputAction?>(StringComparer.OrdinalIgnoreCase);
        foreach (var (key, raw) in settings.Bindings)
        {
            actions[key] = InputAction.Parse(
                raw,
                _input,
                message => Log.Write("HS610 Controls", $"{key}: {message}", LogLevel.Warning));
        }
        return actions;
    }

    private InputAction? ActionFor(string key) => _actions.TryGetValue(key, out var action) ? action : null;

    private void HandleHeldLocked(HeldAction state, bool isDown, InputAction? action)
    {
        if (isDown == state.IsDown)
            return;

        if (isDown)
        {
            state.IsDown = true;
            state.Action = action;
            state.Action?.Press(_input);
        }
        else
        {
            state.IsDown = false;
            state.Action?.Release(_input);
            state.Action = null;
        }
    }

    private void PulseLocked(InputAction? action)
    {
        if (action == null)
            return;
        action.Press(_input);
        action.Release(_input);
    }

    private void ReleaseAllLocked()
    {
        foreach (var state in _express.Concat(_pen))
        {
            if (!state.IsDown)
                continue;
            state.Action?.Release(_input);
            state.Action = null;
            state.IsDown = false;
        }
    }

    public void Dispose()
    {
        lock (_sync)
        {
            if (_disposed)
                return;
            ReleaseAllLocked();
            _disposed = true;
        }
    }

    private void ThrowIfDisposed()
    {
        if (_disposed)
            throw new ObjectDisposedException(nameof(Hs610ControlsEngine));
    }

    private static HeldAction[] CreateHeldActions(int count) => Enumerable.Range(0, count).Select(_ => new HeldAction()).ToArray();

    private static int Mod(int value, int modulus)
    {
        var result = value % modulus;
        return result < 0 ? result + modulus : result;
    }

    private sealed class HeldAction
    {
        public bool IsDown { get; set; }
        public InputAction? Action { get; set; }
    }
}
