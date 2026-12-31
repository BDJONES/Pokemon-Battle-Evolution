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

    public static PbeRole Role { get { Resolve(); return role; } }

    public static string AuthProfile { get { Resolve(); return authProfile; } }

    public static string Source { get { Resolve(); return source; } }

    public static string[] Tags { get { Resolve(); return tags; } }

    private static void Resolve()
    {
        if (resolved) return;
        resolved = true;

        var argRole = GetArg("-pbe-role");
        var argProfile = GetArg("-pbe-profile");
        if (argRole != null || argProfile != null)
        {
            source = "commandline";
            role = ParseRole(argRole);
            authProfile = Sanitize(argProfile);
            return;
        }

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
                    authProfile = Sanitize("VP" + ShortHash(Application.dataPath));
                    Debug.LogWarning($"[pbe-agent] Virtual player has no profile: tag; using derived profile {authProfile}. Tag it profile:<name> in Window > Multiplayer Play Mode.");
                }
                return;
            }
        }

#if UNITY_EDITOR
        if (TryGetParrelSyncArgument(out bool isClone, out string cloneArgument))
        {
            source = "parrelsync";
            authProfile = Sanitize(isClone ? cloneArgument : "Primary");
            role = ParseRole(isClone ? cloneArgument : null);
            return;
        }

        authProfile = "Primary";
#else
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

    // Upstream API differs by version: package 1.x has Unity.Multiplayer.Playmode.CurrentPlayer.ReadOnlyTags(),
    // the engine module has Unity.Multiplayer.PlayMode.CurrentPlayer.Tags. Drop the fallback once only one exists.
    // https://docs.unity3d.com/Packages/com.unity.multiplayer.playmode@1.4/api/Unity.Multiplayer.Playmode.CurrentPlayer.html
    // https://docs.unity.com/en-us/engine/6000.7/script-reference/unity/multiplayer/playmode/currentplayer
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
