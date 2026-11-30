"""Extract the bridge runtime asset from Ver13 tools/data.js."""
import argparse
import base64
import gzip
import io
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image

OUTPUT = Path(__file__).with_name("crew") / "marie-v13.bin"


def decode(encoded, dtype):
    return np.frombuffer(base64.b64decode(encoded), dtype=dtype)


def build(source):
    data = json.loads(source.read_text().strip().removeprefix("const MARIE_DATA=").removesuffix(";"))
    mesh = decode(data["meshMarie"], "<f4").reshape(-1, 8)
    rig = data["rig"]
    order = decode(rig["order"], "<u4")
    offsets = decode(rig["offsets"], "<u4")
    joints = decode(rig["joints"], "<u2")
    weights = decode(rig["weights"], "<f4")
    blink = next(entry for entry in rig["morphs"] if entry["name"] == "target_13")
    blink_deltas = np.zeros((len(offsets) - 1, 3), dtype="<f4")
    blink_deltas[decode(blink["indices"], "<u4")] = decode(blink["delta"], "<f4").reshape(-1, 3)

    # Share vertices only at identical position, normal, UV and skin source.
    scaled = np.rint(mesh * 8192)
    assert scaled.min() >= -32768 and scaled.max() <= 32767
    quantized = scaled.astype("<i2")
    keys = np.column_stack((quantized, order)).astype("<i4")
    unique, index = np.unique(keys, axis=0, return_inverse=True)
    assert len(unique) < 65536 and len(offsets) < 65536 and joints.max() < 256
    vertices = unique[:, :8].astype("<i2").tobytes()
    sources = unique[:, 8].astype("<u2").tobytes()
    indices = index.astype("<u2").tobytes()
    joint_data = joints.astype("u1").tobytes()
    weight_data = np.rint(weights * 65535).astype("<u2").tobytes()
    blink_data = np.rint(blink_deltas * 32767).astype("<i2").tobytes()

    images = []
    materials = []
    for material in data["manifest"]["materials"]:
        uri = data["textures"][material["textureMarie"]]
        image = Image.open(io.BytesIO(base64.b64decode(uri.split(",", 1)[1]))).convert("RGBA")
        image.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
        result = io.BytesIO()
        image.save(result, format="WEBP", quality=90, method=6)
        images.append(result.getvalue())
        materials.append({
            "start": material["vertexStart"], "count": material["vertexCount"],
            "highlight": "EyeHighlight" in material["name"],
            "skirt": "Tops" in material["name"], "bytes": len(images[-1]),
        })
    header = json.dumps({
        "bones": rig["bones"], "materials": materials, "vertices": len(unique),
        "indices": len(index), "sources": len(offsets), "influences": len(joints),
    }, separators=(",", ":")).encode()
    payload = b"".join((struct.pack("<I", len(header)), header, vertices, sources, indices,
                        offsets.tobytes(), joint_data, weight_data, blink_data, *images))
    OUTPUT.write_bytes(gzip.compress(payload, compresslevel=9, mtime=0))
    print(f"{len(unique):,} vertices, {len(index)//3:,} triangles, {OUTPUT.stat().st_size:,} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Ver13 tools/data.js")
    build(parser.parse_args().source)
