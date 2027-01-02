using System.Collections.Generic;
using System.Linq;
using System.Text;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.SceneManagement;

public static class PbeUrpMigration
{
    const string UrpPackage = "Packages/com.unity.render-pipelines.universal";
    static readonly ShaderTagId RenderPipelineTag = new ShaderTagId("RenderPipeline");
    static readonly string[] PipelineAgnosticPrefixes = { "Skybox/", "UI/", "Sprites/", "Hidden/", "GUI/", "TextMeshPro/", "Unlit/" };

    [MenuItem("Tools/PBE/URP/Assign URP Terrain Material")]
    static void AssignTerrainMaterialMenu() => Debug.Log(AssignTerrainMaterial());

    [MenuItem("Tools/PBE/URP/Convert Terrain Trees")]
    static void ConvertTerrainTreesMenu() => Debug.Log(ConvertTerrainTrees());

    [MenuItem("Tools/PBE/URP/Report")]
    static void ReportMenu() => Debug.Log(Report());

    public static string AssignTerrainMaterial()
    {
        if (!UsesUrp())
            return "urp-terrain: failed: URP is not the active pipeline yet. Run the Render Pipeline Converter with Rendering Settings first.";

        var terrainLit = FindUrpTerrainLit();
        if (terrainLit == null)
            return "urp-terrain: failed: no TerrainLit material found in " + UrpPackage;

        var dirty = OpenScenes().Where(s => s.isDirty).Select(s => s.path).ToList();
        if (dirty.Count > 0)
            return "urp-terrain: failed: save or revert these scenes first: " + string.Join(", ", dirty);

        var setup = EditorSceneManager.GetSceneManagerSetup();
        var log = new StringBuilder("urp-terrain:");
        try
        {
            foreach (var path in BuildScenePaths())
            {
                var scene = EditorSceneManager.OpenScene(path, OpenSceneMode.Additive);
                var changed = 0;
                foreach (var terrain in TerrainsIn(scene))
                {
                    if (terrain.materialTemplate != null && IsUrpShader(terrain.materialTemplate.shader))
                        continue;
                    terrain.materialTemplate = terrainLit;
                    EditorUtility.SetDirty(terrain);
                    changed++;
                }
                if (changed > 0)
                {
                    EditorSceneManager.MarkSceneDirty(scene);
                    EditorSceneManager.SaveScene(scene);
                }
                log.Append($" {path}: {changed} terrain(s) set to {terrainLit.name};");
            }
        }
        finally
        {
            EditorSceneManager.RestoreSceneManagerSetup(setup);
        }
        return log.ToString();
    }

