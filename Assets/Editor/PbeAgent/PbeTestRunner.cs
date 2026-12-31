// Runs EditMode or PlayMode tests for control-pbe and writes the result to
// Temp/pbe-agent/last-test-run.json, which survives the domain reload that
// PlayMode tests cause. The CLI polls /tests/result until "finished" is true.
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEditor.TestTools.TestRunner.Api;
using UnityEngine;

namespace Pbe.Agent.Editor
{
    public static class PbeTestRunner
    {
        private static TestRunnerApi api;
        private static Callbacks callbacks;

        private static string ResultPath
        {
            get
            {
                var dir = Path.Combine(Path.GetDirectoryName(Application.dataPath), "Temp", "pbe-agent");
                Directory.CreateDirectory(dir);
                return Path.Combine(dir, "last-test-run.json");
            }
        }

        // Called from the bridge's static constructor, so callbacks are registered again after every reload.
        public static void EnsureCallbacks()
        {
            if (api != null) return;
            api = ScriptableObject.CreateInstance<TestRunnerApi>();
            callbacks = new Callbacks();
            api.RegisterCallbacks(callbacks);
        }

        public static void Run(PbeRequest req)
        {
            var modeArg = (req.Get("mode", "editmode") ?? "editmode").ToLowerInvariant();
            var mode = modeArg == "playmode" ? TestMode.PlayMode : TestMode.EditMode;
            if (EditorApplication.isPlaying)
            {
                req.Error(409, "editor is in Play Mode", "Run `control-pbe editor stop` before running tests.");
                return;
            }
            EnsureCallbacks();
            Write(new Dictionary<string, object> { { "finished", false }, { "mode", mode.ToString() }, { "startedAt", System.DateTime.UtcNow.ToString("o") } });
            var filter = new Filter { testMode = mode };
            var nameFilter = req.Get("filter");
            if (!string.IsNullOrEmpty(nameFilter)) filter.testNames = new[] { nameFilter };
            api.Execute(new ExecutionSettings(filter));
            req.Ok(new Dictionary<string, object> { { "ok", true }, { "mode", mode.ToString() }, { "poll", "/tests/result" } });
        }

        public static void Result(PbeRequest req)
        {
            var path = ResultPath;
            if (!File.Exists(path))
            {
                req.Error(404, "no test run yet", "Start one with `control-pbe editor test editmode`.");
                return;
            }
            req.Respond(200, File.ReadAllText(path));
        }

        private static void Write(Dictionary<string, object> value)
        {
            File.WriteAllText(ResultPath, PbeJson.Write(value));
        }

        private sealed class Callbacks : ICallbacks
        {
            public void RunStarted(ITestAdaptor testsToRun) { }
            public void TestStarted(ITestAdaptor test) { }
            public void TestFinished(ITestResultAdaptor result) { }

            public void RunFinished(ITestResultAdaptor result)
            {
                var failures = new List<object>();
                Collect(result, failures);
                Write(new Dictionary<string, object>
                {
                    { "finished", true },
                    { "ok", result.FailCount == 0 },
                    { "status", result.TestStatus.ToString() },
                    { "passed", result.PassCount },
                    { "failed", result.FailCount },
                    { "skipped", result.SkipCount },
                    { "inconclusive", result.InconclusiveCount },
                    { "durationSeconds", result.Duration },
                    { "failures", failures },
                    { "finishedAt", System.DateTime.UtcNow.ToString("o") },
                });
            }

            private static void Collect(ITestResultAdaptor node, List<object> failures)
            {
                if (!node.HasChildren && node.TestStatus == TestStatus.Failed)
                {
                    failures.Add(new Dictionary<string, object>
                    {
                        { "name", node.Test.FullName },
                        { "message", node.Message },
                        { "stack", node.StackTrace },
                    });
                }
                if (!node.HasChildren) return;
                foreach (var child in node.Children) Collect(child, failures);
            }
        }
    }
}
