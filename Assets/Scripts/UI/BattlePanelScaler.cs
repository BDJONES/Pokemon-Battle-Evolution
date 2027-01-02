using UnityEngine;
using UnityEngine.UIElements;

[RequireComponent(typeof(UIDocument))]
public class BattlePanelScaler : MonoBehaviour
{
    private const string CompactClass = "compact";
    private const string StackedClass = "stacked";

    [SerializeField] private StyleSheet responsiveStyles;
    [SerializeField] private Vector2 compactLayoutSize = new Vector2(800f, 600f);
    [SerializeField] private float minScale = 0.72f;
    [SerializeField] private float stackedBelowWidth = 1030f;

    private UIDocument document;
    private PanelSettings runtimeSettings;
    private Vector2 fullLayoutSize;

    private void Awake()
    {
        document = GetComponent<UIDocument>();
        fullLayoutSize = document.panelSettings.referenceResolution;
        runtimeSettings = Instantiate(document.panelSettings);
        runtimeSettings.name = document.panelSettings.name;
        runtimeSettings.scaleMode = PanelScaleMode.ConstantPixelSize;
        document.panelSettings = runtimeSettings;
        Apply();
    }

    private void Update() => Apply();

    private void OnDestroy()
    {
        if (runtimeSettings != null) Destroy(runtimeSettings);
    }

    private void Apply()
    {
        var screen = new Vector2(Screen.width, Screen.height);
        if (screen.x <= 0f || screen.y <= 0f) return;

        var fullScale = FitScale(screen, fullLayoutSize);
        var scale = ResolveScale(screen, fullLayoutSize, compactLayoutSize, minScale);
        if (!Mathf.Approximately(runtimeSettings.scale, scale)) runtimeSettings.scale = scale;

        var root = document.rootVisualElement?.panel?.visualTree;
        if (root == null) return;
        if (!root.styleSheets.Contains(responsiveStyles)) root.styleSheets.Add(responsiveStyles);
        var compact = scale > fullScale;
        root.EnableInClassList(CompactClass, compact);
        root.EnableInClassList(StackedClass, compact && screen.x / scale < stackedBelowWidth);
    }

    public static float ResolveScale(Vector2 screen, Vector2 fullLayout, Vector2 compactLayout, float minScale)
    {
        return Mathf.Max(FitScale(screen, fullLayout), Mathf.Min(minScale, FitScale(screen, compactLayout)));
    }

    private static float FitScale(Vector2 screen, Vector2 layout)
    {
        return Mathf.Min(screen.x / layout.x, screen.y / layout.y);
    }
}
