# Pokemon Battle Evolution

Unity 6000.3.21f1, Universal Render Pipeline (URP 17.3, Universal Renderer), Netcode for GameObjects 2.x with Lobby and Relay from the Multiplayer Services package; never add the standalone Lobby or Relay packages. Windows PC only.

## Rules for agents

- No comments in code. The only exception is a note about something outside this repo, such as an upstream API or bug, and it must include a URL to the upstream source. Turn any other constraint into a type, check, test or lint.
- Prove changes with the `control-pbe` skill (`.claude/skills/control-pbe/SKILL.md`) and pass `control-pbe gate` before asking for review.
- Drive the editor with the Unity CLI (`unity command`) and the Unity Pipeline package. Don't use the deprecated MCP server in the AI Assistant package.
- Render with URP only. Don't add Built-in-only work such as `OnRenderImage` effects, surface shaders or Tree Editor trees; use Volume overrides and URP or Shader Graph shaders instead.
- Never discard unsaved scenes or assets in the open editor.
