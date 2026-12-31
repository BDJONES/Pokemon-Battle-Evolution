// Runtime half of the control-pbe verification skill.
//
// Starts automatically in the editor's Play Mode (including MPPM virtual players
// and ParrelSync clones) and in DEVELOPMENT builds. Release builds compile this
// file to nothing. Listens on 127.0.0.1 only, ports 47810-47849, and registers
// itself in <temp>/pbe-agent/instances so the CLI can find every client.
//
// Disable for one run with the command-line flag:  -pbe-bridge off
#if UNITY_EDITOR || DEVELOPMENT_BUILD
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using Pbe.Agent;
using Unity.Netcode;
using Unity.Profiling;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;
using Debug = UnityEngine.Debug;

public sealed class PbeAgentBridge : MonoBehaviour
{
    private const int FirstPort = 47810;
    private const int LastPort = 47849;
    private const int MaxLogs = 500;

    private static PbeAgentBridge instance;
    private PbeHttpServer server;
    private string kind;

    private readonly object logLock = new object();
    private readonly List<Dictionary<string, object>> logs = new List<Dictionary<string, object>>();
    private int logSeq;

    private GameState? lastState;
    private readonly List<Dictionary<string, object>> stateHistory = new List<Dictionary<string, object>>();

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    private static void Boot()
    {
        if (instance != null) return;
        var args = Environment.GetCommandLineArgs();
        for (int i = 0; i < args.Length - 1; i++)
        {
            if (args[i] == "-pbe-bridge" && args[i + 1] == "off") return;
        }
        var go = new GameObject("[PbeAgentBridge]");
        go.hideFlags = HideFlags.DontSave;
        DontDestroyOnLoad(go);
        instance = go.AddComponent<PbeAgentBridge>();
    }

    private void Awake()
    {
        kind = Application.isEditor ? "editor-player" : "build";
        Application.logMessageReceivedThreaded += OnLog;
        GameManager.OnStateChange += OnStateChange;

        server = new PbeHttpServer(Handle);
        if (!server.Start(FirstPort, LastPort))
        {
            Debug.LogWarning($"[pbe-agent] No free port in {FirstPort}-{LastPort}; control-pbe can't reach this client.");
            return;
        }

        PbeInstanceRegistry.Register(kind, server.Port, new Dictionary<string, object>
        {
            { "role", PbePlayerIdentity.Role.ToString().ToLowerInvariant() },
            { "profile", PbePlayerIdentity.AuthProfile },
            { "identitySource", PbePlayerIdentity.Source },
            { "tags", PbePlayerIdentity.Tags },
            { "dataPath", Application.dataPath },
        });
        Debug.Log($"[pbe-agent] Bridge listening on 127.0.0.1:{server.Port} ({kind}, role {PbePlayerIdentity.Role}, via {PbePlayerIdentity.Source})");
    }

    private void Update()
    {
        server?.Pump();
    }

    private void OnDestroy()
    {
        Application.logMessageReceivedThreaded -= OnLog;
        GameManager.OnStateChange -= OnStateChange;
        server?.Dispose();
        PbeInstanceRegistry.Unregister(kind);
        if (instance == this) instance = null;
    }

    private void OnApplicationQuit()
    {
        PbeInstanceRegistry.Unregister(kind);
    }

    // ---------------------------------------------------------------- routing

    private void Handle(PbeRequest req)
    {
        switch (req.Path)
        {
            case "/health": req.Ok(Health()); break;
            case "/state": req.Ok(State()); break;
            case "/ui": req.Ok(UiTree(req.GetInt("limit", 400))); break;
            case "/click": Click(req); break;
            case "/screenshot": StartCoroutine(Screenshot(req)); break;
            case "/fingerprint": req.Ok(Fingerprint()); break;
            case "/console": req.Ok(ConsoleLogs(req.GetInt("since", 0), req.Get("level"))); break;
            case "/perf": StartCoroutine(Perf(req)); break;
            case "/perf/capture": StartCoroutine(PerfCapture(req)); break;
            case "/net": req.Ok(Net()); break;
            case "/timescale":
                Time.timeScale = Mathf.Clamp(req.GetFloat("value", 1f), 0f, 20f);
                req.Ok(new Dictionary<string, object> { { "ok", true }, { "timeScale", Time.timeScale } });
                break;
            case "/quit":
                if (Application.isEditor)
                {
                    req.Error(400, "quit is for builds", "Use `control-pbe editor stop` to leave Play Mode.");
                }
                else
                {
                    req.Ok(new Dictionary<string, object> { { "ok", true } });
                    StartCoroutine(QuitNextFrame());
                }
                break;
            default:
                req.Error(404, "unknown route " + req.Path,
                    "Known routes: /health /state /ui /click /screenshot /fingerprint /console /perf /perf/capture /net /timescale /quit");
                break;
        }
    }