    public static string ConvertTerrainTrees()
    {
        if (!UsesUrp())
            return "urp-trees: failed: URP is not the active pipeline yet. Run the Render Pipeline Converter with Rendering Settings first.";

        var lit = Shader.Find("Universal Render Pipeline/Lit");
        if (lit == null)
            return "urp-trees: failed: shader Universal Render Pipeline/Lit not found";

        var dirty = OpenScenes().Where(s => s.isDirty).Select(s => s.path).ToList();
        if (dirty.Count > 0)
            return "urp-trees: failed: save or revert these scenes first: " + string.Join(", ", dirty);

        var prefabPaths = new SortedSet<string>();
        var terrainData = new List<TerrainData>();
        var setup = EditorSceneManager.GetSceneManagerSetup();
        try
        {
            foreach (var path in BuildScenePaths())
            {
                var scene = EditorSceneManager.OpenScene(path, OpenSceneMode.Additive);
                foreach (var terrain in TerrainsIn(scene).Where(t => t.terrainData != null))
                {
                    terrainData.Add(terrain.terrainData);
                    foreach (var proto in terrain.terrainData.treePrototypes.Where(t => t.prefab != null && t.prefab.GetComponent<Tree>() != null))
                        prefabPaths.Add(AssetDatabase.GetAssetPath(proto.prefab));
                }
            }
        }
        finally
        {
            EditorSceneManager.RestoreSceneManagerSetup(setup);
        }

        if (prefabPaths.Count == 0)
            return "urp-trees: no Tree Editor trees on the build scene terrains";

        var folder = EnsureFolder("Assets/Materials/URP/Trees");
        var log = new StringBuilder("urp-trees:");
        foreach (var path in prefabPaths)
        {
            var root = PrefabUtility.LoadPrefabContents(path);
            try
            {
                var name = System.IO.Path.GetFileNameWithoutExtension(path);
                var filter = root.GetComponent<MeshFilter>();
                var renderer = root.GetComponent<MeshRenderer>();
                if (filter == null || filter.sharedMesh == null || renderer == null)
                {
                    log.Append($" {path}: skipped, no mesh;");
                    continue;
                }

                var mesh = Object.Instantiate(filter.sharedMesh);
                mesh.name = name;
                AssetDatabase.CreateAsset(mesh, AssetDatabase.GenerateUniqueAssetPath($"{folder}/{name}.asset"));
                filter.sharedMesh = mesh;

                renderer.sharedMaterials = renderer.sharedMaterials
                    .Select(m => CreateTreeMaterial(lit, m, name, folder))
                    .ToArray();

                Object.DestroyImmediate(root.GetComponent<Tree>());
                PrefabUtility.SaveAsPrefabAsset(root, path);
                log.Append($" {path}: mesh tree with {renderer.sharedMaterials.Length} URP material(s);");
            }
            finally
            {
                PrefabUtility.UnloadPrefabContents(root);
            }
        }

        foreach (var data in terrainData.Distinct())
        {
            data.RefreshPrototypes();
            EditorUtility.SetDirty(data);
        }
        AssetDatabase.SaveAssets();
        return log.ToString();
    }

    static Material CreateTreeMaterial(Shader lit, Material source, string treeName, string folder)
    {
        var leaf = source != null && source.shader != null && source.shader.name.Contains("Leaves");
        var material = new Material(lit) { name = $"{treeName}_{(leaf ? "Leaves" : "Bark")}" };
        if (source != null && source.HasProperty("_MainTex"))
            material.SetTexture("_BaseMap", source.GetTexture("_MainTex"));
        if (source != null && source.HasProperty("_Color"))
            material.SetColor("_BaseColor", source.GetColor("_Color"));
        material.SetFloat("_Smoothness", 0.1f);
        material.SetFloat("_AlphaClip", 1f);
        material.SetFloat("_Cutoff", source != null && source.HasProperty("_Cutoff") ? source.GetFloat("_Cutoff") : 0.3f);
        material.EnableKeyword("_ALPHATEST_ON");
        material.renderQueue = (int)RenderQueue.AlphaTest;
        if (leaf)
        {
            material.SetFloat("_Cull", (float)CullMode.Off);
            material.doubleSidedGI = true;
        }
        AssetDatabase.CreateAsset(material, AssetDatabase.GenerateUniqueAssetPath($"{folder}/{material.name}.mat"));
        return material;
    }

    static string EnsureFolder(string path)
    {
        var parts = path.Split('/');
        var current = parts[0];
        foreach (var part in parts.Skip(1))
        {
            var next = current + "/" + part;
            if (!AssetDatabase.IsValidFolder(next))
                AssetDatabase.CreateFolder(current, part);
            current = next;
        }
        return path;
    }

