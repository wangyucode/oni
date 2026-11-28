from concurrent.futures import ProcessPoolExecutor
import json
import os
from pathlib import Path
from shutil import copyfile
import sys
from tempfile import TemporaryDirectory

from PIL import Image, ImageOps, UnidentifiedImageError


RASTER_EXTENSIONS = {".png", ".jpg", ".jpeg"}


def optimize_image(job):
    source, destination, category = job
    if category == "otherCount" or source.suffix.lower() not in RASTER_EXTENSIONS:
        copyfile(source, destination)
        return

    try:
        image = Image.open(source)
    except UnidentifiedImageError:
        # The V3 undefined icon was cached as an HTML error page.
        if source.name != "undefined.png" or not source.read_bytes().lstrip().lower().startswith(b"<!doctype html"):
            raise
        image = Image.new("RGBA", (1, 1))
        with image:
            image.save(destination, format="WEBP", quality=82, method=6)
        return True

    with image:
        image = ImageOps.exif_transpose(image)
        if "A" in image.getbands() or "transparency" in image.info:
            image = image.convert("RGBA")
        else:
            image = image.convert("RGB")
        if category == "tintedPngCount":
            image.thumbnail((256, 256), Image.Resampling.LANCZOS)
            image.save(destination, format="PNG", optimize=True)
        else:
            image.thumbnail((512, 512), Image.Resampling.LANCZOS)
            image.save(destination, format="WEBP", quality=82, method=6)


def main(source_dir, output_dir, manifest_path, report_path):
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest["defaultImageExt"] != "webp":
        raise ValueError("Image optimization requires defaultImageExt=webp")
    tinted = set(manifest["tintedPngImages"])
    sources = sorted(path for path in source_dir.rglob("*") if path.is_file())
    if not sources:
        raise ValueError(f"No source images in {source_dir}")

    counts = dict(webpCount=0, tintedPngCount=0, otherCount=0)
    source_bytes = 0
    output_dir.parent.mkdir(parents=True, exist_ok=True)
    # Encode everything before updating the output tree.
    with TemporaryDirectory(prefix=".images-", dir=output_dir.parent) as temp:
        staging = Path(temp)
        jobs = {}
        for source in sources:
            relative = source.relative_to(source_dir)
            extension = relative.suffix.lower()
            if extension == ".png" and relative.name in tinted:
                category = "tintedPngCount"
            elif extension in RASTER_EXTENSIONS or extension == ".webp":
                if extension in RASTER_EXTENSIONS:
                    relative = relative.with_suffix(".webp")
                category = "webpCount"
            else:
                category = "otherCount"
            if relative in jobs:
                raise ValueError(f"Multiple sources map to {relative}")

            destination = staging / relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            jobs[relative] = (source, destination, category)
            source_bytes += source.stat().st_size
            counts[category] += 1

        with ProcessPoolExecutor(max_workers=min(8, os.cpu_count() or 1)) as workers:
            placeholders = [
                path.as_posix()
                for path, used_placeholder in zip(jobs, workers.map(optimize_image, jobs.values()))
                if used_placeholder
            ]
        outputs = {relative: destination.stat().st_size for relative, (_, destination, _) in jobs.items()}

        for relative in outputs:
            target = output_dir / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            (staging / relative).replace(target)
        for old_file in output_dir.rglob("*"):
            if (old_file.is_file() or old_file.is_symlink()) and old_file.relative_to(output_dir) not in outputs:
                old_file.unlink()

    output_bytes = sum(outputs.values())
    savings = round(100 * (1 - output_bytes / source_bytes), 2) if source_bytes else 0
    largest = sorted(outputs.items(), key=lambda item: (-item[1], item[0]))[:10]
    report = {
        "totalSourceBytes": source_bytes,
        "totalOutputBytes": output_bytes,
        "savingsPercent": savings,
        **counts,
        "placeholderFiles": placeholders,
        "largestOutputFiles": [{"path": path.as_posix(), "bytes": size} for path, size in largest],
    }
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"{len(sources):,} images: {source_bytes:,} → {output_bytes:,} bytes ({savings:.2f}% saved). "
        f"{counts['webpCount']:,} WebP, {counts['tintedPngCount']:,} tinted PNG, "
        f"{counts['otherCount']:,} other. {len(placeholders)} placeholder(s)."
    )


if __name__ == "__main__":
    main(*map(Path, sys.argv[1:]))