    // ---------------------------------------------------------------- health and state

    private Dictionary<string, object> Health()
    {
        var nm = NetworkManager.Singleton;
        return new Dictionary<string, object>
        {
            { "ok", true },
            { "kind", kind },
            { "pid", Process.GetCurrentProcess().Id },
            { "role", PbePlayerIdentity.Role.ToString().ToLowerInvariant() },
            { "profile", PbePlayerIdentity.AuthProfile },
            { "identitySource", PbePlayerIdentity.Source },
            { "scene", SceneManager.GetActiveScene().path },
            { "unityVersion", Application.unityVersion },
            { "isEditor", Application.isEditor },
            { "isDebugBuild", Debug.isDebugBuild },
            { "frame", Time.frameCount },
            { "isListening", nm != null && nm.IsListening },
            { "isHost", nm != null && nm.IsHost },
            { "isServer", nm != null && nm.IsServer },
            { "isClient", nm != null && nm.IsClient },
            { "localClientId", nm != null && nm.IsListening ? (object)nm.LocalClientId : null },
        };
    }

    private void OnStateChange(GameState state)
    {
        lastState = state;
        stateHistory.Add(new Dictionary<string, object>
        {
            { "state", state.ToString() },
            { "time", Math.Round(Time.realtimeSinceStartupAsDouble, 3) },
            { "frame", Time.frameCount },
        });
        if (stateHistory.Count > 200) stateHistory.RemoveAt(0);
    }

    private Dictionary<string, object> State()
    {
        var trainers = new List<object>();
        foreach (var t in FindObjectsByType<Trainer>(FindObjectsSortMode.None).OrderBy(t => t.OwnerClientId))
        {
            object active = null;
            try
            {
                var p = t.GetActivePokemon();
                if (p != null)
                {
                    active = new Dictionary<string, object>
                    {
                        { "species", p.GetSpeciesName() },
                        { "nickname", p.GetNickname() },
                        { "hp", p.GetHPStat() },
                        { "maxHp", p.GetMaxHPStat() },
                        { "fainted", p.IsDead() },
                    };
                }
            }
            catch (Exception e)
            {
                active = new Dictionary<string, object> { { "error", e.Message } };
            }

            object team = null;
            try
            {
                team = t.GetPokemonTeam()?.Where(p => p != null).Select(p => (object)new Dictionary<string, object>
                {
                    { "species", p.GetSpeciesName() },
                    { "hp", p.GetHPStat() },
                    { "maxHp", p.GetMaxHPStat() },
                }).ToList();
            }
            catch
            {
                // Team not populated yet.
            }

            trainers.Add(new Dictionary<string, object>
            {
                { "name", t.trainerName },
                { "ownerClientId", t.OwnerClientId },
                { "isLocal", t.IsOwner },
                { "active", active },
                { "team", team },
            });
        }

        return new Dictionary<string, object>
        {
            { "ok", true },
            { "role", PbePlayerIdentity.Role.ToString().ToLowerInvariant() },
            // Only states seen since this client's bridge started; null until the first change.
            { "gameState", lastState?.ToString() },
            { "stateHistory", stateHistory.Skip(Math.Max(0, stateHistory.Count - 40)).ToList() },
            { "trainers", trainers },
            { "timeScale", Time.timeScale },
        };
    }

    // ---------------------------------------------------------------- UI Toolkit

    private static IEnumerable<UIDocument> Documents()
    {
        return FindObjectsByType<UIDocument>(FindObjectsSortMode.None)
            .Where(d => d.isActiveAndEnabled && d.rootVisualElement != null);
    }

    private static bool IsShown(VisualElement e)
    {
        for (var v = e; v != null; v = v.parent)
        {
            if (v.resolvedStyle.display == DisplayStyle.None || v.resolvedStyle.visibility == Visibility.Hidden) return false;
        }
        return true;
    }

