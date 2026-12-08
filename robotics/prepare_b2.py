"""Prepare render and collision assets from the pinned Unitree B2 MJCF checkout."""

import argparse
from pathlib import Path
import xml.etree.ElementTree as ET

import numpy as np
import trimesh
from trimesh.visual.material import PBRMaterial
from trimesh.visual.texture import TextureVisuals


ROOT = Path(__file__).resolve().parent
RENDER = ROOT.parent / "public/assets/robots/b2.glb"


def vector(element, key, default):
    return np.fromstring(element.get(key, default), sep=" ")


def transform(element):
    matrix = trimesh.transformations.quaternion_matrix(vector(element, "quat", "1 0 0 0"))
    matrix[:3, 3] = vector(element, "pos", "0 0 0")
    return matrix


def render_body(scene, body, parent, assets):
    name = body.attrib["name"]
    scene.graph.update(frame_from=parent, frame_to=name, matrix=transform(body))
    for geom in body.findall("geom[@mesh]"):
        link = geom.attrib["mesh"]
        if link.startswith("fake_"):
            continue
        mesh = trimesh.load(assets / f"{link}.obj", force="mesh", skip_materials=True)
        mesh.merge_vertices(merge_tex=True, merge_norm=True)
        face_budget = 38000 if link == "base_link" else 4400
        if len(mesh.faces) > face_budget:
            mesh = mesh.simplify_quadric_decimation(face_count=face_budget)
        shade = (
            [40, 47, 44, 255] if ("_foot" in link or "_calf" in link or link.endswith("_link") and link != "base_link")
            else [56, 70, 70, 255] if link == "unitree_ladar"
            else [205, 215, 205, 255] if link.startswith("logo")
            else [164, 171, 160, 255] if "protect" in link
            else [153, 165, 158, 255]
        )
        mesh.visual = TextureVisuals(material=PBRMaterial(baseColorFactor=shade, metallicFactor=.15, roughnessFactor=.62))
        scene.add_geometry(mesh, node_name=f"mesh_{link}", geom_name=link, parent_node_name=name, transform=transform(geom))
    for child in body.findall("body"):
        render_body(scene, child, name, assets)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source", type=Path, help="Path to unitree_robots/b2 in unitree_mujoco")
    args = cli.parse_args()
    xml = ET.parse(args.source / "b2.xml")
    body = xml.find("./worldbody/body")
    body.set("pos", "0 0 0")
    scene = trimesh.Scene()
    render_body(scene, body, scene.graph.base_frame, args.source / "assets")
    RENDER.parent.mkdir(parents=True, exist_ok=True)
    RENDER.write_bytes(scene.export(file_type="glb", include_normals=True))
    xml.getroot().remove(xml.find("asset"))
    for link in xml.iter("body"):
        for visual in link.findall("geom[@mesh]"):
            link.remove(visual)
    xml.find("compiler").attrib.pop("meshdir")
    xml.getroot().remove(xml.find("keyframe"))
    ET.indent(xml)
    xml.write(ROOT / "b2-collision.xml", encoding="utf-8", xml_declaration=True)
    (ROOT / "LICENSE-Unitree-B2.txt").write_bytes((args.source.parent.parent / "LICENSE").read_bytes())


if __name__ == "__main__":
    main()
