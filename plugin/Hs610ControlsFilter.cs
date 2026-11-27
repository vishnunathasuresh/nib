using System.Diagnostics.CodeAnalysis;
using OpenTabletDriver.Plugin;
using OpenTabletDriver.Plugin.Attributes;
using OpenTabletDriver.Plugin.DependencyInjection;
using OpenTabletDriver.Plugin.Output;
using OpenTabletDriver.Plugin.Platform.Keyboard;
using OpenTabletDriver.Plugin.Platform.Pointer;
using OpenTabletDriver.Plugin.Tablet;

namespace Hs610Controls;

[PluginName("HS610 Controls")]
[SupportedPlatform(PluginPlatform.Linux)]
[DynamicallyAccessedMembers(DynamicallyAccessedMemberTypes.PublicParameterlessConstructor)]
public sealed class Hs610ControlsFilter : IPositionedPipelineElement<IDeviceReport>, IDisposable
{
    [Resolved]
    public IVirtualKeyboard? Keyboard { get; set; }

    [Resolved]
    public IMouseButtonHandler? Mouse { get; set; }

    [Resolved]
    public IMouseScrollHandler? Scroll { get; set; }

    [TabletReference]
    public TabletReference? Tablet { get; set; }

    private Hs610ControlsEngine? _engine;
    private ConfigMonitor? _config;
    private HyprlandFocusTracker? _focus;
    private NotifySendRingModeNotifier? _ringModeNotifier;
    private bool _disposed;

    public PipelinePosition Position => PipelinePosition.PreTransform;

    public event Action<IDeviceReport?>? Emit;

    [OnDependencyLoad]
    public void Initialize()
    {
        if (_engine != null || _disposed)
            return;

        _ringModeNotifier = new NotifySendRingModeNotifier();
        _engine = new Hs610ControlsEngine(new OtdInputSink(Keyboard, Mouse, Scroll), _ringModeNotifier);
        _engine.SetTablet(Tablet);
        _config = new ConfigMonitor();
        _focus = new HyprlandFocusTracker();
        _engine.UpdateContext(_config.Current, _focus.Current);
        _config.Changed += OnConfigChanged;
        _focus.Changed += OnFocusChanged;
        _config.Start();
        _focus.Start();
    }

    public void Consume(IDeviceReport? report)
    {
        if (report != null && _engine != null && _config != null && _focus != null)
        {
            _engine.SetTablet(Tablet);
            _engine.Process(report, _config.Current, _focus.Current);
        }
        Emit?.Invoke(report);
    }

    private void OnConfigChanged(ConfigSnapshot snapshot)
    {
        if (_engine != null && _focus != null)
            _engine.UpdateContext(snapshot, _focus.Current);
    }

    private void OnFocusChanged(FocusInfo focus)
    {
        if (_engine != null && _config != null)
            _engine.UpdateContext(_config.Current, focus);
    }

    public void Dispose()
    {
        if (_disposed)
            return;
        _disposed = true;

        if (_config != null)
            _config.Changed -= OnConfigChanged;
        if (_focus != null)
            _focus.Changed -= OnFocusChanged;
        _config?.Dispose();
        _focus?.Dispose();
        _engine?.Dispose();
        _ringModeNotifier?.Dispose();
        _config = null;
        _focus = null;
        _engine = null;
        _ringModeNotifier = null;
    }
}