    private Dictionary<string, object> UiTree(int limit)
    {
        var items = new List<object>();
        foreach (var doc in Documents())
        {
            doc.rootVisualElement.Query<VisualElement>().ForEach(e =>
            {
                if (items.Count >= limit) return;
                string text = (e as TextElement)?.text;
                bool interesting = e is Button || e is TextElement || e is ProgressBar || !string.IsNullOrEmpty(e.name);
                if (!interesting || !IsShown(e)) return;
                if (string.IsNullOrEmpty(e.name) && string.IsNullOrEmpty(text) && !(e is Button)) return;
                var item = new Dictionary<string, object>
                {
                    { "doc", doc.gameObject.name },
                    { "name", e.name },
                    { "type", e.GetType().Name },
                    { "enabled", e.enabledInHierarchy },
                };
                if (!string.IsNullOrEmpty(text)) item["text"] = text;
                if (e is ProgressBar bar) { item["value"] = bar.value; item["max"] = bar.highValue; }
                items.Add(item);
            });
        }
        return new Dictionary<string, object> { { "ok", true }, { "count", items.Count }, { "elements", items } };
    }

    private void Click(PbeRequest req)
    {
        var name = req.Get("name");
        if (string.IsNullOrEmpty(name))
        {
            req.Error(400, "missing name", "Pass the element name from `control-pbe ui`, e.g. `control-pbe click JoinButton`.");
            return;
        }
        var docFilter = req.Get("doc");
        foreach (var doc in Documents())
        {
            if (docFilter != null && doc.gameObject.name != docFilter) continue;
            var el = doc.rootVisualElement.Q(name);
            if (el == null || !IsShown(el)) continue;
            var button = el as Button ?? el.Q<Button>();
            if (button == null)
            {
                req.Error(400, $"'{name}' is not a button and has no button inside", "Run `control-pbe ui` and click a Button element or a template that contains one.");
                return;
            }
            if (!button.enabledInHierarchy)
            {
                req.Error(409, $"'{name}' is disabled", "Wait for the menu to become active (`control-pbe wait-ui <name>`), then click again.");
                return;
            }
            // Buttons treat a navigation submit like a click, which reaches the same `clicked` handlers the game uses.
            using (var evt = NavigationSubmitEvent.GetPooled())
            {
                evt.target = button;
                button.SendEvent(evt);
            }
            req.Ok(new Dictionary<string, object> { { "ok", true }, { "clicked", button.name }, { "doc", doc.gameObject.name } });
            return;
        }
        req.Error(404, $"no visible element named '{name}'", "Run `control-pbe ui` to list visible elements; the menu may not be showing yet.");
    }

    // ---------------------------------------------------------------- evidence

    private IEnumerator Screenshot(PbeRequest req)
    {
        var path = req.Get("path");
        if (string.IsNullOrEmpty(path))
        {
            req.Error(400, "missing path", "Pass an absolute .png path; the CLI does this for you.");
            yield break;
        }
        int superSize = Mathf.Clamp(req.GetInt("superSize", 1), 1, 4);
        int settleFrames = Mathf.Clamp(req.GetInt("settleFrames", 0), 0, 600);
        for (int i = 0; i < settleFrames; i++) yield return null;
        yield return new WaitForEndOfFrame();

        Texture2D tex = null;
        try
        {
            tex = ScreenCapture.CaptureScreenshotAsTexture(superSize);
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            File.WriteAllBytes(path, tex.EncodeToPNG());
            req.Ok(new Dictionary<string, object>
            {
                { "ok", true }, { "path", path }, { "width", tex.width }, { "height", tex.height },
                { "kind", kind }, { "frame", Time.frameCount },
            });
        }
        catch (Exception e)
        {
            req.Error(500, "screenshot failed: " + e.Message, "In the editor the Game view must be visible; in a build the window must not be minimized.");
        }
        finally
        {
            if (tex != null) Destroy(tex);
        }
    }

