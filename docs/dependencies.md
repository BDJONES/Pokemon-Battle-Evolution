# Dependencies

Everything Pokemon Battle Evolution needs to open, build, run online and be checked. Package versions come from [`Packages/manifest.json`](../Packages/manifest.json) and the resolved [`Packages/packages-lock.json`](../Packages/packages-lock.json); when they change, update this page in the same pull request.

## Unity editor

| What | Version | Where it's set |
| --- | --- | --- |
| Unity editor | `6000.3.21f1` | [`ProjectSettings/ProjectVersion.txt`](../ProjectSettings/ProjectVersion.txt) |
| Build target | Windows (`StandaloneWindows64`) | `Windows` Build Profile, `Assets/Settings/Build Profiles/Windows.asset` |

## Packages you add (manifest)

These are listed in `manifest.json`. Versions are the ones resolved in `packages-lock.json`.

| Package | Version | Source | What it's for |
| --- | --- | --- | --- |
| `com.cysharp.unitask` | Git, commit `5cc97c7f00` | Git | `async`/`await` with `UniTask`, used across the battle code |
| `com.unity.2d.sprite` | `1.0.0` | Built in | Sprite Editor |
| `com.unity.ai.assistant` | `2.17.0-pre.1` | Unity registry | Unity AI Assistant. Don't use its MCP server; it's deprecated in favor of the Unity CLI |
| `com.unity.ai.navigation` | `2.0.14` | Unity registry | NavMesh components |
| `com.unity.collab-proxy` | `2.12.4` | Unity registry | Unity Version Control integration |
| `com.unity.ide.rider` | `3.0.40` | Unity registry | Rider integration |
| `com.unity.ide.visualstudio` | `2.0.26` | Unity registry | Visual Studio integration |
| `com.unity.inputsystem` | `1.20.0` | Unity registry | Input System |
| `com.unity.multiplayer.center` | `1.0.1` | Built in | Multiplayer Center window |
| `com.unity.multiplayer.playmode` | `2.0.2` | Unity registry | Multiplayer Play Mode: several players inside one editor |
| `com.unity.netcode.gameobjects` | `2.14.0` | Unity registry | Netcode for GameObjects: network objects, RPCs, network variables |
| `com.unity.pipeline` | `1.2.0` | Unity registry | Lets the Unity CLI drive the editor and dev builds (used by `control-pbe`) |
| `com.unity.render-pipelines.universal` | `17.3.0` | Built in | Universal Render Pipeline |
| `com.unity.services.multiplayer` | `2.6.0` | Unity registry | Multiplayer Services: Authentication, Lobby and Relay |
| `com.unity.shadergraph` | `17.3.0` | Built in | Shader Graph |
| `com.unity.terrain-tools` | `5.3.2` | Unity registry | Terrain Tools |
| `com.unity.test-framework` | `1.6.0` | Built in | Unity Test Framework |
| `com.unity.timeline` | `1.8.12` | Unity registry | Timeline |
| `com.unity.transport` | `2.7.5` | Unity registry | Unity Transport, under Netcode and Relay |
| `com.unity.ugui` | `2.0.0` | Built in | uGUI (Unity UI) |

Don't add the standalone Lobby or Relay packages: Multiplayer Services replaces them and the two can't be installed together.

## Packages pulled in by others

Unity installs these because a package above needs them. Don't add them to the manifest unless code uses them directly.

