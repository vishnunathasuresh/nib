using System.Diagnostics;
using System.Threading.Channels;

namespace Hs610Controls;

internal enum RingMode
{
    CanvasZoom,
    BrushSize,
    PageScroll,
}

internal enum RingDirection
{
    Clockwise,
    CounterClockwise,
}

internal static class RingModeExtensions
{
    public static RingMode Next(this RingMode mode) => mode switch
    {
        RingMode.CanvasZoom => RingMode.BrushSize,
        RingMode.BrushSize => RingMode.PageScroll,
        _ => RingMode.CanvasZoom,
    };

    public static string DisplayName(this RingMode mode) => mode switch
    {
        RingMode.CanvasZoom => "Canvas Zoom",
        RingMode.BrushSize => "Brush Size",
        _ => "Page Scroll",
    };

    public static string BindingKey(this RingMode mode, RingDirection direction)
    {
        var suffix = direction == RingDirection.Clockwise ? "cw" : "ccw";
        return mode switch
        {
            RingMode.CanvasZoom => $"ring.zoom.{suffix}",
            RingMode.BrushSize => $"ring.brush.{suffix}",
            _ => $"ring.scroll.{suffix}",
        };
    }
}

internal interface IRingModeNotifier
{
    void Notify(RingMode mode);
}

internal sealed class NullRingModeNotifier : IRingModeNotifier
{
    public static NullRingModeNotifier Instance { get; } = new();

    private NullRingModeNotifier()
    {
    }

    public void Notify(RingMode mode)
    {
    }
}

internal sealed class NotifySendRingModeNotifier : IRingModeNotifier, IDisposable
{
    private const string Title = "HS610 Controls";
    private readonly Channel<RingMode> _pending = Channel.CreateBounded<RingMode>(
        new BoundedChannelOptions(1)
        {
            FullMode = BoundedChannelFullMode.DropOldest,
            SingleReader = true,
            SingleWriter = false,
        });
    private readonly CancellationTokenSource _stop = new();
    private readonly Task _worker;

    public NotifySendRingModeNotifier()
    {
        _worker = Task.Run(NotifyAsync);
    }

    public void Notify(RingMode mode)
    {
        _pending.Writer.TryWrite(mode);
    }

    private async Task NotifyAsync()
    {
        try
        {
            await foreach (var mode in _pending.Reader.ReadAllAsync(_stop.Token).ConfigureAwait(false))
            {
                try
                {
                    var startInfo = new ProcessStartInfo
                    {
                        FileName = "notify-send",
                        UseShellExecute = false,
                        CreateNoWindow = true,
                    };
                    startInfo.ArgumentList.Add(Title);
                    startInfo.ArgumentList.Add(mode.DisplayName());
                    using var process = Process.Start(startInfo);
                    if (process == null)
                        continue;
                    await process.WaitForExitAsync(_stop.Token).ConfigureAwait(false);
                }
                catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception or OperationCanceledException)
                {
                    // Notifications are best-effort. A missing user-session bus or
                    // notify-send must never affect the report path.
                }
            }
        }
        catch (OperationCanceledException) when (_stop.IsCancellationRequested)
        {
        }
    }

    public void Dispose()
    {
        _pending.Writer.TryComplete();
        _stop.Cancel();
        try
        {
            _worker.Wait(TimeSpan.FromSeconds(1));
        }
        catch (AggregateException)
        {
        }
        _stop.Dispose();
    }
}
