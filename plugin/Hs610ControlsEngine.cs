using OpenTabletDriver.Plugin;
using OpenTabletDriver.Plugin.Tablet;
using OpenTabletDriver.Plugin.Tablet.Wheel;

namespace Hs610Controls;

internal sealed class Hs610ControlsEngine : IDisposable
{
    private const int DefaultRingPositions = 12;
    private const int MaxRelativeWheelBurst = 64;
    private const uint DefaultMaxPressure = 8191;
    private const uint DefaultMaxX = 50800;
    private const uint DefaultMaxY = 31750;

    private readonly object _sync = new();
    private readonly IInputSink _input;
    private readonly IRingModeNotifier _ringModeNotifier;
    private readonly List<HeldAction> _express = [];
    private readonly List<HeldAction> _pen = [];
    private readonly List<int?> _ringPositions = [];

    private TabletReference? _tablet;
    private ConfigSnapshot _config = ConfigSnapshot.Disabled;
    private FocusInfo _focus = new(null, null);
    private EffectiveSettings _settings = ConfigSnapshot.Disabled.Resolve(new(null, null));
    private Dictionary<string, InputAction?> _actions = new(StringComparer.OrdinalIgnoreCase);
    private RingMode _ringMode = RingMode.CanvasZoom;
    private bool _ringCenterDown;
    private int _softZone = -1;
    private uint _maxPressure = DefaultMaxPressure;
    private uint _maxX = DefaultMaxX;
    private uint _maxY = DefaultMaxY;
    private int _ringPositionCount = DefaultRingPositions;
    private int _penButtonCount = BindingKeys.PenCount;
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
        if (ReferenceEquals(_tablet, tablet))
            return;

        lock (_sync)
        {
            if (ReferenceEquals(_tablet, tablet))
                return;

            _tablet = tablet;
            _maxPressure = DefaultMaxPressure;
            _maxX = DefaultMaxX;
            _maxY = DefaultMaxY;
            _ringPositionCount = DefaultRingPositions;
            _penButtonCount = BindingKeys.PenCount;
            _ringPositions.Clear();

            if (tablet?.Properties?.Specifications is not { } specifications)
                return;

            _maxPressure = specifications.Pen?.MaxPressure > 0 ? specifications.Pen.MaxPressure : DefaultMaxPressure;
            _maxX = specifications.Digitizer?.MaxX > 0 ? (uint)specifications.Digitizer.MaxX : DefaultMaxX;
            _maxY = specifications.Digitizer?.MaxY > 0 ? (uint)specifications.Digitizer.MaxY : DefaultMaxY;

            var specPenButtons = specifications.Pen?.ButtonCount ?? 0;
            if (specPenButtons > 0)
                _penButtonCount = checked((int)specPenButtons);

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
            _ringPositions.Clear();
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
                _ringPositions.Clear();
                _softZone = -1;
            }

            if (report is IWheelButtonReport wheelButtonReport)
                ProcessWheelButtonLocked(wheelButtonReport);

            if (!_settings.Enabled)
            {
                ReleaseAllLocked();
                _ringPositions.Clear();
                return;
            }

            if (report is OutOfRangeReport)
            {
                ReleaseAllLocked();
                _ringPositions.Clear();
                _softZone = -1;
                return;
            }

            if (report is ITabletReport tabletReport)
                ProcessTabletLocked(tabletReport);
            if (report is IAuxReport auxReport)
                ProcessAuxLocked(auxReport);
            if (report is IAbsoluteWheelReport absoluteWheelReport)
                ProcessAbsoluteWheelLocked(absoluteWheelReport);
            if (report is IRelativeWheelReport relativeWheelReport)
                ProcessRelativeWheelLocked(relativeWheelReport);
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
        for (var index = 0; index < buttons.Length; index++)
        {
            var key = BindingKeys.Pen(index);
            // Respect the tablet specification's pen button count (e.g. HS610 exposes
            // two official switches while its parser may carry a third bit). If a user
            // explicitly configures pen.N beyond that count, still handle it.
            if (index >= _penButtonCount && !_settings.Bindings.ContainsKey(key))
                continue;

            HandleHeldLocked(EnsureHeldAction(_pen, index), buttons[index], ActionFor(key));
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
        for (var index = 0; index < buttons.Length; index++)
        {
            HandleHeldLocked(EnsureHeldAction(_express, index), buttons[index], ActionFor(BindingKeys.Express(index)));
            copy[index] = false;
        }
        report.AuxButtons = copy;
    }

