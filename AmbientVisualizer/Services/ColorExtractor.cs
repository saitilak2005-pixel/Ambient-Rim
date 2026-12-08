using System;
using System.IO;
using Drawing = System.Drawing;
using MediaColor = System.Windows.Media.Color;

namespace AmbientVisualizer.Services;

/// <summary>
/// Downscales album cover art to 48x48 px, filters muddy grays/blacks/whites in HSL space,
/// weights vibrant mid-lightness colors across 36 hue buckets, and returns two distinct
/// boosted neon hues (>= 48 deg hue separation) for rim glow & UI accents.
/// </summary>
public sealed class ColorExtractor
{
    private const int SampleSize = 48;
    private const int HueBuckets = 36;
    private const double MinHueDeltaDegrees = 48.0;

    public (MediaColor Primary, MediaColor Secondary) ExtractVibrantPair(
        byte[]? imageBytes,
        MediaColor fallbackPrimary,
        MediaColor fallbackSecondary)
    {
        if (imageBytes == null || imageBytes.Length < 16)
        {
            return (fallbackPrimary, fallbackSecondary);
        }

        try
        {
            using var ms = new MemoryStream(imageBytes);
            using var original = new Drawing.Bitmap(ms);
            using var scaled = new Drawing.Bitmap(SampleSize, SampleSize);

            using (Drawing.Graphics g = Drawing.Graphics.FromImage(scaled))
            {
                g.InterpolationMode = Drawing.Drawing2D.InterpolationMode.Bilinear;
                g.DrawImage(original, 0, 0, SampleSize, SampleSize);
            }

            double[] bucketWeights = new double[HueBuckets];
            double[] bucketHueSin = new double[HueBuckets];
            double[] bucketHueCos = new double[HueBuckets];
            double[] bucketSatSum = new double[HueBuckets];
            double[] bucketLightSum = new double[HueBuckets];

            for (int y = 0; y < SampleSize; y++)
            {
                for (int x = 0; x < SampleSize; x++)
                {
                    Drawing.Color px = scaled.GetPixel(x, y);
                    if (px.A < 128) continue;

                    RgbToHsl(px.R, px.G, px.B, out double h, out double s, out double l);

                    // Filter out muddy grays, deep blacks, and blown-out whites
                    if (s < 0.18 || l < 0.10 || l > 0.90) continue;

                    double midLightWeight = 1.0 - Math.Abs(l - 0.52) * 1.45;
                    double weight = Math.Max(0.05, s * s * Math.Max(0.15, midLightWeight));

                    int bucket = (int)Math.Floor((h % 360.0) / (360.0 / HueBuckets));
                    bucket = Math.Clamp(bucket, 0, HueBuckets - 1);

                    double rad = h * Math.PI / 180.0;
                    bucketWeights[bucket] += weight;
                    bucketHueSin[bucket] += Math.Sin(rad) * weight;
                    bucketHueCos[bucket] += Math.Cos(rad) * weight;
                    bucketSatSum[bucket] += s * weight;
                    bucketLightSum[bucket] += l * weight;
                }
            }

            int primaryIdx = -1;
            double bestPrimaryWeight = 0.0;

            for (int i = 0; i < HueBuckets; i++)
            {
                if (bucketWeights[i] > bestPrimaryWeight)
                {
                    bestPrimaryWeight = bucketWeights[i];
                    primaryIdx = i;
                }
            }

            if (primaryIdx < 0 || bestPrimaryWeight <= 0.01)
            {
                return (fallbackPrimary, fallbackSecondary);
            }

            double primaryHue = ComputeAverageHue(bucketHueSin[primaryIdx], bucketHueCos[primaryIdx]);
            double primarySat = bucketSatSum[primaryIdx] / bestPrimaryWeight;
            double primaryLight = bucketLightSum[primaryIdx] / bestPrimaryWeight;

            int secondaryIdx = -1;
            double bestSecondaryWeight = 0.0;
            double minSecondaryWeight = bestPrimaryWeight * 0.18;

            for (int i = 0; i < HueBuckets; i++)
            {
                if (i == primaryIdx || bucketWeights[i] < minSecondaryWeight) continue;

                double candHue = ComputeAverageHue(bucketHueSin[i], bucketHueCos[i]);
                double delta = CircularHueDelta(primaryHue, candHue);
                if (delta >= MinHueDeltaDegrees && bucketWeights[i] > bestSecondaryWeight)
                {
                    bestSecondaryWeight = bucketWeights[i];
                    secondaryIdx = i;
                }
            }

            MediaColor primaryColor = BoostForNeonGlow(primaryHue, primarySat, primaryLight);
            MediaColor secondaryColor = secondaryIdx >= 0
                ? BoostForNeonGlow(
                    ComputeAverageHue(bucketHueSin[secondaryIdx], bucketHueCos[secondaryIdx]),
                    bucketSatSum[secondaryIdx] / bestSecondaryWeight,
                    bucketLightSum[secondaryIdx] / bestSecondaryWeight)
                : BoostForNeonGlow((primaryHue + 28.0) % 360.0, Math.Max(0.78, primarySat), 0.50);

            return (primaryColor, secondaryColor);
        }
        catch
        {
            return (fallbackPrimary, fallbackSecondary);
        }
    }

