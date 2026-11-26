using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using OpenTabletDriver.Plugin;

namespace Hs610Controls;

internal sealed class HyprlandFocusTracker : IDisposable
{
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
        _worker ??= Task.Run(RunAsync);
    }

    private async Task RunAsync()
    {
        var socketPaths = GetSocketPaths();
        if (socketPaths == null)
        {
            Log.Write("HS610 Controls", "Hyprland socket paths are unavailable; using global settings.", LogLevel.Debug);
            return;
        }

        while (!_stop.IsCancellationRequested)
        {
            try
            {
                Publish(await ReadActiveWindowAsync(socketPaths.Value.Command, _stop.Token).ConfigureAwait(false));
                await ListenForEventsAsync(socketPaths.Value.Events, socketPaths.Value.Command, _stop.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (_stop.IsCancellationRequested)
            {
                return;
            }
            catch (Exception ex) when (ex is IOException or SocketException or InvalidOperationException)
            {
                Log.Write("HS610 Controls", $"Hyprland focus socket unavailable: {ex.Message}", LogLevel.Debug);
            }

            try
            {
                await Task.Delay(500, _stop.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (_stop.IsCancellationRequested)
            {
                return;
            }
        }
    }

    private async Task ListenForEventsAsync(string eventsPath, string commandPath, CancellationToken cancellationToken)
    {
        using var socket = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified);
        await socket.ConnectAsync(new UnixDomainSocketEndPoint(eventsPath), cancellationToken).ConfigureAwait(false);
        await using var stream = new NetworkStream(socket, ownsSocket: false);
        using var reader = new StreamReader(stream, Encoding.UTF8);

        while (!cancellationToken.IsCancellationRequested)
        {
            var line = await reader.ReadLineAsync(cancellationToken).ConfigureAwait(false);
            if (line == null)
                throw new IOException("Hyprland event socket closed.");
            if (!line.StartsWith("activewindow>>", StringComparison.Ordinal)
                && !line.StartsWith("activewindowv2>>", StringComparison.Ordinal))
                continue;

            // activewindow carries the current class, while activewindowv2 is a
            // useful wake-up for title/address changes. The command socket gives
            // us initialClass as well without invoking a process per report.
            var active = await ReadActiveWindowAsync(commandPath, cancellationToken).ConfigureAwait(false);
            Publish(active);
        }
    }

    private static async Task<FocusInfo> ReadActiveWindowAsync(string commandPath, CancellationToken cancellationToken)
    {
        using var socket = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified);
        await socket.ConnectAsync(new UnixDomainSocketEndPoint(commandPath), cancellationToken).ConfigureAwait(false);
        var command = Encoding.UTF8.GetBytes("j/activewindow");
        await socket.SendAsync(command, SocketFlags.None, cancellationToken).ConfigureAwait(false);
        socket.Shutdown(SocketShutdown.Send);
        await using var stream = new NetworkStream(socket, ownsSocket: false);
        using var reader = new StreamReader(stream, Encoding.UTF8);
        var json = await reader.ReadToEndAsync(cancellationToken).ConfigureAwait(false);

        using var document = JsonDocument.Parse(json);
        var root = document.RootElement;
        return new FocusInfo(
            ReadString(root, "class"),
            ReadString(root, "initialClass"));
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

    private static string? ReadString(JsonElement root, string property)
    {
        return root.TryGetProperty(property, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString()
            : null;
    }

    private static SocketPaths? GetSocketPaths()
    {
        var runtime = Environment.GetEnvironmentVariable("XDG_RUNTIME_DIR");
        var instance = Environment.GetEnvironmentVariable("HYPRLAND_INSTANCE_SIGNATURE");
        if (string.IsNullOrWhiteSpace(runtime) || string.IsNullOrWhiteSpace(instance))
            return null;

        var directory = Path.Combine(runtime, "hypr", instance);
        return new SocketPaths(
            Path.Combine(directory, ".socket.sock"),
            Path.Combine(directory, ".socket2.sock"));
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

    private readonly record struct SocketPaths(string Command, string Events);
}