    public static string Report()
    {
        var sb = new StringBuilder();
        sb.AppendLine("urp-report");
        sb.AppendLine("pipeline: " + (GraphicsSettings.defaultRenderPipeline != null ? GraphicsSettings.defaultRenderPipeline.name : "Built-in"));
        var levels = QualitySettings.names;
        for (var i = 0; i < levels.Length; i++)
        {
            var rp = QualitySettings.GetRenderPipelineAssetAt(i);
            sb.AppendLine($"quality {levels[i]}: {(rp != null ? rp.name : "none (uses default)")}");
        }

        var buildAssets = new HashSet<string>(AssetDatabase.GetDependencies(BuildScenePaths().ToArray(), true));
        var nonUrp = AssetDatabase.FindAssets("t:Material", new[] { "Assets" })
            .Select(guid => AssetDatabase.GUIDToAssetPath(guid))
            .Select(p => (path: p, mat: AssetDatabase.LoadAssetAtPath<Material>(p)))
            .Where(m => m.mat != null && !IsUrpShader(m.mat.shader))
            .OrderByDescending(m => buildAssets.Contains(m.path))
            .ThenBy(m => m.path)
            .ToList();
        sb.AppendLine($"materials not on a URP shader: {nonUrp.Count} ({nonUrp.Count(m => buildAssets.Contains(m.path))} used by build scenes)");
        foreach (var m in nonUrp)
            sb.AppendLine($"  {(buildAssets.Contains(m.path) ? "[build] " : "")}{m.path} -> {(m.mat.shader != null ? m.mat.shader.name : "missing shader")}");

        var setup = EditorSceneManager.GetSceneManagerSetup();
        try
        {
            foreach (var path in BuildScenePaths())
            {
                var scene = EditorSceneManager.OpenScene(path, OpenSceneMode.Additive);
                foreach (var terrain in TerrainsIn(scene))
                {
                    var template = terrain.materialTemplate;
                    sb.AppendLine($"terrain {path}/{terrain.name}: material {(template != null ? template.name + " (" + template.shader.name + ")" : "none")}");
                    if (terrain.terrainData == null)
                        continue;
                    foreach (var proto in terrain.terrainData.treePrototypes.Where(t => t.prefab != null))
                    {
                        var treeEditor = proto.prefab.GetComponent<Tree>() != null;
                        sb.AppendLine($"  tree {proto.prefab.name}: {(treeEditor ? "Tree Editor tree (Built-in only)" : "mesh or SpeedTree")}");
                    }
                }
                var cameras = scene.GetRootGameObjects().SelectMany(g => g.GetComponentsInChildren<Camera>(true)).Count();
                sb.AppendLine($"scene {path}: {cameras} camera(s) in the scene file");
            }
        }
        finally
        {
            EditorSceneManager.RestoreSceneManagerSetup(setup);
        }
        return sb.ToString();
    }

    static bool UsesUrp() =>
        GraphicsSettings.defaultRenderPipeline != null &&
        GraphicsSettings.defaultRenderPipeline.GetType().Name == "UniversalRenderPipelineAsset";

    static bool IsUrpShader(Shader shader)
    {
        if (shader == null)
            return false;
        if (PipelineAgnosticPrefixes.Any(p => shader.name.StartsWith(p)))
            return true;
        for (var i = 0; i < shader.subshaderCount; i++)
        {
            if (shader.FindSubshaderTagValue(i, RenderPipelineTag).name == "UniversalPipeline")
                return true;
        }
        return false;
    }

    static Material FindUrpTerrainLit() =>
        AssetDatabase.FindAssets("TerrainLit t:Material", new[] { UrpPackage })
            .Select(guid => AssetDatabase.GUIDToAssetPath(guid))
            .Where(p => System.IO.Path.GetFileNameWithoutExtension(p) == "TerrainLit")
            .Select(p => AssetDatabase.LoadAssetAtPath<Material>(p))
            .FirstOrDefault(m => m != null);

    static IEnumerable<string> BuildScenePaths() =>
        EditorBuildSettings.scenes.Where(s => s.enabled).Select(s => s.path);

    static IEnumerable<Scene> OpenScenes() =>
        Enumerable.Range(0, SceneManager.sceneCount).Select(i => SceneManager.GetSceneAt(i));

    static IEnumerable<Terrain> TerrainsIn(Scene scene) =>
        scene.GetRootGameObjects().SelectMany(g => g.GetComponentsInChildren<Terrain>(true));
}
