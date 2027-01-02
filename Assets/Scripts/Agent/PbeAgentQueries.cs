#if UNITY_EDITOR || DEVELOPMENT_BUILD
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Pbe.Agent;
using Unity.Netcode;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;

public static class PbeAgentQueries
{
    private const int MaxStateHistory = 200;

    private static GameState? lastState;
    private static readonly List<Dictionary<string, object>> StateHistory = new List<Dictionary<string, object>>();

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
    private static void ResetForPlaySession()
    {
        lastState = null;
        StateHistory.Clear();
        GameManager.OnStateChange -= OnStateChange;
        GameManager.OnStateChange += OnStateChange;
    }

    private static void OnStateChange(GameState state)
    {
        lastState = state;
        StateHistory.Add(new Dictionary<string, object>
        {
            { "state", state.ToString() },
            { "time", Math.Round(Time.realtimeSinceStartupAsDouble, 3) },
            { "frame", Time.frameCount },
        });
        if (StateHistory.Count > MaxStateHistory) StateHistory.RemoveAt(0);
    }

    public static string Identity()
    {
        var nm = NetworkManager.Singleton;
        return PbeJson.Write(new Dictionary<string, object>
        {
            { "ok", true },
            { "role", PbePlayerIdentity.Role.ToString().ToLowerInvariant() },
            { "profile", PbePlayerIdentity.AuthProfile },
            { "identitySource", PbePlayerIdentity.Source },
            { "tags", PbePlayerIdentity.Tags },
            { "isEditor", Application.isEditor },
            { "isPlaying", Application.isPlaying },
            { "scene", SceneManager.GetActiveScene().path },
            { "isListening", nm != null && nm.IsListening },
            { "isHost", nm != null && nm.IsHost },
            { "isServer", nm != null && nm.IsServer },
            { "isClient", nm != null && nm.IsClient },
        });
    }

    public static string State()
    {
        var trainers = new List<object>();
        foreach (var t in UnityEngine.Object.FindObjectsByType<Trainer>(FindObjectsSortMode.None).OrderBy(t => t.OwnerClientId))
        {
            trainers.Add(new Dictionary<string, object>
            {
                { "name", t.trainerName },
                { "ownerClientId", t.OwnerClientId },
                { "isLocal", t.IsOwner },
                { "active", Describe(SafeGet(() => t.GetActivePokemon())) },
                { "team", SafeGet(() => t.GetPokemonTeam())?.Where(p => p != null).Select(p => (object)Describe(p)).ToList() },
            });
        }
        return PbeJson.Write(new Dictionary<string, object>
        {
            { "ok", true },
            { "role", PbePlayerIdentity.Role.ToString().ToLowerInvariant() },
            { "gameState", lastState?.ToString() },
            { "stateHistory", StateHistory.Skip(Math.Max(0, StateHistory.Count - 40)).ToList() },
            { "trainers", trainers },
            { "timeScale", Time.timeScale },
        });
    }

    private static T SafeGet<T>(Func<T> get) where T : class
    {
        try { return get(); }
        catch (Exception) { return null; }
    }

    private static Dictionary<string, object> Describe(Pokemon p)
    {
        if (p == null) return null;
        return new Dictionary<string, object>
        {
            { "species", p.GetSpeciesName() },
            { "nickname", p.GetNickname() },
            { "hp", p.GetHPStat() },
            { "maxHp", p.GetMaxHPStat() },
            { "fainted", p.IsDead() },
        };
    }

