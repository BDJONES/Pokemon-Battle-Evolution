# Dependencies

Everything Pokemon Battle Evolution needs to open, build, run online and be checked. Package versions come from [`Packages/manifest.json`](../Packages/manifest.json) and the resolved [`Packages/packages-lock.json`](../Packages/packages-lock.json); when they change, update this page in the same pull request.

## Unity editor

| What | Version | Where it's set |
| --- | --- | --- |
| Unity editor | `6000.7.1f1` | [`ProjectSettings/ProjectVersion.txt`](../ProjectSettings/ProjectVersion.txt) |
| Build target | Windows (`StandaloneWindows64`) | `Windows` Build Profile, `Assets/Settings/Build Profiles/Windows.asset` |

## Packages you add (manifest)

These are listed in `manifest.json`. Versions are the ones resolved in `packages-lock.json`.

| Package | Version | Source | What it's for |
| --- | --- | --- | --- |
| `com.cysharp.unitask` | `2.5.12` (Git tag, commit `bb18bb4a2c`) | Git | `async`/`await` with `UniTask`, used across the battle code |
| `com.unity.2d.sprite` | `1.0.0` | Built in | Sprite Editor |
| `com.unity.ai.assistant` | `2.17.0-pre.1` | Unity registry | Unity AI Assistant. Don't use its MCP server; it's deprecated in favor of the Unity CLI |
| `com.unity.ai.navigation` | `2.0.17` | Unity registry | NavMesh components |
| `com.unity.collab-proxy` | `2.15.0` | Unity registry | Unity Version Control integration |
| `com.unity.ide.rider` | `3.1.2` | Unity registry | Rider integration |
| `com.unity.ide.visualstudio` | `2.0.29` | Unity registry | Visual Studio integration |
| `com.unity.inputsystem` | `6.7.0` | Built in | Input System |
| `com.unity.multiplayer.center` | `3.0.0` | Built in | Multiplayer Center window |
| `com.unity.multiplayer.playmode` | `3.0.0` | Built in | Multiplayer Play Mode: several players inside one editor |
| `com.unity.netcode.gameobjects` | `3.2.1` | Unity registry | Netcode for GameObjects: network objects, RPCs, network variables |
| `com.unity.pipeline` | `1.2.0` | Unity registry | Lets the Unity CLI drive the editor and dev builds (used by `control-pbe`) |
| `com.unity.render-pipelines.universal` | `17.7.0` | Built in | Universal Render Pipeline |
| `com.unity.services.multiplayer` | `2.6.0` | Unity registry | Multiplayer Services: Authentication, Lobby and Relay |
| `com.unity.shadergraph` | `17.7.0` | Built in | Shader Graph |
| `com.unity.terrain-tools` | `5.3.4` | Unity registry | Terrain Tools |
| `com.unity.test-framework` | `1.9.0` | Built in | Unity Test Framework |
| `com.unity.timeline` | `6.7.0` | Built in | Timeline |
| `com.unity.transport` | `6.7.0` | Built in | Unity Transport, under Netcode and Relay |
| `com.unity.ugui` | `2.7.0` | Built in | uGUI (Unity UI) |

Don't add the standalone Lobby or Relay packages: Multiplayer Services replaces them and the two can't be installed together.

## Packages pulled in by others

Unity installs these because a package above needs them. Don't add them to the manifest unless code uses them directly.

| Package | Version | Source | Needed by |
| --- | --- | --- | --- |
| `com.unity.burst` | `2.0.0` | Built in | `com.unity.collections`, `com.unity.render-pipelines.core`, `com.unity.transport` |
| `com.unity.collections` | `6.7.0` | Built in | `com.unity.render-pipelines.core`, `com.unity.services.multiplayer`, `com.unity.services.qos`, `com.unity.transport` |
| `com.unity.entities` | `6.7.0` | Built in | `com.unity.netcode` |
| `com.unity.ext.nunit` | `2.1.1` | Built in | `com.unity.test-framework` |
| `com.unity.graph-authoring` | `1.0.0` | Built in | `com.unity.shadergraph` |
| `com.unity.mathematics` | `1.4.0` | Built in | `com.unity.ai.assistant`, `com.unity.transport` |
| `com.unity.netcode` | `7.2.0` | Unity registry | `com.unity.netcode.gameobjects` |
| `com.unity.nuget.mono-cecil` | `1.11.6` | Unity registry | `com.unity.ai.assistant`, `com.unity.collections`, `com.unity.entities`, `com.unity.netcode.gameobjects`, `com.unity.pipeline` |
| `com.unity.nuget.newtonsoft-json` | `3.2.2` | Unity registry | `com.unity.ai.assistant`, `com.unity.pipeline`, `com.unity.services.authentication`, `com.unity.services.core`, `com.unity.services.multiplayer`, `com.unity.services.qos`, `com.unity.services.wire` |
| `com.unity.profiling.core` | `1.0.3` | Built in | `com.unity.entities`, `com.unity.render-pipelines.core` |
| `com.unity.render-pipelines.core` | `17.7.0` | Built in | `com.unity.render-pipelines.universal`, `com.unity.render-pipelines.universal-config`, `com.unity.shadergraph` |
| `com.unity.render-pipelines.universal-config` | `17.7.0` | Built in | `com.unity.render-pipelines.universal` |
| `com.unity.scriptablebuildpipeline` | `4.0.3` | Unity registry | `com.unity.entities` |
| `com.unity.searcher` | `4.9.5` | Unity registry | `com.unity.shadergraph` |
| `com.unity.services.authentication` | `3.9.1` | Unity registry | `com.unity.services.multiplayer`, `com.unity.services.qos`, `com.unity.services.wire` |
| `com.unity.services.core` | `1.19.1` | Unity registry | `com.unity.services.authentication`, `com.unity.services.deployment`, `com.unity.services.multiplayer`, `com.unity.services.qos`, `com.unity.services.wire` |
| `com.unity.services.deployment` | `1.8.1` | Unity registry | `com.unity.services.multiplayer` |
| `com.unity.services.deployment.api` | `1.1.3` | Unity registry | `com.unity.services.deployment` |
| `com.unity.services.qos` | `1.5.1` | Unity registry | `com.unity.services.multiplayer` |
| `com.unity.services.wire` | `1.7.1` | Unity registry | `com.unity.services.multiplayer` |
| `com.unity.test-framework.performance` | `6.7.0` | Built in | `com.unity.collections`, `com.unity.entities` |

`com.unity.netcode` (Netcode for Entities) and `com.unity.entities` come in with Netcode for GameObjects 3.x; the game doesn't use them directly.

## Built-in modules

The manifest also turns on 39 built-in engine modules, all at `1.0.0`:

`accessibility`, `adaptiveperformance`, `ai`, `androidjni`, `animation`, `assetbundle`, `audio`, `cloth`, `director`, `imageconversion`, `imgui`, `jsonserialize`, `localizationruntime`, `particlesystem`, `physics`, `physics2d`, `physicscore2d`, `screencapture`, `smartstrings`, `spritemask`, `terrain`, `terrainphysics`, `tetgen`, `tilemap`, `timelinefoundation`, `ui`, `uielements`, `umbra`, `unityanalytics`, `unitywebrequest`, `unitywebrequestassetbundle`, `unitywebrequestaudio`, `unitywebrequesttexture`, `unitywebrequestwww`, `vectorgraphics`, `vehicles`, `video`, `wind`, `xr`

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
