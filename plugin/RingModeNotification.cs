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

internal sealed class PlatformRingModeNotifier : IRingModeNotifier, IDisposable
{
    private const string DefaultTitle = "HS610 Controls";
    private readonly Channel<NotificationMessage>? _pending;
    private readonly CancellationTokenSource? _stop;
    private readonly Task? _worker;
    private string _title = DefaultTitle;
    private string? _lastTabletName;

    public PlatformRingModeNotifier(string? tabletName = null)
    {
        SetTabletName(tabletName);
        if (!OperatingSystem.IsLinux() && !OperatingSystem.IsMacOS())
            return;

        _pending = Channel.CreateBounded<NotificationMessage>(
            new BoundedChannelOptions(1)
            {
                FullMode = BoundedChannelFullMode.DropOldest,
                SingleReader = true,
                SingleWriter = false,
            });
        _stop = new CancellationTokenSource();
        _worker = Task.Run(NotifyAsync);
    }

    public void SetTabletName(string? tabletName)
    {
        if (string.Equals(Volatile.Read(ref _lastTabletName), tabletName, StringComparison.Ordinal))
            return;

        var cleaned = string.IsNullOrWhiteSpace(tabletName) ? null : tabletName.Trim();
        var nextTitle = cleaned == null || cleaned.Contains("HS610", StringComparison.OrdinalIgnoreCase)
            ? DefaultTitle
            : $"{cleaned} Controls";
        Volatile.Write(ref _lastTabletName, tabletName);
        Volatile.Write(ref _title, nextTitle);
    }

    public void Notify(RingMode mode)
    {
        if (_pending == null)
            return;
        _pending.Writer.TryWrite(new NotificationMessage(Volatile.Read(ref _title), mode));
    }

    internal static string BuildMacOsNotificationScript(string title, string message)
    {
        return $"display notification \"{EscapeAppleScript(message)}\" with title \"{EscapeAppleScript(title)}\"";
    }

    private static string EscapeAppleScript(string value)
    {
        return value
            .Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("\"", "\\\"", StringComparison.Ordinal)
            .Replace("\r", " ", StringComparison.Ordinal)
            .Replace("\n", " ", StringComparison.Ordinal);
    }

    private async Task NotifyAsync()
    {
        if (_pending == null || _stop == null)
            return;

        try
        {
            await foreach (var notification in _pending.Reader.ReadAllAsync(_stop.Token).ConfigureAwait(false))
            {
                try
                {
                    var startInfo = CreateStartInfo(notification.Title, notification.Mode.DisplayName());
                    if (startInfo == null)
                        continue;

                    using var process = Process.Start(startInfo);
                    if (process == null)
                        continue;
                    await process.WaitForExitAsync(_stop.Token).ConfigureAwait(false);
                }
                catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception or OperationCanceledException)
                {
                    // Notifications are best-effort. A missing user-session bus,
                    // notify-send, or osascript must never affect the report path.
                }
            }
        }
        catch (OperationCanceledException) when (_stop.IsCancellationRequested)
        {
        }
    }

    private static ProcessStartInfo? CreateStartInfo(string title, string message)
    {
        if (OperatingSystem.IsLinux())
        {
            var startInfo = new ProcessStartInfo
            {
                FileName = "notify-send",
                UseShellExecute = false,
                CreateNoWindow = true,
            };
            startInfo.ArgumentList.Add(title);
            startInfo.ArgumentList.Add(message);
            return startInfo;
        }

        if (OperatingSystem.IsMacOS())
        {
            var startInfo = new ProcessStartInfo
            {
                FileName = "osascript",
                UseShellExecute = false,
                CreateNoWindow = true,
            };
            startInfo.ArgumentList.Add("-e");
            startInfo.ArgumentList.Add(BuildMacOsNotificationScript(title, message));
            return startInfo;
        }

        return null;
    }

    public void Dispose()
    {
        _pending?.Writer.TryComplete();
        _stop?.Cancel();
        try
        {
            _worker?.Wait(TimeSpan.FromSeconds(1));
        }
        catch (AggregateException)
        {
        }
        _stop?.Dispose();
    }

    private readonly record struct NotificationMessage(string Title, RingMode Mode);
}
