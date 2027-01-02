using UnityEngine;
using UnityEngine.UIElements;

public class TimerBarController
{
    private const string MatchTimeLabelName = "MatchTime";
    private const string TurnTimeLabelName = "TurnTime";
    private const string MatchTimePrefix = "Match Time: ";
    private const string TurnTimePrefix = "Turn Time: ";
    private const int NoSecondsShown = -1;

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

        Show(matchTimeLabel, MatchTimePrefix, matchSecondsLeft, ref shownMatchSeconds);
        Show(turnTimeLabel, TurnTimePrefix, turnSecondsLeft, ref shownTurnSeconds);
    }

    private static void Show(Label label, string prefix, float secondsLeft, ref int shownSeconds)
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
        label.text = prefix + wholeSeconds;
    }
}
