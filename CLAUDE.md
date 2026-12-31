# Pokemon Battle Evolution

Unity 6000.3.21f1, Built-in Render Pipeline (URP move planned), Netcode for GameObjects 2.x with Lobby and Relay from the Multiplayer Services package; never add the standalone Lobby or Relay packages. Windows PC only.

## Rules for agents

- No comments in code. The only exception is a note about something outside this repo, such as an upstream API or bug, and it must include a URL to the upstream source. Turn any other constraint into a type, check, test or lint.
- Prove changes with the `control-pbe` skill (`.claude/skills/control-pbe/SKILL.md`) and pass `control-pbe gate` before asking for review.
- Drive the editor with the Unity CLI (`unity command`) and the Unity Pipeline package. Don't use the deprecated MCP server in the AI Assistant package.
- The Built-in Render Pipeline is deprecated from Unity 6.5 and the plan is to move to URP. Don't add new Built-in-only rendering code such as `OnRenderImage` effects.
- Never discard unsaved scenes or assets in the open editor.