| Package | Version | Source | Needed by |
| --- | --- | --- | --- |
| `com.unity.burst` | `1.8.30` | Unity registry | `com.unity.collections`, `com.unity.render-pipelines.core`, `com.unity.transport` |
| `com.unity.collections` | `2.6.8` | Unity registry | `com.unity.render-pipelines.core`, `com.unity.services.multiplayer`, `com.unity.services.qos`, `com.unity.transport` |
| `com.unity.ext.nunit` | `2.0.5` | Built in | `com.unity.ide.rider`, `com.unity.test-framework` |
| `com.unity.mathematics` | `1.3.3` | Unity registry | `com.unity.ai.assistant`, `com.unity.burst`, `com.unity.collections`, `com.unity.render-pipelines.core`, `com.unity.transport` |
| `com.unity.nuget.mono-cecil` | `1.11.6` | Unity registry | `com.unity.ai.assistant`, `com.unity.collections`, `com.unity.netcode.gameobjects`, `com.unity.pipeline` |
| `com.unity.nuget.newtonsoft-json` | `3.2.2` | Unity registry | `com.unity.ai.assistant`, `com.unity.multiplayer.playmode`, `com.unity.pipeline`, `com.unity.services.authentication`, `com.unity.services.core`, `com.unity.services.multiplayer`, `com.unity.services.qos`, `com.unity.services.wire` |
| `com.unity.render-pipelines.core` | `17.3.0` | Built in | `com.unity.render-pipelines.universal`, `com.unity.render-pipelines.universal-config`, `com.unity.shadergraph` |
| `com.unity.render-pipelines.universal-config` | `17.0.3` | Built in | `com.unity.render-pipelines.universal` |
| `com.unity.searcher` | `4.9.4` | Unity registry | `com.unity.shadergraph` |
| `com.unity.services.authentication` | `3.9.1` | Unity registry | `com.unity.services.multiplayer`, `com.unity.services.qos`, `com.unity.services.wire` |
| `com.unity.services.core` | `1.19.1` | Unity registry | `com.unity.services.authentication`, `com.unity.services.deployment`, `com.unity.services.multiplayer`, `com.unity.services.qos`, `com.unity.services.wire` |
| `com.unity.services.deployment` | `1.8.1` | Unity registry | `com.unity.services.multiplayer` |
| `com.unity.services.deployment.api` | `1.1.3` | Unity registry | `com.unity.services.deployment` |
| `com.unity.services.qos` | `1.5.1` | Unity registry | `com.unity.services.multiplayer` |
| `com.unity.services.wire` | `1.7.0` | Unity registry | `com.unity.services.multiplayer` |
| `com.unity.test-framework.performance` | `3.5.0` | Unity registry | `com.unity.collections` |

## Built-in modules

The manifest also turns on 34 built-in engine modules, all at `1.0.0`:

`accessibility`, `adaptiveperformance`, `ai`, `androidjni`, `animation`, `assetbundle`, `audio`, `cloth`, `director`, `imageconversion`, `imgui`, `jsonserialize`, `particlesystem`, `physics`, `physics2d`, `screencapture`, `terrain`, `terrainphysics`, `tilemap`, `ui`, `uielements`, `umbra`, `unityanalytics`, `unitywebrequest`, `unitywebrequestassetbundle`, `unitywebrequestaudio`, `unitywebrequesttexture`, `unitywebrequestwww`, `vectorgraphics`, `vehicles`, `video`, `vr`, `wind`, `xr`

## Asset packs in the project

Imported into `Assets` rather than installed as packages.

| Folder | What it is |
| --- | --- |
| `Assets/Packages/NatureStarterKit2` | Nature Starter Kit 2 models and scene |
| `Assets/Packages/TerrainSampleAssets` | Terrain sample assets (textures, brushes, layers, Shader Graphs); third-party notices are in its `ThirdPartyNotices.txt` |
| `Assets/Packages/_TerrainAutoUpgrade` | Terrain layers created by Unity's terrain upgrade |
| `Assets/Plugins/ParrelSync` | Only ParrelSync's settings folder is left; ParrelSync itself has been replaced by Multiplayer Play Mode |

## Online services

| Service | Used for |
| --- | --- |
| Unity Authentication | Anonymous sign-in, one profile per copy of the game |
| Lobby | Finding or creating a 2-player match |
| Relay | Connecting the two players without opening ports |

All three come from Multiplayer Services and need the project linked to its Unity Cloud project (**Edit > Project Settings > Services**) and an internet connection.

## Tools on your PC

| Tool | Version | Needed for |
| --- | --- | --- |
| Unity Hub | Latest | Installing the editor version above |
| Git | Any recent | Cloning, and Unity needs `git` on `PATH` to install UniTask from its Git URL |
| Git LFS | Any recent | Images (`.png`, `.jpg` and more) are stored in LFS; see [`.gitattributes`](../.gitattributes) |
| Visual Studio or Rider | Any recent | Editing C#; [`.vsconfig`](../.vsconfig) lists the Visual Studio workload |
| Node.js | 18 or newer | Running `control-pbe` |
| [Unity CLI](https://docs.unity.com/en-us/unity-cli/use-unity-cli) | Latest | Driving the editor and dev builds, and `control-pbe` (`winget install Unity.CLI`) |

## GitHub Actions

The [compile check](../.github/workflows/compile-check.yml) builds the game on pushes and pull requests to `dev`.

| Action | Version | Used for |
| --- | --- | --- |
| `jlumbroso/free-disk-space` | `v1.3.1` | Freeing disk space on the runner |
| `actions/checkout` | `v4` | Checking out the repo |
| `actions/cache` | `v4` | Caching LFS objects and the `Library` folder |
| `game-ci/unity-builder` | `v4` | Building `StandaloneWindows64` with Unity |

It needs the `UNITY_LICENSE`, `UNITY_EMAIL` and `UNITY_PASSWORD` repository secrets.