    private static IEnumerable<UIDocument> Documents()
    {
        return UnityEngine.Object.FindObjectsByType<UIDocument>(FindObjectsSortMode.None)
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

    public static string Ui(int limit = 400)
    {
        var items = new List<object>();
        foreach (var doc in Documents())
        {
            doc.rootVisualElement.Query<VisualElement>().ForEach(e =>
            {
                if (items.Count >= limit || !IsShown(e)) return;
                var text = (e as TextElement)?.text;
                if (string.IsNullOrEmpty(e.name) && string.IsNullOrEmpty(text) && !(e is Button)) return;
                var item = new Dictionary<string, object>
                {
                    { "doc", doc.gameObject.name },
                    { "name", e.name },
                    { "type", e.GetType().Name },
                    { "enabled", e.enabledInHierarchy },
                };
                if (!string.IsNullOrEmpty(text)) item["text"] = text;
                if (e is ProgressBar bar)
                {
                    item["value"] = bar.value;
                    item["max"] = bar.highValue;
                }
                items.Add(item);
            });
        }
        return PbeJson.Write(new Dictionary<string, object> { { "ok", true }, { "count", items.Count }, { "elements", items } });
    }

    public static string Layout(float minFontPx = 10f)
    {
        var docs = new List<object>();
        var problemCount = 0;
        foreach (var doc in Documents())
        {
            var panelRect = doc.rootVisualElement.panel.visualTree.layout;
            var scale = panelRect.width > 0 ? Screen.width / panelRect.width : 0f;
            var offscreen = new List<object>();
            var tinyText = new List<object>();
            var overlaps = new List<object>();
            doc.rootVisualElement.Query<VisualElement>().ForEach(e =>
            {
                if (!IsShown(e)) return;
                var box = e.worldBound;
                if (box.width < 1f || box.height < 1f) return;
                var text = (e as TextElement)?.text;
                var named = !string.IsNullOrEmpty(e.name);
                if ((named || !string.IsNullOrEmpty(text)) && !Inside(panelRect, box))
                    offscreen.Add(Describe(e, box));
                if (!string.IsNullOrEmpty(text) && e.resolvedStyle.fontSize * scale < minFontPx - 0.05f)
                    tinyText.Add(new Dictionary<string, object> { { "name", e.name }, { "text", text }, { "screenPx", Math.Round(e.resolvedStyle.fontSize * scale, 1) } });
            });
            doc.rootVisualElement.Query<VisualElement>().ForEach(parent =>
            {
                if (!IsShown(parent)) return;
                var regions = parent.Children()
                    .Where(c => !string.IsNullOrEmpty(c.name) && c.resolvedStyle.position == Position.Absolute && IsShown(c) && c.worldBound.width >= 1f && c.worldBound.height >= 1f)
                    .ToList();
                for (var i = 0; i < regions.Count; i++)
                for (var j = i + 1; j < regions.Count; j++)
                {
                    var a = regions[i].worldBound;
                    var b = regions[j].worldBound;
                    var w = Mathf.Min(a.xMax, b.xMax) - Mathf.Max(a.xMin, b.xMin);
                    var h = Mathf.Min(a.yMax, b.yMax) - Mathf.Max(a.yMin, b.yMin);
                    if (w > 1f && h > 1f)
                        overlaps.Add(new Dictionary<string, object> { { "a", regions[i].name }, { "b", regions[j].name }, { "width", Math.Round(w, 1) }, { "height", Math.Round(h, 1) } });
                }
            });
            problemCount += offscreen.Count + tinyText.Count + overlaps.Count;
            docs.Add(new Dictionary<string, object>
            {
                { "doc", doc.gameObject.name },
                { "tree", doc.visualTreeAsset != null ? doc.visualTreeAsset.name : null },
                { "panel", new Dictionary<string, object> { { "width", Math.Round(panelRect.width, 1) }, { "height", Math.Round(panelRect.height, 1) }, { "scale", Math.Round(scale, 3) } } },
                { "offscreen", offscreen },
                { "tinyText", tinyText },
                { "overlaps", overlaps },
            });
        }
        return PbeJson.Write(new Dictionary<string, object>
        {
            { "ok", problemCount == 0 },
            { "screen", new Dictionary<string, object> { { "width", Screen.width }, { "height", Screen.height } } },
            { "minFontPx", minFontPx },
            { "problems", problemCount },
            { "documents", docs },
        });
    }

    private static bool Inside(Rect outer, Rect inner)
    {
        return inner.xMin >= outer.xMin - 1f && inner.yMin >= outer.yMin - 1f && inner.xMax <= outer.xMax + 1f && inner.yMax <= outer.yMax + 1f;
    }

    private static Dictionary<string, object> Describe(VisualElement e, Rect box)
    {
        return new Dictionary<string, object>
        {
            { "name", e.name },
            { "type", e.GetType().Name },
            { "x", Math.Round(box.x, 1) }, { "y", Math.Round(box.y, 1) }, { "width", Math.Round(box.width, 1) }, { "height", Math.Round(box.height, 1) },
        };
    }

    public static string Click(string name, string docName = null)
    {
        foreach (var doc in Documents())
        {
            if (docName != null && doc.gameObject.name != docName) continue;
            var el = doc.rootVisualElement.Q(name);
            if (el == null || !IsShown(el)) continue;
            var button = el as Button ?? el.Q<Button>();
            if (button == null) return Fail($"'{name}' is not a button and has no button inside", "Run `control-pbe ui` and click a Button element or a template that contains one.");
            if (!button.enabledInHierarchy) return Fail($"'{name}' is disabled", "Wait for the menu with `control-pbe wait-ui <name>`, then click again.");
            using (var evt = NavigationSubmitEvent.GetPooled())
            {
                evt.target = button;
                button.SendEvent(evt);
            }
            return PbeJson.Write(new Dictionary<string, object> { { "ok", true }, { "clicked", button.name }, { "doc", doc.gameObject.name } });
        }
        return Fail($"no visible element named '{name}'", "Run `control-pbe ui` to list visible elements; the menu may not be showing yet.");
    }

    public static async Awaitable<string> Screenshot(string path, int superSize = 1)
    {
        await Awaitable.EndOfFrameAsync();
        var tex = ScreenCapture.CaptureScreenshotAsTexture(Mathf.Clamp(superSize, 1, 4));
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            File.WriteAllBytes(path, tex.EncodeToPNG());
            return PbeJson.Write(new Dictionary<string, object>
            {
                { "ok", true }, { "path", path }, { "width", tex.width }, { "height", tex.height }, { "frame", Time.frameCount },
            });
        }
        finally
        {
            UnityEngine.Object.Destroy(tex);
        }
    }

