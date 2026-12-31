// One place that answers "who is this running copy of the game?" for every way
// the game can be started: a dev build launched by control-pbe, a Multiplayer
// Play Mode (MPPM) virtual player, a ParrelSync clone, or the main editor.
//
// Nothing else in the game should ask ParrelSync or MPPM directly. When the
// project drops ParrelSync, delete the ParrelSync block below and nothing else
// changes. Both tools are looked up by reflection, so removing either package
// never breaks compilation.
//
// Note: the game defines its own global `Type` class (Pokemon types), so this file
// always writes System.Type in full.
//
// Order of precedence:
//   1. Command line:  -pbe-role spectator  -pbe-profile spectator1
//   2. MPPM player tags:  "role:spectator", "profile:spectator1" (or a bare "spectator")
//   3. ParrelSync clone argument (the old behavior)
//   4. Defaults: editor -> profile "Primary" (the old behavior), builds -> no profile
using System;
using System.Linq;
using System.Reflection;
using System.Text;
using UnityEngine;

public enum PbeRole
{
    Battler,
    Spectator,
}

public static class PbePlayerIdentity
{
    private static bool resolved;
    private static PbeRole role = PbeRole.Battler;
    private static string authProfile;
    private static string source = "default";
    private static string[] tags = Array.Empty<string>();

    /// <summary>Battler or spectator. Spectator support in gameplay is not built yet.</summary>
    public static PbeRole Role { get { Resolve(); return role; } }

    /// <summary>
    /// Unity Authentication profile, so several copies on one machine sign in as
    /// different anonymous players. Null means "don't call SetProfile".
    /// </summary>
    public static string AuthProfile { get { Resolve(); return authProfile; } }

    /// <summary>Which mechanism decided the identity: commandline, mppm, parrelsync or default.</summary>
    public static string Source { get { Resolve(); return source; } }

    public static string[] Tags { get { Resolve(); return tags; } }

    private static void Resolve()
    {
        if (resolved) return;
        resolved = true;

        // 1. Command line (dev builds launched by `control-pbe launch`).
        var argRole = GetArg("-pbe-role");
        var argProfile = GetArg("-pbe-profile");
        if (argRole != null || argProfile != null)
        {
            source = "commandline";
            role = ParseRole(argRole);
            authProfile = Sanitize(argProfile);
            return;
        }

        // 2. Multiplayer Play Mode.
        if (TryGetMppmTags(out var mppmTags, out bool isMainEditor))
        {
            tags = mppmTags;
            var roleTag = mppmTags.FirstOrDefault(t => t.StartsWith("role:", StringComparison.OrdinalIgnoreCase));
            var bareRole = mppmTags.FirstOrDefault(t => t.Equals("spectator", StringComparison.OrdinalIgnoreCase) || t.Equals("battler", StringComparison.OrdinalIgnoreCase));
            var profileTag = mppmTags.FirstOrDefault(t => t.StartsWith("profile:", StringComparison.OrdinalIgnoreCase));

            if (!isMainEditor || roleTag != null || bareRole != null || profileTag != null)
            {
                source = "mppm";
                role = ParseRole(roleTag != null ? roleTag.Substring(5) : bareRole);
                if (profileTag != null)
                {
                    authProfile = Sanitize(profileTag.Substring(8));
                }
                else if (isMainEditor)
                {
                    authProfile = "Primary";
                }
                else
                {
                    // ASSUMPTION: each virtual player runs from its own folder, so the data path
                    // differs per player. Tag every virtual player with "profile:<name>" to be explicit.
                    authProfile = Sanitize("VP" + ShortHash(Application.dataPath));
                }
                return;
            }
        }

#if UNITY_EDITOR
        // 3. ParrelSync (kept until the project moves fully to MPPM).
        if (TryGetParrelSyncArgument(out bool isClone, out string cloneArgument))
        {
            source = "parrelsync";
            authProfile = Sanitize(isClone ? cloneArgument : "Primary");
            role = ParseRole(isClone ? cloneArgument : null);
            return;
        }

        // 4a. Plain editor: keep the old default profile.
        authProfile = "Primary";
#else
        // 4b. Plain build: keep the old behavior (no profile).
        authProfile = null;
#endif
    }

