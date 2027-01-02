using System;
using UnityEngine;

public class TimeManager : Singleton<TimeManager>
{
    private const float MatchDurationSeconds = 60f * 60f;
    private const float TurnDurationSeconds = 60f;

    private float matchTimer = MatchDurationSeconds;
    private float turnTimer = TurnDurationSeconds;
    private bool matchTimerActive = false;
    private bool matchTimerStarted = false;
    private bool turnTimerActive = false;
    public static event Action MatchTimerEnd;

    public float MatchTimer
    {
        get
        {
            return matchTimer;
        }
    }

    public float TurnTimer
    {
        get
        {
            return turnTimer;
        }
    }

    private void OnEnable()
    {
        GameManager.OnStateChange += HandleStateChange;
        UIInputGrabber.MoveSelected += ChangeTimerToInactive;
    }

    private void OnDisable()
    {
        GameManager.OnStateChange -= HandleStateChange;
        UIInputGrabber.MoveSelected -= ChangeTimerToInactive;
    }

    private void ChangeTimerToInactive()
    {
        turnTimerActive = false;
    }

    private void HandleStateChange(GameState state)
    {
        if (state == GameState.BattleStart)
        {
            ResetMatchTimer();
        }
        else if (state == GameState.TurnStart || state == GameState.WaitingOnPlayerInput)
        {
            StartTurnTimer();
            StartMatchTimerOnFirstTurn();
        }
        else if (state == GameState.BattleEnd)
        {
            matchTimerActive = false;
            turnTimerActive = false;
        }
    }

    private void ResetMatchTimer()
    {
        matchTimerActive = false;
        matchTimerStarted = false;
        matchTimer = MatchDurationSeconds;
    }

    private void StartMatchTimerOnFirstTurn()
    {
        if (matchTimerStarted)
        {
            return;
        }
        matchTimerStarted = true;
        matchTimerActive = true;
    }

    private void StartTurnTimer()
    {
        turnTimerActive = true;
        turnTimer = TurnDurationSeconds;
    }

    private void Update()
    {
        if (matchTimerActive)
        {
            matchTimer = Mathf.Max(0f, matchTimer - Time.deltaTime);
            if (matchTimer == 0f)
            {
                matchTimerActive = false;
                MatchTimerEnd?.Invoke();
            }
        }

        if (turnTimerActive)
        {
            turnTimer = Mathf.Max(0f, turnTimer - Time.deltaTime);
            if (turnTimer == 0f)
            {
                turnTimerActive = false;
            }
        }
    }

    public bool IsMatchTimerActive()
    {
        return matchTimerActive;
    }

    public bool IsTurnTimerActive()
    {
        return turnTimerActive;
    }

    public bool HasTurnTimerRunOut()
    {
        return !turnTimerActive && turnTimer == 0f;
    }
}