    public static MediaColor ParseHexColor(string? hex, MediaColor fallback)
    {
        if (string.IsNullOrWhiteSpace(hex)) return fallback;
        string clean = hex.Trim().TrimStart('#');
        if (clean.Length == 6 &&
            byte.TryParse(clean[0..2], System.Globalization.NumberStyles.HexNumber, null, out byte r) &&
            byte.TryParse(clean[2..4], System.Globalization.NumberStyles.HexNumber, null, out byte g) &&
            byte.TryParse(clean[4..6], System.Globalization.NumberStyles.HexNumber, null, out byte b))
        {
            return MediaColor.FromRgb(r, g, b);
        }
        return fallback;
    }

    private static MediaColor BoostForNeonGlow(double hue, double sat, double light)
    {
        double boostedSat = Math.Clamp(Math.Max(sat * 1.25, 0.72), 0.68, 0.98);
        double boostedLight = Math.Clamp(light, 0.46, 0.62);
        return HslToMediaColor(hue, boostedSat, boostedLight);
    }

    private static double ComputeAverageHue(double sinSum, double cosSum)
    {
        double deg = Math.Atan2(sinSum, cosSum) * 180.0 / Math.PI;
        return deg < 0 ? deg + 360.0 : deg;
    }

    private static double CircularHueDelta(double h1, double h2)
    {
        double diff = Math.Abs(h1 - h2) % 360.0;
        return diff > 180.0 ? 360.0 - diff : diff;
    }

    private static void RgbToHsl(byte rByte, byte gByte, byte bByte, out double h, out double s, out double l)
    {
        double r = rByte / 255.0;
        double g = gByte / 255.0;
        double b = bByte / 255.0;

        double max = Math.Max(r, Math.Max(g, b));
        double min = Math.Min(r, Math.Min(g, b));
        l = (max + min) / 2.0;

        if (Math.Abs(max - min) < 0.0001)
        {
            h = 0.0;
            s = 0.0;
            return;
        }

        double d = max - min;
        s = l > 0.5 ? d / (2.0 - max - min) : d / (max + min);

        if (max == r) h = ((g - b) / d) + (g < b ? 6.0 : 0.0);
        else if (max == g) h = ((b - r) / d) + 2.0;
        else h = ((r - g) / d) + 4.0;

        h *= 60.0;
    }

    private static MediaColor HslToMediaColor(double h, double s, double l)
    {
        double c = (1.0 - Math.Abs((2.0 * l) - 1.0)) * s;
        double x = c * (1.0 - Math.Abs(((h / 60.0) % 2.0) - 1.0));
        double m = l - (c / 2.0);

        double r1 = 0, g1 = 0, b1 = 0;
        if (h < 60) { r1 = c; g1 = x; }
        else if (h < 120) { r1 = x; g1 = c; }
        else if (h < 180) { g1 = c; b1 = x; }
        else if (h < 240) { g1 = x; b1 = c; }
        else if (h < 300) { r1 = x; b1 = c; }
        else { r1 = c; b1 = x; }

        return MediaColor.FromRgb(
            (byte)Math.Clamp(Math.Round((r1 + m) * 255.0), 0, 255),
            (byte)Math.Clamp(Math.Round((g1 + m) * 255.0), 0, 255),
            (byte)Math.Clamp(Math.Round((b1 + m) * 255.0), 0, 255));
    }
}
