// Development builds for control-pbe. Two entry points:
//   - the editor bridge route /build/dev (editor open)
//   - batch mode, when the editor is closed:
//       Unity.exe -batchmode -quit -projectPath <repo> -executeMethod Pbe.Agent.Editor.PbeBuild.DevBuildFromCommandLine -pbeOut Builds/Dev -logFile Logs/pbe-build.log
// Output goes to Builds/Dev (gitignored). Development builds include the agent bridge and
// the profiler connection; release builds never do.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Pbe.Agent.Editor
{
    public static class PbeBuild
    {
        public const string DefaultOut = "Builds/Dev";
        public const string ExeName = "PokemonBattleEvolution.exe";

        public static void DevBuild(PbeRequest req)
        {
            if (EditorApplication.isPlaying)
            {
                req.Error(409, "editor is in Play Mode", "Run `control-pbe editor stop` first.");
                return;
            }
            if (req.Get("dryRun") == "true")
            {
                req.Ok(Plan(req.Get("out", DefaultOut)));
                return;
            }
            var report = Build(req.Get("out", DefaultOut));
            req.Respond(report.TryGetValue("ok", out var ok) && ok is bool b && b ? 200 : 500, PbeJson.Write(report));
        }

        public static void DevBuildFromCommandLine()
        {
            var args = Environment.GetCommandLineArgs();
            var outDir = DefaultOut;
            for (int i = 0; i < args.Length - 1; i++)
            {
                if (args[i] == "-pbeOut") outDir = args[i + 1];
            }
            var report = Build(outDir);
            Debug.Log("[pbe-agent] build result " + PbeJson.Write(report));
            EditorApplication.Exit(report.TryGetValue("ok", out var ok) && ok is bool b && b ? 0 : 1);
        }

        private static string[] Scenes()
        {
            return EditorBuildSettings.scenes.Where(s => s.enabled).Select(s => s.path).ToArray();
        }

        private static Dictionary<string, object> Plan(string outDir)
        {
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "dryRun", true },
                { "scenes", Scenes() },
                { "output", Path.Combine(outDir, ExeName) },
                { "target", BuildTarget.StandaloneWindows64.ToString() },
                { "options", "Development, ConnectWithProfiler off" },
            };
        }

        private static Dictionary<string, object> Build(string outDir)
        {
            var scenes = Scenes();
            if (scenes.Length == 0)
            {
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "error", "no enabled scenes in Build Settings" },
                    { "hint", "Add scenes under File > Build Profiles, then rebuild." },
                };
            }

            var options = new BuildPlayerOptions
            {
                scenes = scenes,
                locationPathName = Path.Combine(outDir, ExeName),
                target = BuildTarget.StandaloneWindows64,
                options = BuildOptions.Development,
            };
            var report = BuildPipeline.BuildPlayer(options);
            var summary = report.summary;

            var errors = report.steps
                .SelectMany(s => s.messages)
                .Where(m => m.type == LogType.Error || m.type == LogType.Exception)
                .Select(m => (object)m.content)
                .Take(20)
                .ToList();

            return new Dictionary<string, object>
            {
                { "ok", summary.result == BuildResult.Succeeded },
                { "result", summary.result.ToString() },
                { "output", summary.outputPath },
                { "totalSeconds", Math.Round(summary.totalTime.TotalSeconds, 1) },
                { "totalSizeMB", Math.Round(summary.totalSize / (1024.0 * 1024.0), 1) },
                { "errors", errors },
                { "scenes", scenes },
            };
        }
    }
}