    private static PbeRole ParseRole(string value)
    {
        if (!string.IsNullOrEmpty(value) && value.IndexOf("spectator", StringComparison.OrdinalIgnoreCase) >= 0)
        {
            return PbeRole.Spectator;
        }
        return PbeRole.Battler;
    }

    private static string GetArg(string name)
    {
        var args = Environment.GetCommandLineArgs();
        for (int i = 0; i < args.Length - 1; i++)
        {
            if (string.Equals(args[i], name, StringComparison.OrdinalIgnoreCase)) return args[i + 1];
        }
        return null;
    }

    // Unity Authentication profiles allow letters, digits, '-' and '_', up to 30 characters.
    private static string Sanitize(string profile)
    {
        if (string.IsNullOrEmpty(profile)) return null;
        var sb = new StringBuilder();
        foreach (var c in profile)
        {
            if (char.IsLetterOrDigit(c) || c == '-' || c == '_') sb.Append(c);
            if (sb.Length == 30) break;
        }
        return sb.Length == 0 ? null : sb.ToString();
    }

    private static string ShortHash(string s)
    {
        unchecked
        {
            uint h = 2166136261;
            foreach (var c in s) h = (h ^ c) * 16777619;
            return h.ToString("x8");
        }
    }

    // MPPM's API moved between versions: the package used
    // Unity.Multiplayer.Playmode.CurrentPlayer.ReadOnlyTags(), newer engine versions expose
    // Unity.Multiplayer.PlayMode.CurrentPlayer.Tags. Reflection handles both.
    private static bool TryGetMppmTags(out string[] result, out bool isMainEditor)
    {
        result = Array.Empty<string>();
        isMainEditor = true;
        System.Type type = FindType("Unity.Multiplayer.PlayMode.CurrentPlayer") ?? FindType("Unity.Multiplayer.Playmode.CurrentPlayer");
        if (type == null) return false;

        try
        {
            object raw = null;
            var tagsProp = type.GetProperty("Tags", BindingFlags.Public | BindingFlags.Static);
            if (tagsProp != null) raw = tagsProp.GetValue(null);
            else
            {
                var method = type.GetMethod("ReadOnlyTags", BindingFlags.Public | BindingFlags.Static, null, System.Type.EmptyTypes, null);
                if (method != null) raw = method.Invoke(null, null);
            }
            if (raw is System.Collections.IEnumerable list)
            {
                result = list.Cast<object>().Select(o => o?.ToString()).Where(s => !string.IsNullOrEmpty(s)).ToArray();
            }

            var mainProp = type.GetProperty("IsMainEditor", BindingFlags.Public | BindingFlags.Static);
            if (mainProp != null && mainProp.GetValue(null) is bool b) isMainEditor = b;
            return true;
        }
        catch (Exception e)
        {
            Debug.LogWarning("[pbe-agent] Could not read Multiplayer Play Mode tags: " + e.Message);
            return false;
        }
    }

#if UNITY_EDITOR
    private static bool TryGetParrelSyncArgument(out bool isClone, out string argument)
    {
        isClone = false;
        argument = null;
        System.Type type = FindType("ParrelSync.ClonesManager");
        if (type == null) return false;
        try
        {
            isClone = (bool)type.GetMethod("IsClone", BindingFlags.Public | BindingFlags.Static).Invoke(null, null);
            if (isClone)
            {
                argument = (string)type.GetMethod("GetArgument", BindingFlags.Public | BindingFlags.Static).Invoke(null, null);
            }
            return true;
        }
        catch (Exception e)
        {
            Debug.LogWarning("[pbe-agent] Could not read ParrelSync clone info: " + e.Message);
            return false;
        }
    }
#endif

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
