using System;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using UnityEngine;

internal sealed class SpriteExport
{
    private readonly string directory;
    private readonly Dictionary<int, string> files = new Dictionary<int, string>();
    private readonly HashSet<int> tinted = new HashSet<int>();
    private readonly HashSet<string> names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

    internal SpriteExport(string directory) => this.directory = directory;
    internal int Count => files.Count;
    internal int TintedCount => tinted.Count;

    internal object Icon(Sprite sprite, Color color)
    {
        if (sprite == null) return null;
        int id = sprite.GetInstanceID();
        if (!files.TryGetValue(id, out var file))
        {
            string name = Regex.Replace(sprite.name ?? "", "[^A-Za-z0-9_.-]", "_").Trim('.');
            if (name.Length == 0) name = "sprite";
            file = name + ".png";
            for (int suffix = 2; !names.Add(file); suffix++) file = name + "-" + suffix + ".png";
            try { File.WriteAllBytes(Path.Combine(directory, file), ReadPng(sprite)); }
            catch { names.Remove(file); throw; }
            files.Add(id, file);
        }

        string tintHex = null;
        if (!color.Equals(Color.white))
        {
            tintHex = ColorUtility.ToHtmlStringRGBA(color);
            tinted.Add(id);
        }
        return new { file, tintHex };
    }

    private static byte[] ReadPng(Sprite sprite)
    {
        var texture = sprite.texture;
        Rect? rect = null;
        if (!sprite.packed || sprite.packingRotation == SpritePackingRotation.None)
        {
            try { rect = sprite.textureRect; }
            catch (UnityException) { /* Tight packing exposes geometry and UVs instead. */ }
        }

        int width = Mathf.Max(1, Mathf.RoundToInt(sprite.rect.width));
        int height = Mathf.Max(1, Mathf.RoundToInt(sprite.rect.height));
        var previous = RenderTexture.active;
        var target = RenderTexture.GetTemporary(texture.width, texture.height, 0, RenderTextureFormat.ARGB32);
        Texture2D readback = null;
        Texture2D png = null;
        try
        {
            Graphics.Blit(texture, target);
            RenderTexture.active = target;
            png = new Texture2D(width, height, TextureFormat.RGBA32, false);
            if (rect.HasValue)
            {
                var crop = rect.Value;
                // Unused pixels around a trimmed atlas sprite must remain transparent.
                png.SetPixels32(new Color32[width * height]);
                var offset = sprite.textureRectOffset;
                png.ReadPixels(crop, Mathf.RoundToInt(offset.x), Mathf.RoundToInt(offset.y), false);
            }
            else
            {
                readback = new Texture2D(texture.width, texture.height, TextureFormat.RGBA32, false);
                readback.ReadPixels(new Rect(0, 0, texture.width, texture.height), 0, 0, false);
                png.SetPixels32(Unpack(sprite, readback.GetPixels32(), texture.width, texture.height, width, height));
            }
            return ImageConversion.EncodeToPNG(png);
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            if (readback != null) UnityEngine.Object.Destroy(readback);
            if (png != null) UnityEngine.Object.Destroy(png);
        }
    }

    private static Color32[] Unpack(Sprite sprite, Color32[] atlas, int atlasWidth, int atlasHeight, int width, int height)
    {
        var pixels = new Color32[width * height];
        var vertices = sprite.vertices;
        var triangles = sprite.triangles;
        var uv = sprite.uv;
        for (int i = 0; i < vertices.Length; i++)
            vertices[i] = vertices[i] * sprite.pixelsPerUnit + sprite.pivot;
        for (int i = 0; i < triangles.Length; i += 3)
        {
            int ia = triangles[i], ib = triangles[i + 1], ic = triangles[i + 2];
            var a = vertices[ia];
            var b = vertices[ib];
            var c = vertices[ic];
            var ab = b - a;
            var ac = c - a;
            float area = Cross(ab, ac);
            if (area == 0) continue;
            int left = Mathf.Max(0, Mathf.FloorToInt(Mathf.Min(a.x, b.x, c.x)));
            int right = Mathf.Min(width, Mathf.CeilToInt(Mathf.Max(a.x, b.x, c.x)));
            int bottom = Mathf.Max(0, Mathf.FloorToInt(Mathf.Min(a.y, b.y, c.y)));
            int top = Mathf.Min(height, Mathf.CeilToInt(Mathf.Max(a.y, b.y, c.y)));
            for (int y = bottom; y < top; y++)
            for (int x = left; x < right; x++)
            {
                var delta = new Vector2(x + 0.5f, y + 0.5f) - a;
                float v = Cross(delta, ac) / area;
                float w = Cross(ab, delta) / area;
                float u = 1 - v - w;
                if (u < -0.00001f || v < -0.00001f || w < -0.00001f) continue;
                var sample = u * uv[ia] + v * uv[ib] + w * uv[ic];
                int sx = Mathf.Clamp((int)(sample.x * atlasWidth), 0, atlasWidth - 1);
                int sy = Mathf.Clamp((int)(sample.y * atlasHeight), 0, atlasHeight - 1);
                pixels[y * width + x] = atlas[sy * atlasWidth + sx];
            }
        }
        return pixels;
    }

    private static float Cross(Vector2 a, Vector2 b) => a.x * b.y - a.y * b.x;
}
