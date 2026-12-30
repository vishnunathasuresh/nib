using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using OpenTabletDriver.Plugin;

namespace Hs610Controls;

internal interface IFocusTracker : IDisposable
{
    FocusInfo Current { get; }
    event Action<FocusInfo>? Changed;
    void Start();
}

internal static class PlatformFocusTracker
{
    public static IFocusTracker Create()
    {
        if (OperatingSystem.IsLinux())
            return new HyprlandFocusTracker();
        if (OperatingSystem.IsWindows())
            return new WindowsFocusTracker();
        if (OperatingSystem.IsMacOS())
            return new MacOsFocusTracker();
        return NullFocusTracker.Instance;
    }

    internal static FocusInfo ParseMacOsFrontmost(string? output)
    {
        if (string.IsNullOrWhiteSpace(output))
            return new FocusInfo(null, null);

        var trimmed = output.Trim();
        var separator = trimmed.LastIndexOf(',');
        if (separator < 0)
            return new FocusInfo(CleanMacOsValue(trimmed), null);

        var name = CleanMacOsValue(trimmed[..separator]);
        var bundleId = CleanMacOsValue(trimmed[(separator + 1)..]);
        return new FocusInfo(name, bundleId);
    }

    private static string? CleanMacOsValue(string value)
    {
        var cleaned = value.Trim();
        if (cleaned.Length == 0 || cleaned.Equals("missing value", StringComparison.OrdinalIgnoreCase))
            return null;
        return cleaned;
    }
}

internal sealed class NullFocusTracker : IFocusTracker
{
    public static NullFocusTracker Instance { get; } = new();

    private NullFocusTracker()
    {
    }

    public FocusInfo Current { get; } = new(null, null);

    public event Action<FocusInfo>? Changed
    {
        add { }
        remove { }
    }

    public void Start()
    {
    }

    public void Dispose()
    {
    }
}

internal sealed class WindowsFocusTracker : IFocusTracker
{
    private readonly CancellationTokenSource _stop = new();
    private readonly object _sync = new();
    private Task? _worker;
    private FocusInfo _current = new(null, null);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    public FocusInfo Current
    {
        get
        {
            lock (_sync)
                return _current;
        }
    }

    public event Action<FocusInfo>? Changed;

    public void Start()
    {
        _worker ??= Task.Run(PollAsync);
    }

    private async Task PollAsync()
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(250));
        try
        {
            Publish(ReadForegroundFocus());
            while (await timer.WaitForNextTickAsync(_stop.Token).ConfigureAwait(false))
                Publish(ReadForegroundFocus());
        }
        catch (OperationCanceledException) when (_stop.IsCancellationRequested)
        {
        }
    }

    private static FocusInfo ReadForegroundFocus()
    {
        try
        {
            var hwnd = GetForegroundWindow();
            if (hwnd == IntPtr.Zero)
                return new FocusInfo(null, null);

            _ = GetWindowThreadProcessId(hwnd, out var processId);
            if (processId == 0 || processId > int.MaxValue)
                return new FocusInfo(null, null);

            using var process = Process.GetProcessById((int)processId);
            return new FocusInfo(process.ProcessName, null);
        }
        catch (Exception ex) when (ex is Win32Exception or UnauthorizedAccessException or ArgumentException or InvalidOperationException)
        {
            return new FocusInfo(null, null);
        }
    }

    private void Publish(FocusInfo next)
    {
        Action<FocusInfo>? changed;
        lock (_sync)
        {
            if (_current.Equals(next))
                return;
            _current = next;
            changed = Changed;
        }
        changed?.Invoke(next);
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
}

internal sealed class MacOsFocusTracker : IFocusTracker
{
    private const string FrontmostScript =
        "tell application \"System Events\" to get {name, bundle identifier} of first application process whose frontmost is true";

    private readonly CancellationTokenSource _stop = new();
    private readonly object _sync = new();
    private Task? _worker;
    private FocusInfo _current = new(null, null);

    public FocusInfo Current
    {
        get
        {
            lock (_sync)
                return _current;
        }
    }

    public event Action<FocusInfo>? Changed;

    public void Start()
    {
        _worker ??= Task.Run(PollAsync);
    }

    private async Task PollAsync()
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(500));
        try
        {
            Publish(await ReadForegroundFocusAsync(_stop.Token).ConfigureAwait(false));
            while (await timer.WaitForNextTickAsync(_stop.Token).ConfigureAwait(false))
                Publish(await ReadForegroundFocusAsync(_stop.Token).ConfigureAwait(false));
        }
        catch (OperationCanceledException) when (_stop.IsCancellationRequested)
        {
        }
    }

    private static async Task<FocusInfo> ReadForegroundFocusAsync(CancellationToken cancellationToken)
    {
        try
        {
            var startInfo = new ProcessStartInfo
            {
                FileName = "osascript",
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                CreateNoWindow = true,
            };
            startInfo.ArgumentList.Add("-e");
            startInfo.ArgumentList.Add(FrontmostScript);

            using var process = Process.Start(startInfo);
            if (process == null)
                return new FocusInfo(null, null);

            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(2));

            try
            {
                var output = await process.StandardOutput.ReadToEndAsync(timeout.Token).ConfigureAwait(false);
                await process.WaitForExitAsync(timeout.Token).ConfigureAwait(false);
                if (process.ExitCode != 0)
                    return new FocusInfo(null, null);
                return PlatformFocusTracker.ParseMacOsFrontmost(output);
            }
            catch (OperationCanceledException)
            {
                try
                {
                    if (!process.HasExited)
                        process.Kill(entireProcessTree: true);
                }
                catch
                {
                }
                if (cancellationToken.IsCancellationRequested)
                    throw;
                return new FocusInfo(null, null);
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex) when (ex is Win32Exception or InvalidOperationException or IOException)
        {
            Log.Write("HS610 Controls", $"macOS focus polling unavailable: {ex.Message}", LogLevel.Debug);
            return new FocusInfo(null, null);
        }
    }

    private void Publish(FocusInfo next)
    {
        Action<FocusInfo>? changed;
        lock (_sync)
        {
            if (_current.Equals(next))
                return;
            _current = next;
            changed = Changed;
        }
        changed?.Invoke(next);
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
}
