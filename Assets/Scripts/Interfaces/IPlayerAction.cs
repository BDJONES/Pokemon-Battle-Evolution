// Marker for "the action a player chose this turn" (Attack move or Switch).
// Execution is a separate concern (see IExecutableAction) because Attack and
// Switch bind their arguments at different times (see Attack.CreateAction).
public interface IPlayerAction
{
}
