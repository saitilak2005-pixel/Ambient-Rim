using System;
using System.Threading;
using NAudio.CoreAudioApi;
using NAudio.CoreAudioApi.Interfaces;
using NAudio.Dsp;
using NAudio.Wave;

namespace AmbientVisualizer.Services;

/// <summary>
/// Real-time WASAPI loopback audio analyzer capturing 100% of system audio output.
/// Runs a 1024-point Hamming-windowed FFT, isolates 20-150 Hz low-end bass energy,
/// and applies a 16-frame rolling-baseline spectral flux onset detector so rim lights
/// and kinetic lyrics pulse cleanly on real kick drums and bass hits.
/// </summary>
public sealed class AudioBeatAnalyzer : IMMNotificationClient, IDisposable
{
    private const int FftLength = 1024;
    private const int FftLog2 = 10;
    private const int HistoryLength = 16;

    private readonly object _syncLock = new();
    private readonly float[] _sampleRing = new float[FftLength];
    private readonly float[] _hammingWindow = new float[FftLength];
    private readonly Complex[] _fftBuffer = new Complex[FftLength];
    private readonly double[] _bassHistory = new double[HistoryLength];

    private int _ringIndex;
    private int _historyIndex;
    private int _historyCount;

    private MMDeviceEnumerator? _deviceEnumerator;
    private WasapiLoopbackCapture? _capture;
    private bool _disposed;

    private double _smoothedBass;
    private double _previousBass;
    private double _beatPulse;

    public double Sensitivity { get; set; } = 1.35;
    public double CurrentBassLevel => Volatile.Read(ref _smoothedBass);
    public double CurrentBeatPulse => Volatile.Read(ref _beatPulse);

    public AudioBeatAnalyzer()
    {
        for (int i = 0; i < FftLength; i++)
        {
            _hammingWindow[i] = (float)(0.54 - (0.46 * Math.Cos((2.0 * Math.PI * i) / (FftLength - 1))));
        }
    }

    public void Start()
    {
        lock (_syncLock)
        {
            if (_disposed) return;

            try
            {
                _deviceEnumerator ??= new MMDeviceEnumerator();
                _deviceEnumerator.RegisterEndpointNotificationCallback(this);
            }
            catch
            {
                // Ignore registration failures on headless or restricted environments
            }

            StartCaptureInternal();
        }
    }

    private void StartCaptureInternal()
    {
        StopCaptureInternal();

        try
        {
            _capture = new WasapiLoopbackCapture();
            _capture.DataAvailable += OnAudioDataAvailable;
            _capture.RecordingStopped += OnRecordingStopped;
            _capture.StartRecording();
        }
        catch
        {
            // No active output endpoint or muted device; smoothly decay to silence
            DecayToSilence();
        }
    }

    private void StopCaptureInternal()
    {
        if (_capture == null) return;

        try
        {
            _capture.DataAvailable -= OnAudioDataAvailable;
            _capture.RecordingStopped -= OnRecordingStopped;
            _capture.StopRecording();
            _capture.Dispose();
        }
        catch
        {
            // Ignore device-already-invalidated exceptions during hot-swap
        }
        finally
        {
            _capture = null;
        }
    }

    private void OnAudioDataAvailable(object? sender, WaveInEventArgs e)
    {
        if (_capture == null || e.BytesRecorded <= 0)
        {
            DecayToSilence();
            return;
        }

        WaveFormat fmt = _capture.WaveFormat;
        int channels = Math.Max(1, fmt.Channels);
        int bytesPerSample = Math.Max(1, fmt.BitsPerSample / 8);
        int frameBytes = channels * bytesPerSample;
        int frameCount = e.BytesRecorded / frameBytes;

        if (frameCount <= 0)
        {
            DecayToSilence();
            return;
        }

        double maxAbs = 0.0;

        for (int f = 0; f < frameCount; f++)
        {
            int offset = f * frameBytes;
            float mono = 0f;

            if (fmt.Encoding == WaveFormatEncoding.IeeeFloat && bytesPerSample == 4)
            {
                for (int c = 0; c < channels; c++)
                {
                    mono += BitConverter.ToSingle(e.Buffer, offset + (c * 4));
                }
                mono /= channels;
            }
            else if (bytesPerSample == 2)
            {
                for (int c = 0; c < channels; c++)
                {
                    mono += BitConverter.ToInt16(e.Buffer, offset + (c * 2)) / 32768f;
                }
                mono /= channels;
            }

            double absVal = Math.Abs(mono);
            if (absVal > maxAbs) maxAbs = absVal;

            _sampleRing[_ringIndex] = mono;
            _ringIndex = (_ringIndex + 1) % FftLength;
        }

        if (maxAbs < 0.0004)
        {
            DecayToSilence();
            return;
        }

        AnalyzeSpectrum(fmt.SampleRate);
    }

