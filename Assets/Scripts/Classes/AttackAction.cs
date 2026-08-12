public class AttackAction : IExecutableAction
{
    private readonly Attack move;
    private readonly Pokemon attacker;
    private readonly Pokemon target;

    public AttackAction(Attack move, Pokemon attacker, Pokemon target)
    {
        this.move = move;
        this.attacker = attacker;
        this.target = target;
    }

    public IExecutableAction Execute()
    {
        GameManager.Instance.AddRPCTaskRpc();
        move.UseAttack(attacker, target);
        return this;
    }
}
