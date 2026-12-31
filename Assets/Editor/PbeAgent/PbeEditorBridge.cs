// Editor half of the control-pbe verification skill.
//
// Runs in every editor process (the main editor, MPPM virtual players and
// ParrelSync clones) on 127.0.0.1, ports 47800-47809, and registers itself in
// <temp>/pbe-agent/instances. It covers what only the editor can do: Play Mode,
// tests, dev builds, asset refresh and opening scenes. Everything about the
// running game (state, UI, screenshots, perf) is PbeAgentBridge's job.
//
// It never discards unsaved work: opening a scene is refused while any open
// scene has unsaved changes.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace Pbe.Agent.Editor
{
    [InitializeOnLoad]
    public static class PbeEditorBridge
    {
        private const int FirstPort = 47800;
        private const int LastPort = 47809;
        private const int MaxLogs = 500;

        private static readonly PbeHttpServer Server;
        private static readonly object LogLock = new object();
        private static readonly List<Dictionary<string, object>> Logs = new List<Dictionary<string, object>>();
        private static int logSeq;

        static PbeEditorBridge()
        {
            if (Application.isBatchMode) return; // batch builds and CI don't need a live bridge

            Application.logMessageReceivedThreaded += OnLog;
            Server = new PbeHttpServer(Handle);
            if (!Server.Start(FirstPort, LastPort))
            {
                Debug.LogWarning($"[pbe-agent] Editor bridge found no free port in {FirstPort}-{LastPort}.");
                return;
            }

            PbeInstanceRegistry.Register("editor", Server.Port, new Dictionary<string, object>
            {
                { "projectPath", ProjectRoot },
                { "isMainEditor", IsMainEditor() },
                { "unityVersion", Application.unityVersion },
            });

            EditorApplication.update += Pump;
            AssemblyReloadEvents.beforeAssemblyReload += Shutdown;
            EditorApplication.quitting += Shutdown;
            PbeTestRunner.EnsureCallbacks();
        }

        private static string ProjectRoot => Path.GetDirectoryName(Application.dataPath);

        private static void Pump() => Server?.Pump();

        private static void Shutdown()
        {
            EditorApplication.update -= Pump;
            Server?.Dispose();
            PbeInstanceRegistry.Unregister("editor");
        }

        private static void OnLog(string message, string stack, LogType type)
        {
            lock (LogLock)
            {
                Logs.Add(new Dictionary<string, object>
                {
                    { "seq", ++logSeq },
                    { "type", type.ToString() },
                    { "message", message },
                    { "stack", type == LogType.Error || type == LogType.Exception ? stack : null },
                });
                if (Logs.Count > MaxLogs) Logs.RemoveAt(0);
            }
        }

        // ------------------------------------------------------------ routing

        private static void Handle(PbeRequest req)
        {
            switch (req.Path)
            {
                case "/health": req.Ok(Health()); break;
                case "/play": SetPlaying(req, true); break;
                case "/stop": SetPlaying(req, false); break;
                case "/refresh":
                    AssetDatabase.Refresh();
                    req.Ok(new Dictionary<string, object> { { "ok", true }, { "isCompiling", EditorApplication.isCompiling } });
                    break;
                case "/scene/open": OpenScene(req); break;
                case "/console": req.Ok(ConsoleLogs(req.GetInt("since", 0), req.Get("level"))); break;
                case "/tests/run": PbeTestRunner.Run(req); break;
                case "/tests/result": PbeTestRunner.Result(req); break;
                case "/build/dev": PbeBuild.DevBuild(req); break;
                default:
                    req.Error(404, "unknown route " + req.Path,
                        "Known routes: /health /play /stop /refresh /scene/open /console /tests/run /tests/result /build/dev");
                    break;
            }
        }

        private static Dictionary<string, object> Health()
        {
            var scenes = new List<object>();
            for (int i = 0; i < SceneManager.sceneCount; i++)
            {
                var s = SceneManager.GetSceneAt(i);
                scenes.Add(new Dictionary<string, object> { { "path", s.path }, { "isDirty", s.isDirty }, { "isLoaded", s.isLoaded } });
            }
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "kind", "editor" },
                { "unityVersion", Application.unityVersion },
                { "projectPath", ProjectRoot },
                { "isMainEditor", IsMainEditor() },
                { "isPlaying", EditorApplication.isPlaying },
                { "isPaused", EditorApplication.isPaused },
                { "isCompiling", EditorApplication.isCompiling },
                { "isUpdating", EditorApplication.isUpdating },
                { "openScenes", scenes },
                { "packages", new Dictionary<string, object>
                    {
                        { "multiplayerPlayMode", TypeExists("Unity.Multiplayer.PlayMode.CurrentPlayer") || TypeExists("Unity.Multiplayer.Playmode.CurrentPlayer") },
                        { "parrelSync", TypeExists("ParrelSync.ClonesManager") },
                    }
                },
                { "colorSpace", PlayerSettings.colorSpace.ToString() },
                { "activeBuildTarget", EditorUserBuildSettings.activeBuildTarget.ToString() },
            };
        }

        private static void SetPlaying(PbeRequest req, bool play)
        {
            if (play && EditorApplication.isCompiling)
            {
                req.Error(409, "editor is compiling", "Wait until `control-pbe editor health` shows isCompiling false, then retry.");
                return;
            }
            // Answer first: entering or leaving Play Mode can reload scripts and drop this connection.
            req.Ok(new Dictionary<string, object> { { "ok", true }, { "requested", play ? "play" : "stop" }, { "wasPlaying", EditorApplication.isPlaying } });
            EditorApplication.delayCall += () => EditorApplication.isPlaying = play;
        }

        private static void OpenScene(PbeRequest req)
        {
            var path = req.Get("path");
            if (string.IsNullOrEmpty(path) || !File.Exists(Path.Combine(ProjectRoot, path)))
            {
                req.Error(400, "scene not found: " + path, "Pass a project-relative path such as Assets/Scenes/BattleScene.unity.");
                return;
            }
            if (EditorApplication.isPlaying)
            {
                req.Error(409, "editor is in Play Mode", "Run `control-pbe editor stop` first.");
                return;
            }
            for (int i = 0; i < SceneManager.sceneCount; i++)
            {
                if (SceneManager.GetSceneAt(i).isDirty)
                {
                    req.Error(409, "an open scene has unsaved changes",
                        "Never discard the user's work: ask them to save, or leave this scene open and work in it.");
                    return;
                }
            }
            var scene = EditorSceneManager.OpenScene(path, OpenSceneMode.Single);
            req.Ok(new Dictionary<string, object> { { "ok", true }, { "scene", scene.path } });
        }

        private static Dictionary<string, object> ConsoleLogs(int since, string level)
        {
            List<object> items;
            lock (LogLock)
            {
                items = Logs.Where(l => (int)l["seq"] > since)
                    .Where(l => level == null || level == "all" ||
                                (level == "errors" && ((string)l["type"] == "Error" || (string)l["type"] == "Exception" || (string)l["type"] == "Assert")) ||
                                (level == "warnings" && (string)l["type"] != "Log"))
                    .Cast<object>().ToList();
            }
            return new Dictionary<string, object> { { "ok", true }, { "lastSeq", logSeq }, { "logs", items } };
        }

        private static bool IsMainEditor()
        {
            var type = FindType("Unity.Multiplayer.PlayMode.CurrentPlayer") ?? FindType("Unity.Multiplayer.Playmode.CurrentPlayer");
            var prop = type?.GetProperty("IsMainEditor", System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Static);
            if (prop != null && prop.GetValue(null) is bool b && !b) return false;

            var clones = FindType("ParrelSync.ClonesManager");
            var isClone = clones?.GetMethod("IsClone", System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Static);
            if (isClone != null && isClone.Invoke(null, null) is bool c && c) return false;
            return true;
        }

        private static bool TypeExists(string fullName) => FindType(fullName) != null;

        private static System.Type FindType(string fullName)
        {
            foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
            {
                var t = asm.GetType(fullName, false);
                if (t != null) return t;
            }
            return null;
        }
    }
}
