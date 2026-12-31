// Every running bridge (editor, editor play mode, MPPM virtual player, ParrelSync
// clone, dev build) writes one small JSON file into a shared temp folder, so the
// control-pbe CLI can find all of them without knowing which tool started them.
//
//   <temp>/pbe-agent/instances/<pid>-<kind>.json
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;

namespace Pbe.Agent
{
    public static class PbeInstanceRegistry
    {
        public static string Directory
        {
            get
            {
                var dir = Path.Combine(Path.GetTempPath(), "pbe-agent", "instances");
                System.IO.Directory.CreateDirectory(dir);
                return dir;
            }
        }

        private static string FileFor(string kind)
        {
            return Path.Combine(Directory, Process.GetCurrentProcess().Id + "-" + kind + ".json");
        }

        public static void Register(string kind, int port, Dictionary<string, object> extra)
        {
            var info = new Dictionary<string, object>
            {
                { "pid", Process.GetCurrentProcess().Id },
                { "kind", kind },
                { "port", port },
                { "startedAt", DateTime.UtcNow.ToString("o") },
            };
            if (extra != null)
            {
                foreach (var kv in extra) info[kv.Key] = kv.Value;
            }
            try
            {
                File.WriteAllText(FileFor(kind), PbeJson.Write(info));
            }
            catch (Exception e)
            {
                UnityEngine.Debug.LogWarning("[pbe-agent] Could not write instance file: " + e.Message);
            }
        }

        public static void Unregister(string kind)
        {
            try
            {
                var f = FileFor(kind);
                if (File.Exists(f)) File.Delete(f);
            }
            catch
            {
                // A stale file is harmless: `control-pbe cleanup` removes it.
            }
        }
    }
}