    private Dictionary<string, object> Fingerprint()
    {
        var cam = Camera.main;
        var camComponents = cam != null
            ? cam.GetComponents<Component>().Where(c => c != null).Select(c => (object)c.GetType().FullName).ToList()
            : null;
        var camEffects = cam != null
            ? cam.GetComponents<MonoBehaviour>().Where(c => c != null).Select(c => (object)new Dictionary<string, object>
            {
                { "type", c.GetType().FullName }, { "enabled", c.enabled },
            }).ToList()
            : null;

        object hdrOutput = null;
        try
        {
            var hdr = HDROutputSettings.main;
            hdrOutput = new Dictionary<string, object> { { "available", hdr.available }, { "active", hdr.available && hdr.active } };
        }
        catch
        {
            // Not supported on this platform or graphics API.
        }

        int q = QualitySettings.GetQualityLevel();
        return new Dictionary<string, object>
        {
            { "ok", true },
            { "kind", kind },
            { "colorSpace", QualitySettings.activeColorSpace.ToString() },
            { "qualityLevel", q },
            { "qualityName", QualitySettings.names.Length > q ? QualitySettings.names[q] : null },
            { "renderPipeline", GraphicsSettings.currentRenderPipeline != null ? GraphicsSettings.currentRenderPipeline.name : "Built-in" },
            { "graphicsApi", SystemInfo.graphicsDeviceType.ToString() },
            { "gpu", SystemInfo.graphicsDeviceName },
            { "screen", new Dictionary<string, object> { { "width", Screen.width }, { "height", Screen.height }, { "mode", Screen.fullScreenMode.ToString() } } },
            { "antiAliasing", QualitySettings.antiAliasing },
            { "pixelLightCount", QualitySettings.pixelLightCount },
            { "shadows", QualitySettings.shadows.ToString() },
            { "fog", RenderSettings.fog },
            { "ambientMode", RenderSettings.ambientMode.ToString() },
            { "camera", cam == null ? null : new Dictionary<string, object>
                {
                    { "name", cam.name },
                    { "allowHDR", cam.allowHDR },
                    { "allowMSAA", cam.allowMSAA },
                    { "renderingPath", cam.actualRenderingPath.ToString() },
                    { "clearFlags", cam.clearFlags.ToString() },
                    { "components", camComponents },
                    { "effects", camEffects },
                }
            },
            { "hdrOutput", hdrOutput },
        };
    }

    // ---------------------------------------------------------------- console

    private void OnLog(string message, string stack, LogType type)
    {
        lock (logLock)
        {
            logs.Add(new Dictionary<string, object>
            {
                { "seq", ++logSeq },
                { "type", type.ToString() },
                { "message", message },
                { "stack", type == LogType.Error || type == LogType.Exception || type == LogType.Assert
                    ? (stack != null && stack.Length > 2000 ? stack.Substring(0, 2000) : stack) : null },
            });
            if (logs.Count > MaxLogs) logs.RemoveAt(0);
        }
    }

    private Dictionary<string, object> ConsoleLogs(int since, string level)
    {
        List<object> items;
        lock (logLock)
        {
            items = logs.Where(l => (int)l["seq"] > since)
                .Where(l => level == null || level == "all" ||
                            (level == "errors" && ((string)l["type"] == "Error" || (string)l["type"] == "Exception" || (string)l["type"] == "Assert")) ||
                            (level == "warnings" && (string)l["type"] != "Log"))
                .Cast<object>().ToList();
        }
        return new Dictionary<string, object> { { "ok", true }, { "lastSeq", logSeq }, { "logs", items } };
    }

    // ---------------------------------------------------------------- performance

    private IEnumerator Perf(PbeRequest req)
    {
        float seconds = Mathf.Clamp(req.GetFloat("seconds", 10f), 1f, 120f);
        var recorders = new Dictionary<string, ProfilerRecorder>
        {
            { "mainThreadMs", ProfilerRecorder.StartNew(ProfilerCategory.Internal, "Main Thread", 1) },
            { "gcAllocBytes", ProfilerRecorder.StartNew(ProfilerCategory.Memory, "GC Allocated In Frame", 1) },
            { "drawCalls", ProfilerRecorder.StartNew(ProfilerCategory.Render, "Draw Calls Count", 1) },
            { "batches", ProfilerRecorder.StartNew(ProfilerCategory.Render, "Batches Count", 1) },
            { "setPassCalls", ProfilerRecorder.StartNew(ProfilerCategory.Render, "SetPass Calls Count", 1) },
        };
        var memory = ProfilerRecorder.StartNew(ProfilerCategory.Memory, "Total Used Memory");
        var samples = recorders.Keys.ToDictionary(k => k, _ => new List<double>());
        var frameMs = new List<double>();

        yield return null; // skip the frame that started recording
        float end = Time.realtimeSinceStartup + seconds;
        while (Time.realtimeSinceStartup < end)
        {
            yield return null;
            frameMs.Add(Time.unscaledDeltaTime * 1000.0);
            foreach (var kv in recorders)
            {
                if (!kv.Value.Valid || kv.Value.Count == 0) continue;
                double v = kv.Value.LastValue;
                if (kv.Key == "mainThreadMs") v /= 1e6; // ns -> ms
                samples[kv.Key].Add(v);
            }
        }

        var result = new Dictionary<string, object>
        {
            { "ok", true },
            { "kind", kind },
            { "role", PbePlayerIdentity.Role.ToString().ToLowerInvariant() },
            { "seconds", seconds },
            { "frames", frameMs.Count },
            { "frameMs", Summary(frameMs) },
            { "fps", frameMs.Count > 0 ? 1000.0 / frameMs.Average() : 0 },
            { "totalUsedMemoryMB", memory.Valid ? memory.LastValue / (1024.0 * 1024.0) : (object)null },
            { "gameState", lastState?.ToString() },
            { "isDebugBuild", Debug.isDebugBuild },
            { "isEditor", Application.isEditor },
        };
        var unavailable = new List<object>();
        foreach (var kv in samples)
        {
            if (kv.Value.Count == 0) unavailable.Add(kv.Key);
            else result[kv.Key] = Summary(kv.Value);
        }
        result["unavailableCounters"] = unavailable;

        foreach (var r in recorders.Values) r.Dispose();
        memory.Dispose();
        req.Ok(result);
    }

