using System;
using System.IO;
using System.Text.Json;

namespace AmbientVisualizer.Services;

public enum MonitorTargetMode
{
    PrimaryMonitor,
    AllMonitors,
    SpecificMonitor
}

public enum RimPresetMode
{
    Ambient,
    Reactive,
    Pulse
}

public sealed class VisualizerSettings
{
    public bool OverlayEnabled { get; set; } = true;
    public bool MiniPlayerVisible { get; set; } = true;
    public bool UseDynamicAlbumColors { get; set; } = true;
    public string CustomPrimaryColorHex { get; set; } = "#F59E0B";
    public string CustomSecondaryColorHex { get; set; } = "#EA580C";
    public MonitorTargetMode MonitorMode { get; set; } = MonitorTargetMode.PrimaryMonitor;
    public string SpecificMonitorDeviceName { get; set; } = string.Empty;
    public RimPresetMode RimPreset { get; set; } = RimPresetMode.Reactive;
    public double BassSensitivity { get; set; } = 1.35;
    public double GlowThickness { get; set; } = 9.0;
    public double GlowOpacity { get; set; } = 0.88;
    public double RimCornerRadius { get; set; } = 14.0;
    public int LyricsSyncOffsetMs { get; set; } = 0;
    public bool AutoHideInFullscreen { get; set; } = true;

    public VisualizerSettings Clone() => (VisualizerSettings)MemberwiseClone();
}

public sealed class SettingsManager
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNameCaseInsensitive = true
    };

    public string SettingsFilePath { get; }

    public SettingsManager()
    {
        string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        string folder = Path.Combine(appData, "AmbientRimVisualizer");
        Directory.CreateDirectory(folder);
        SettingsFilePath = Path.Combine(folder, "settings.json");
    }

    public VisualizerSettings Load()
    {
        try
        {
            if (File.Exists(SettingsFilePath))
            {
                string json = File.ReadAllText(SettingsFilePath);
                VisualizerSettings? parsed = JsonSerializer.Deserialize<VisualizerSettings>(json, JsonOptions);
                if (parsed != null) return parsed;
            }
        }
        catch
        {
            // Fall back to clean defaults if settings.json is corrupted
        }

        var defaults = new VisualizerSettings();
        Save(defaults);
        return defaults;
    }

    public void Save(VisualizerSettings settings)
    {
        try
        {
            string json = JsonSerializer.Serialize(settings, JsonOptions);
            File.WriteAllText(SettingsFilePath, json);
        }
        catch
        {
            // Ignore transient file-lock errors
        }
    }
}
