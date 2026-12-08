using System;
using System.Windows;
using System.Windows.Controls;
using AmbientVisualizer.Services;
using Forms = System.Windows.Forms;

namespace AmbientVisualizer;

public partial class SettingsWindow : Window
{
    private readonly Action<VisualizerSettings, bool> _onSettingsUpdated;
    private VisualizerSettings _workingCopy;
    private bool _suppressEvents = true;

    public SettingsWindow(VisualizerSettings currentSettings, Action<VisualizerSettings, bool> onSettingsUpdated)
    {
        _workingCopy = currentSettings.Clone();
        _onSettingsUpdated = onSettingsUpdated;

        InitializeComponent();
        PopulateMonitors();
        RefreshFromSettings(_workingCopy);
    }

    private void PopulateMonitors()
    {
        SpecificMonitorCombo.Items.Clear();
        int index = 1;
        foreach (Forms.Screen screen in Forms.Screen.AllScreens)
        {
            string label = $"Display {index}: {screen.DeviceName} ({screen.Bounds.Width}x{screen.Bounds.Height}){(screen.Primary ? " [Primary]" : "")}";
            SpecificMonitorCombo.Items.Add(new ComboBoxItem { Content = label, Tag = screen.DeviceName });
            index++;
        }
    }

    public void RefreshFromSettings(VisualizerSettings settings)
    {
        _suppressEvents = true;
        _workingCopy = settings.Clone();

        OverlayEnabledCheck.IsChecked = _workingCopy.OverlayEnabled;
        MiniPlayerVisibleCheck.IsChecked = _workingCopy.MiniPlayerVisible;
        AutoHideFullscreenCheck.IsChecked = _workingCopy.AutoHideInFullscreen;
        DynamicColorsCheck.IsChecked = _workingCopy.UseDynamicAlbumColors;

        PrimaryHexBox.Text = _workingCopy.CustomPrimaryColorHex;
        SecondaryHexBox.Text = _workingCopy.CustomSecondaryColorHex;

        SelectComboByTag(RimPresetCombo, _workingCopy.RimPreset.ToString());
        SelectComboByTag(MonitorModeCombo, _workingCopy.MonitorMode.ToString());
        SelectComboByTag(SpecificMonitorCombo, _workingCopy.SpecificMonitorDeviceName);
        SpecificMonitorCombo.Visibility = _workingCopy.MonitorMode == MonitorTargetMode.SpecificMonitor
            ? Visibility.Visible
            : Visibility.Collapsed;

        SensitivitySlider.Value = _workingCopy.BassSensitivity;
        ThicknessSlider.Value = _workingCopy.GlowThickness;
        OpacitySlider.Value = _workingCopy.GlowOpacity;
        CornerRadiusSlider.Value = _workingCopy.RimCornerRadius;
        SyncOffsetSlider.Value = _workingCopy.LyricsSyncOffsetMs;

        UpdateValueLabels();
        _suppressEvents = false;
    }

    private static void SelectComboByTag(System.Windows.Controls.ComboBox combo, string tag)
    {
        foreach (object item in combo.Items)
        {
            if (item is ComboBoxItem cbi && string.Equals(cbi.Tag?.ToString(), tag, StringComparison.OrdinalIgnoreCase))
            {
                combo.SelectedItem = cbi;
                return;
            }
        }
        if (combo.Items.Count > 0) combo.SelectedIndex = 0;
    }

    private void UpdateValueLabels()
    {
        SensitivityValueText.Text = $"{SensitivitySlider.Value:0.00}x";
        ThicknessValueText.Text = $"{ThicknessSlider.Value:0} px";
        OpacityValueText.Text = $"{Math.Round(OpacitySlider.Value * 100)}%";
        CornerRadiusValueText.Text = $"{CornerRadiusSlider.Value:0} px";
        int offset = (int)Math.Round(SyncOffsetSlider.Value);
        SyncOffsetValueText.Text = offset >= 0 ? $"+{offset} ms" : $"{offset} ms";
    }

    private void PushChanges(bool monitorsChanged)
    {
        if (_suppressEvents) return;

        _workingCopy.OverlayEnabled = OverlayEnabledCheck.IsChecked == true;
        _workingCopy.MiniPlayerVisible = MiniPlayerVisibleCheck.IsChecked == true;
        _workingCopy.AutoHideInFullscreen = AutoHideFullscreenCheck.IsChecked == true;
        _workingCopy.UseDynamicAlbumColors = DynamicColorsCheck.IsChecked == true;

        _workingCopy.CustomPrimaryColorHex = PrimaryHexBox.Text.Trim();
        _workingCopy.CustomSecondaryColorHex = SecondaryHexBox.Text.Trim();

        if (RimPresetCombo.SelectedItem is ComboBoxItem presetItem &&
            Enum.TryParse<RimPresetMode>(presetItem.Tag?.ToString(), out RimPresetMode preset))
        {
            _workingCopy.RimPreset = preset;
        }

        if (MonitorModeCombo.SelectedItem is ComboBoxItem modeItem &&
            Enum.TryParse<MonitorTargetMode>(modeItem.Tag?.ToString(), out MonitorTargetMode mode))
        {
            _workingCopy.MonitorMode = mode;
        }

        if (SpecificMonitorCombo.SelectedItem is ComboBoxItem screenItem)
        {
            _workingCopy.SpecificMonitorDeviceName = screenItem.Tag?.ToString() ?? string.Empty;
        }

        SpecificMonitorCombo.Visibility = _workingCopy.MonitorMode == MonitorTargetMode.SpecificMonitor
            ? Visibility.Visible
            : Visibility.Collapsed;

        _workingCopy.BassSensitivity = SensitivitySlider.Value;
        _workingCopy.GlowThickness = ThicknessSlider.Value;
        _workingCopy.GlowOpacity = OpacitySlider.Value;
        _workingCopy.RimCornerRadius = CornerRadiusSlider.Value;
        _workingCopy.LyricsSyncOffsetMs = (int)Math.Round(SyncOffsetSlider.Value);

        UpdateValueLabels();
        _onSettingsUpdated(_workingCopy.Clone(), monitorsChanged);
    }

    private void OnControlChanged(object sender, RoutedEventArgs e) => PushChanges(false);
    private void OnMonitorChanged(object sender, SelectionChangedEventArgs e) => PushChanges(true);
    private void OnTextControlChanged(object sender, TextChangedEventArgs e) => PushChanges(false);
    private void OnSliderValueChanged(object sender, RoutedPropertyChangedEventArgs<double> e) => PushChanges(false);
    private void OnCloseClick(object sender, RoutedEventArgs e) => Close();
}