    private static Dictionary<string, object> Summary(List<double> values)
    {
        if (values.Count == 0) return null;
        var sorted = values.OrderBy(v => v).ToList();
        double P(double p) => sorted[Math.Min(sorted.Count - 1, (int)Math.Floor(p * (sorted.Count - 1)))];
        return new Dictionary<string, object>
        {
            { "avg", Math.Round(values.Average(), 3) },
            { "p50", Math.Round(P(0.50), 3) },
            { "p95", Math.Round(P(0.95), 3) },
            { "p99", Math.Round(P(0.99), 3) },
            { "max", Math.Round(sorted[sorted.Count - 1], 3) },
        };
    }

    private IEnumerator PerfCapture(PbeRequest req)
    {
        var path = req.Get("path");
        if (string.IsNullOrEmpty(path))
        {
            req.Error(400, "missing path", "Pass an absolute path ending in .raw; the CLI does this for you.");
            yield break;
        }
        if (!UnityEngine.Profiling.Profiler.supported)
        {
            req.Error(400, "profiler not supported here", "Use a Development build (control-pbe build dev) or the editor.");
            yield break;
        }
        float seconds = Mathf.Clamp(req.GetFloat("seconds", 10f), 1f, 60f);
        Directory.CreateDirectory(Path.GetDirectoryName(path));
        UnityEngine.Profiling.Profiler.logFile = path;
        UnityEngine.Profiling.Profiler.enableBinaryLog = true;
        UnityEngine.Profiling.Profiler.enabled = true;
        yield return new WaitForSecondsRealtime(seconds);
        UnityEngine.Profiling.Profiler.enabled = false;
        UnityEngine.Profiling.Profiler.enableBinaryLog = false;
        UnityEngine.Profiling.Profiler.logFile = "";
        req.Ok(new Dictionary<string, object>
        {
            { "ok", true }, { "path", path }, { "seconds", seconds },
            { "open", "Unity Profiler window > Load, or drag the .raw file into the Profiler" },
        });
    }

    private Dictionary<string, object> Net()
    {
        var nm = NetworkManager.Singleton;
        if (nm == null || !nm.IsListening)
        {
            return new Dictionary<string, object> { { "ok", true }, { "listening", false } };
        }
        object rttMs = null;
        try
        {
            if (!nm.IsServer) rttMs = nm.NetworkConfig.NetworkTransport.GetCurrentRtt(NetworkManager.ServerClientId);
        }
        catch
        {
            // Transport doesn't report RTT.
        }

        // Turn pacing from GameManager state changes: how long each phase lasted on this client.
        var phases = new List<object>();
        for (int i = 1; i < stateHistory.Count; i++)
        {
            phases.Add(new Dictionary<string, object>
            {
                { "state", stateHistory[i - 1]["state"] },
                { "seconds", Math.Round((double)stateHistory[i]["time"] - (double)stateHistory[i - 1]["time"], 3) },
            });
        }

        return new Dictionary<string, object>
        {
            { "ok", true },
            { "listening", true },
            { "isServer", nm.IsServer },
            { "connectedClients", nm.IsServer ? nm.ConnectedClientsIds.Count : (object)null },
            { "rttMs", rttMs },
            { "phaseDurations", phases.Skip(Math.Max(0, phases.Count - 40)).ToList() },
        };
    }

    private IEnumerator QuitNextFrame()
    {
        yield return null;
        Application.Quit();
    }
}
#endif