    private void ProcessWheelButtonLocked(IWheelButtonReport report)
    {
        if (report.WheelButtons is not { Length: > 0 } wheelButtons
            || wheelButtons[0] is not { Length: > 0 } firstWheel)
            return;

        var source = firstWheel[0];
        var pressed = source && !_ringCenterDown;
        _ringCenterDown = source;

        if (!_settings.Enabled || !_settings.TouchRing)
            return;

        if (pressed)
        {
            _ringMode = _ringMode.Next();
            _ringPositions.Clear();
            _ringModeNotifier.Notify(_ringMode);
        }
        var copy = wheelButtons
            .Select(buttons => buttons == null ? [] : (bool[])buttons.Clone())
            .ToArray();
        copy[0][0] = false;
        report.WheelButtons = copy;
    }

    private void ProcessAbsoluteWheelLocked(IAbsoluteWheelReport report)
    {
        if (!_settings.TouchRing || report.AnalogPositions is not { Length: > 0 } positions)
            return;

        var copy = (uint?[])positions.Clone();
        for (var index = 0; index < positions.Length; index++)
        {
            var previous = index < _ringPositions.Count ? _ringPositions[index] : null;
            if (positions[index] is { } current)
            {
                var currentPosition = (int)current;
                if (previous is { } prev)
                    EmitRingDeltaLocked(prev, currentPosition, PositionCountForWheelLocked(index));
                SetRingPositionLocked(index, currentPosition);
            }
            else
            {
                // Null is the touch-lift/idle state (e.g. 0xF0 on HS610).
                SetRingPositionLocked(index, null);
            }

            copy[index] = null;
        }

        report.AnalogPositions = copy;
    }

    private void ProcessRelativeWheelLocked(IRelativeWheelReport report)
    {
        if (!_settings.TouchRing || report.AnalogDeltas is not { Length: > 0 } deltas)
            return;

        var copy = (int[])deltas.Clone();
        for (var index = 0; index < deltas.Length; index++)
        {
            var rawDelta = deltas[index];
            if (rawDelta != 0)
            {
                // Standard relative wheel convention: positive = clockwise, negative = counter-clockwise.
                var direction = rawDelta > 0 ? RingDirection.Clockwise : RingDirection.CounterClockwise;
                var steps = (int)Math.Min(Math.Abs((long)rawDelta), MaxRelativeWheelBurst);
                for (var step = 0; step < steps; step++)
                    PulseLocked(ActionFor(_ringMode.BindingKey(direction)));
            }

            copy[index] = 0;
        }

        report.AnalogDeltas = copy;
    }

    private void EmitRingDeltaLocked(int previous, int current, int positionCount)
    {
        var count = Math.Max(2, positionCount);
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

    private int PositionCountForWheelLocked(int wheelIndex)
    {
        var wheels = _tablet?.Properties?.Specifications?.Wheels;
        if (wheels != null && wheelIndex < wheels.Count && wheels[wheelIndex].AbsoluteWheelMax is { } max)
            return checked((int)max + 1);
        return _ringPositionCount;
    }

    private void SetRingPositionLocked(int wheelIndex, int? position)
    {
        while (_ringPositions.Count <= wheelIndex)
            _ringPositions.Add(null);
        _ringPositions[wheelIndex] = position;
    }

    private void ProcessSoftZoneLocked(ITabletReport report, uint pressure)
    {
        var buttons = report.PenButtons ?? [];
        var armIndex = _settings.SoftZones.ArmPenButton - 1;
        var armed = pressure == 0 && armIndex >= 0 && armIndex < buttons.Length && buttons[armIndex];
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

    private static HeldAction EnsureHeldAction(List<HeldAction> states, int index)
    {
        while (states.Count <= index)
            states.Add(new HeldAction());
        return states[index];
    }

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
