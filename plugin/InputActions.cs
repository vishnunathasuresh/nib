using OpenTabletDriver.Plugin.Platform.Keyboard;
using OpenTabletDriver.Plugin.Platform.Pointer;

namespace Hs610Controls;

internal interface IInputSink
{
    IReadOnlySet<string> SupportedKeys { get; }
    void PressKeys(IReadOnlyList<string> keys);
    void ReleaseKeys(IReadOnlyList<string> keys);
    void MouseDown(MouseButton button);
    void MouseUp(MouseButton button);
    void Scroll(int amount);
}

internal sealed class OtdInputSink : IInputSink
{
    private readonly IVirtualKeyboard? _keyboard;
    private readonly IMouseButtonHandler? _mouse;
    private readonly IMouseScrollHandler? _scroll;
    private readonly IReadOnlySet<string> _supportedKeys;

    public OtdInputSink(
        IVirtualKeyboard? keyboard,
        IMouseButtonHandler? mouse,
        IMouseScrollHandler? scroll)
    {
        _keyboard = keyboard;
        _mouse = mouse;
        _scroll = scroll;
        _supportedKeys = new HashSet<string>(keyboard?.SupportedKeys ?? [], StringComparer.Ordinal);
    }

    public IReadOnlySet<string> SupportedKeys => _supportedKeys;

    public void PressKeys(IReadOnlyList<string> keys) => _keyboard?.Press(keys);

    public void ReleaseKeys(IReadOnlyList<string> keys) => _keyboard?.Release(keys);

    public void MouseDown(MouseButton button) => _mouse?.MouseDown(button);

    public void MouseUp(MouseButton button) => _mouse?.MouseUp(button);

    public void Scroll(int amount)
    {
        _scroll?.ScrollVertically(amount);
        if (_scroll is ISynchronousPointer synchronous)
            synchronous.Flush();
    }
}

internal sealed class InputAction
{
    private enum Kind
    {
        Keys,
        Mouse,
        Scroll,
    }

    private InputAction(Kind kind, IReadOnlyList<string>? keys = null, MouseButton mouse = MouseButton.None, int scroll = 0)
    {
        _kind = kind;
        _keys = keys;
        _mouse = mouse;
        _scroll = scroll;
    }

    private readonly Kind _kind;
    private readonly IReadOnlyList<string>? _keys;
    private readonly MouseButton _mouse;
    private readonly int _scroll;

    public static InputAction? Parse(string? raw, IInputSink sink, Action<string> warn)
    {
        if (string.IsNullOrWhiteSpace(raw))
            return null;

        var action = raw.Trim();
        if (action.Equals("MouseLeft", StringComparison.OrdinalIgnoreCase))
            return new InputAction(Kind.Mouse, mouse: MouseButton.Left);
        if (action.Equals("MouseMiddle", StringComparison.OrdinalIgnoreCase))
            return new InputAction(Kind.Mouse, mouse: MouseButton.Middle);
        if (action.Equals("MouseRight", StringComparison.OrdinalIgnoreCase))
            return new InputAction(Kind.Mouse, mouse: MouseButton.Right);
        if (action.Equals("ScrollUp", StringComparison.OrdinalIgnoreCase))
            return new InputAction(Kind.Scroll, scroll: -120);
        if (action.Equals("ScrollDown", StringComparison.OrdinalIgnoreCase))
            return new InputAction(Kind.Scroll, scroll: 120);

        var keys = action.Split('+', StringSplitOptions.TrimEntries);
        if (keys.Length == 0 || keys.Any(string.IsNullOrWhiteSpace) || keys.Any(key => !sink.SupportedKeys.Contains(key)))
        {
            warn($"Unsupported action '{raw}'. Use an OTD key name/chord, MouseLeft/MouseMiddle/MouseRight, ScrollUp, ScrollDown, or an empty string.");
            return null;
        }

        return new InputAction(Kind.Keys, keys: keys);
    }

    public void Press(IInputSink sink)
    {
        switch (_kind)
        {
            case Kind.Keys:
                sink.PressKeys(_keys!);
                break;
            case Kind.Mouse:
                sink.MouseDown(_mouse);
                break;
            case Kind.Scroll:
                sink.Scroll(_scroll);
                break;
        }
    }

    public void Release(IInputSink sink)
    {
        switch (_kind)
        {
            case Kind.Keys:
                sink.ReleaseKeys(_keys!);
                break;
            case Kind.Mouse:
                sink.MouseUp(_mouse);
                break;
            case Kind.Scroll:
                // Scroll is a pulse, not a held state.
                break;
        }
    }
}
