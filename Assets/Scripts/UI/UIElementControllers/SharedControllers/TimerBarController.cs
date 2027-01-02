using System;
using UnityEngine;
using UnityEngine.UIElements;

public class TimerBarController
{
    private const string MatchTimeLabelName = "MatchTime";
    private const string TurnTimeLabelName = "TurnTime";
    private const string MatchTimePrefix = "Match Time: ";
    private const string TurnTimePrefix = "Turn Time: ";
    private const int NoSecondsShown = -1;
    private static readonly Func<int, string> MatchTimeFormat = FormatMinutesAndSeconds;
    private static readonly Func<int, string> TurnTimeFormat = FormatSeconds;

    private Label matchTimeLabel;
    private Label turnTimeLabel;
    private int shownMatchSeconds = NoSecondsShown;
    private int shownTurnSeconds = NoSecondsShown;

    public void Refresh(VisualElement root, float matchSecondsLeft, float turnSecondsLeft)
    {
        if (root == null)
        {
            return;
        }

        if (matchTimeLabel == null || matchTimeLabel.panel == null)
        {
            matchTimeLabel = root.Q<Label>(MatchTimeLabelName);
            shownMatchSeconds = NoSecondsShown;
        }

        if (turnTimeLabel == null || turnTimeLabel.panel == null)
        {
            turnTimeLabel = root.Q<Label>(TurnTimeLabelName);
            shownTurnSeconds = NoSecondsShown;
        }

        Show(matchTimeLabel, MatchTimePrefix, matchSecondsLeft, ref shownMatchSeconds, MatchTimeFormat);
        Show(turnTimeLabel, TurnTimePrefix, turnSecondsLeft, ref shownTurnSeconds, TurnTimeFormat);
    }

    private static void Show(Label label, string prefix, float secondsLeft, ref int shownSeconds, Func<int, string> format)
    {
        if (label == null)
        {
            return;
        }

        int wholeSeconds = Mathf.CeilToInt(Mathf.Max(0f, secondsLeft));
        if (wholeSeconds == shownSeconds)
        {
            return;
        }

        shownSeconds = wholeSeconds;
        label.text = prefix + format(wholeSeconds);
    }

    private static string FormatMinutesAndSeconds(int wholeSeconds)
    {
        return $"{wholeSeconds / 60}:{wholeSeconds % 60:00}";
    }

    private static string FormatSeconds(int wholeSeconds)
    {
        return wholeSeconds.ToString();
    }
}