    private void AnalyzeSpectrum(int sampleRate)
    {
        for (int i = 0; i < FftLength; i++)
        {
            int idx = (_ringIndex + i) % FftLength;
            _fftBuffer[i].X = _sampleRing[idx] * _hammingWindow[i];
            _fftBuffer[i].Y = 0f;
        }

        FastFourierTransform.FFT(true, FftLog2, _fftBuffer);

        double hzPerBin = (double)sampleRate / FftLength;
        int minBin = Math.Max(1, (int)Math.Floor(20.0 / hzPerBin));
        int maxBin = Math.Min((FftLength / 2) - 1, (int)Math.Ceiling(150.0 / hzPerBin));

        double energySum = 0.0;
        int binCount = 0;

        for (int bin = minBin; bin <= maxBin; bin++)
        {
            double re = _fftBuffer[bin].X;
            double im = _fftBuffer[bin].Y;
            double mag = Math.Sqrt((re * re) + (im * im));
            // Give slightly higher weight to fundamental kick band (45-105 Hz)
            double freq = bin * hzPerBin;
            double weight = (freq >= 45.0 && freq <= 105.0) ? 1.25 : 0.90;
            energySum += mag * weight;
            binCount++;
        }

        double rawBass = binCount > 0 ? energySum / binCount : 0.0;
        double scaled = Math.Clamp(rawBass * 18.0 * Math.Clamp(Sensitivity, 0.3, 3.5), 0.0, 1.0);

        // Rolling 16-frame adaptive bass floor for spectral flux onset detection
        double historySum = 0.0;
        for (int i = 0; i < _historyCount; i++)
        {
            historySum += _bassHistory[i];
        }
        double historyMean = _historyCount > 0 ? historySum / _historyCount : scaled * 0.85;

        _bassHistory[_historyIndex] = scaled;
        _historyIndex = (_historyIndex + 1) % HistoryLength;
        if (_historyCount < HistoryLength) _historyCount++;

        // Fast attack (0.48), smooth musical decay (0.14)
        double alpha = scaled > _smoothedBass ? 0.48 : 0.14;
        double nextBass = _smoothedBass + ((scaled - _smoothedBass) * alpha);

        // Onset impulse locks onto positive bass transient above local rolling baseline
        double fluxAboveBaseline = Math.Max(0.0, scaled - (historyMean * 1.18));
        double derivative = Math.Max(0.0, scaled - _previousBass);
        double onsetStrength = Math.Clamp((fluxAboveBaseline * 2.8) + (derivative * 1.55), 0.0, 1.0);
        double nextPulse = onsetStrength > _beatPulse
            ? _beatPulse + ((onsetStrength - _beatPulse) * 0.72)
            : _beatPulse * 0.84;

        _previousBass = scaled;
        Volatile.Write(ref _smoothedBass, Math.Clamp(nextBass, 0.0, 1.0));
        Volatile.Write(ref _beatPulse, Math.Clamp(nextPulse, 0.0, 1.0));
    }

    private void DecayToSilence()
    {
        double decayedBass = _smoothedBass * 0.88;
        double decayedPulse = _beatPulse * 0.80;
        Volatile.Write(ref _smoothedBass, decayedBass < 0.002 ? 0.0 : decayedBass);
        Volatile.Write(ref _beatPulse, decayedPulse < 0.002 ? 0.0 : decayedPulse);
    }

    private void OnRecordingStopped(object? sender, StoppedEventArgs e)
    {
        if (_disposed) return;
        if (e.Exception != null)
        {
            lock (_syncLock)
            {
                if (!_disposed) StartCaptureInternal();
            }
        }
    }

    public void OnDefaultDeviceChanged(DataFlow flow, Role role, string defaultDeviceId)
    {
        if (flow == DataFlow.Render && (role == Role.Multimedia || role == Role.Console))
        {
            lock (_syncLock)
            {
                if (!_disposed) StartCaptureInternal();
            }
        }
    }

    public void OnDeviceStateChanged(string deviceId, DeviceState newState) { }
    public void OnDeviceAdded(string pwstrDeviceId) { }
    public void OnDeviceRemoved(string deviceId) { }
    public void OnPropertyValueChanged(string pwstrDeviceId, PropertyKey key) { }

    public void Dispose()
    {
        lock (_syncLock)
        {
            if (_disposed) return;
            _disposed = true;
            StopCaptureInternal();

            if (_deviceEnumerator != null)
            {
                try { _deviceEnumerator.UnregisterEndpointNotificationCallback(this); } catch { }
                _deviceEnumerator.Dispose();
                _deviceEnumerator = null;
            }
        }
    }
}
