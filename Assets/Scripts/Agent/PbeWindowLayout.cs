#if DEVELOPMENT_BUILD && !UNITY_EDITOR
using System;
using UnityEngine;

public static class PbeWindowLayout
{
    private const int TitleBarAllowance = 40;

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    private static async void TileMainWindow()
    {
        if (!TryGetIntArg("-pbe-slot", out var slot) || !TryGetIntArg("-pbe-slots", out var slots) || slots < 1 || slot < 0 || slot >= slots) return;

        var display = Screen.mainWindowDisplayInfo;
        var area = display.workArea.width > 0 ? display.workArea : new RectInt(0, 0, display.width, display.height);
        var columns = slots <= 2 ? slots : Mathf.CeilToInt(Mathf.Sqrt(slots));
        var rows = Mathf.CeilToInt(slots / (float)columns);
        var cellWidth = area.width / columns;
        var cellHeight = area.height / rows;

        Screen.SetResolution(cellWidth, Mathf.Max(200, cellHeight - TitleBarAllowance), FullScreenMode.Windowed);
        await Awaitable.NextFrameAsync();
        await Awaitable.NextFrameAsync();
        var position = new Vector2Int(area.x + slot % columns * cellWidth, area.y + slot / columns * cellHeight);
        var move = Screen.MoveMainWindowTo(display, position);
        while (!move.isDone) await Awaitable.NextFrameAsync();
    }

    private static bool TryGetIntArg(string name, out int value)
    {
        value = 0;
        var args = Environment.GetCommandLineArgs();
        for (var i = 0; i < args.Length - 1; i++)
        {
            if (string.Equals(args[i], name, StringComparison.OrdinalIgnoreCase)) return int.TryParse(args[i + 1], out value);
        }
        return false;
    }
}
#endif