    public static string Fingerprint()
    {
        var cam = Camera.main;
        object hdrOutput = null;
        try
        {
            var hdr = HDROutputSettings.main;
            hdrOutput = new Dictionary<string, object> { { "available", hdr.available }, { "active", hdr.available && hdr.active } };
        }
        catch (Exception)
        {
            hdrOutput = "unsupported";
        }

        int q = QualitySettings.GetQualityLevel();
        return PbeJson.Write(new Dictionary<string, object>
        {
            { "ok", true },
            { "isEditor", Application.isEditor },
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
            { "volumes", UnityEngine.Object.FindObjectsByType<Volume>(FindObjectsSortMode.None).Select(v => (object)new Dictionary<string, object>
                {
                    { "name", v.name }, { "enabled", v.isActiveAndEnabled }, { "isGlobal", v.isGlobal }, { "weight", v.weight },
                    { "profile", v.sharedProfile != null ? v.sharedProfile.name : null },
                    { "overrides", v.sharedProfile != null ? v.sharedProfile.components.Where(c => c.active).Select(c => (object)c.GetType().Name).ToList() : null },
                }).ToList()
            },
            { "camera", cam == null ? null : new Dictionary<string, object>
                {
                    { "name", cam.name },
                    { "allowHDR", cam.allowHDR },
                    { "allowMSAA", cam.allowMSAA },
                    { "renderingPath", cam.actualRenderingPath.ToString() },
                    { "clearFlags", cam.clearFlags.ToString() },
                    { "effects", cam.GetComponents<MonoBehaviour>().Where(c => c != null).Select(c => (object)new Dictionary<string, object>
                        {
                            { "type", c.GetType().FullName }, { "enabled", c.enabled },
                        }).ToList()
                    },
                }
            },
            { "hdrOutput", hdrOutput },
        });
    }

    public static string Net()
    {
        var nm = NetworkManager.Singleton;
        if (nm == null || !nm.IsListening) return PbeJson.Write(new Dictionary<string, object> { { "ok", true }, { "listening", false } });

        object rttMs = null;
        if (!nm.IsServer)
        {
            try { rttMs = nm.NetworkConfig.NetworkTransport.GetCurrentRtt(NetworkManager.ServerClientId); }
            catch (Exception) { rttMs = "unsupported"; }
        }

        var phases = new List<object>();
        for (int i = 1; i < StateHistory.Count; i++)
        {
            phases.Add(new Dictionary<string, object>
            {
                { "state", StateHistory[i - 1]["state"] },
                { "seconds", Math.Round((double)StateHistory[i]["time"] - (double)StateHistory[i - 1]["time"], 3) },
            });
        }

        return PbeJson.Write(new Dictionary<string, object>
        {
            { "ok", true },
            { "listening", true },
            { "isServer", nm.IsServer },
            { "connectedClients", nm.IsServer ? nm.ConnectedClientsIds.Count : (object)null },
            { "rttMs", rttMs },
            { "phaseDurations", phases.Skip(Math.Max(0, phases.Count - 40)).ToList() },
        });
    }

    private static string Fail(string error, string hint)
    {
        return PbeJson.Write(new Dictionary<string, object> { { "ok", false }, { "error", error }, { "hint", hint } });
    }
}
#endif
