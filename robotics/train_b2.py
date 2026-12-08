"""Optimize B2's load transfer and recovery posture on rough terrain."""

import argparse
import json
import math
from pathlib import Path
import time
import xml.etree.ElementTree as ET

import mujoco
import numpy as np


ROOT = Path(__file__).resolve().parent
DT = .0025
CONTROL_STEPS = 6
LOAD_KG = 5
SHIFT = .11
PROFILE_SEEDS = {"forest": (8, 19, 28, 71, 37, 52, 63), "pasture": (11, 22, 39, 72, 34, 47, 68)}
BASELINE = np.array([145., 7., 1200., 44., 1970., 150., 380., 470.])
LOWER = np.array([120., 5., 900., 32., 1500., 140., 270., 340.])
UPPER = np.array([260., 15., 3400., 380., 5200., 470., 840., 1020.])
HIPS = np.array([.3285, .3285, -.3285, -.3285])
SIDES = np.array([1., -1., 1., -1.])
JOINTS = [f"{leg}_{part}" for leg in ("FL", "FR", "RL", "RR") for part in ("hip", "thigh", "calf")]


def atomic_json(path, value):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    temporary.replace(path)


class Course:
    def __init__(self, profile, seed):
        self.profile = profile
        self.seed = seed
        rng = np.random.default_rng(seed)
        self.phases = rng.uniform(-math.pi, math.pi, size=4)
        self.roll = rng.uniform(-.037, .037)
        self.centers = rng.uniform([.6, -.63], [3.65, .63], size=(8, 2))
        self.size = rng.uniform(.15, .28, size=8)
        self.high = rng.uniform(.024, .072 if profile == "forest" else .055, size=8)
        root = ET.parse(ROOT / "b2-collision.xml").getroot()
        ET.SubElement(root, "option", timestep=str(DT), iterations="30", integrator="implicitfast")
        asset = ET.SubElement(root, "asset")
        ET.SubElement(asset, "hfield", name="course", nrow="65", ncol="129", size="4 2 .82 .15")
        world = root.find("worldbody")
        ET.SubElement(world, "geom", name="course", type="hfield", hfield="course", pos="2 0 0", friction="1.04 .013 .0003")
        base = world.find("body[@name='base_link']")
        for leg in ("FL", "FR", "RL", "RR"):
            contact = base.find(f".//body[@name='{leg}_calf']/geom[@type='sphere']")
            contact.set("name", f"{leg}_ground_contact")
        load = ET.SubElement(base, "body", name="payload", pos=f".105 {rng.uniform(-.10, .10)} .171")
        ET.SubElement(load, "geom", name="cargo_box", type="box", size=".17 .135 .075", mass=str(LOAD_KG))
        self.model = mujoco.MjModel.from_xml_string(ET.tostring(root, encoding="unicode"))
        x, y = np.meshgrid(np.linspace(-2, 6, 129), np.linspace(-2, 2, 65))
        self.model.hfield_data[:] = self.height(x, y).ravel() / .82
        self.data = mujoco.MjData(self.model)
        self.qpos = np.array([self.model.joint(f"{joint}_joint").qposadr[0] for joint in JOINTS])
        self.qvel = np.array([self.model.joint(f"{joint}_joint").dofadr[0] for joint in JOINTS])
        self.actuators = np.array([self.model.actuator(joint).id for joint in JOINTS])
        self.base = self.model.body("base_link").id
        self.feet = [self.model.geom(f"{leg}_ground_contact").id for leg in ("FL", "FR", "RL", "RR")]
        self.weight = float(self.model.body_mass.sum() * 9.81)

    def height(self, x, y):
        grade = .082 if self.profile == "forest" else .062
        ramp = np.clip(x - .34, 0., 2.75) * grade
        waves = .033 * np.sin(x * 2.4 + y * 4.5 + self.phases[0]) + .027 * np.cos(x * 5.6 - y * 3.1 + self.phases[1])
        ground = .139 + ramp + waves + self.roll * y + .018 * np.cos(8.9 * x + y * 7 + self.phases[2])
        for (cx, cy), radius, height in zip(self.centers, self.size, self.high):
            ground = ground + height * np.exp(-((x - cx) ** 2 + (y - cy) ** 2) / radius ** 2)
        return np.clip(ground, .045, .78)

    def foot_ground(self, x, y):
        col = np.clip((x + 2) * 16, 0, 127.999)
        row = np.clip((y + 2) * 16, 0, 63.999)
        i, j = col.astype(int), row.astype(int)
        u, v = col - i, row - j
        cells = self.model.hfield_data.reshape(65, 129)
        return .82 * ((1 - v) * ((1 - u) * cells[j, i] + u * cells[j, i + 1]) +
                      v * ((1 - u) * cells[j + 1, i] + u * cells[j + 1, i + 1]))

    @staticmethod
    def leg_angles(forward, depth, abduction):
        cosine = np.clip((forward**2 + depth**2 - .245) / .245, -.975, .97)
        calf = -np.arccos(cosine)
        thigh = np.arctan2(-forward, depth) - np.arctan2(np.sin(calf), 1 + np.cos(calf))
        return np.column_stack((abduction, thigh, calf)).ravel()

    def rollout(self, policy):
        kp, kd, horizontal, planar_damping, vertical, vertical_damping, roll_gain, pitch_gain = policy
        model, data = self.model, self.data
        mujoco.mj_resetData(model, data)
        start_x = 1.24
        anchors = np.column_stack((start_x + HIPS, SIDES * .192))
        foot_z = self.foot_ground(anchors[:, 0], anchors[:, 1]) + .032
        deck = float(foot_z.mean())
        rest = deck + .51
        data.qpos[:3] = [start_x, 0., rest]
        data.qpos[self.qpos] = self.leg_angles(np.zeros(4), rest - foot_z, np.zeros(4))
        mujoco.mj_forward(model, data)
        elapsed, energy, tilt_energy, max_tilt, position_error = 0., 0., 0., 0., 0.
        support_frames, measured_frames = 0, 0
        failed = False
        jacobians = np.empty((4, 3, model.nv))
        regularization = np.diag([.014, .014, .005, .012, .012, .022])
        support_targets = np.column_stack((anchors, foot_z))
        previous_target = data.qpos[self.qpos].copy()
        for frame in range(round(6.6 / (DT * CONTROL_STEPS))):
            z = float(data.qpos[2])
            matrix = data.xmat[self.base].reshape(3, 3)
            yaw = math.atan2(matrix[1, 0], matrix[0, 0])
            progress = np.clip(min((elapsed - .7) / 1.05, (4.95 - elapsed) / 1.2), 0, 1)
            transfer = progress * progress * (3 - 2 * progress)
            reference = np.array([start_x + SHIFT * transfer, 0, rest - .102 * transfer])
            # Equal and opposite short handoff forces act directly on the loaded body.
            pulse = 0.
            if 2.1 <= elapsed < 2.29:
                pulse = 126. if self.profile == "forest" else 100.
            elif 3.17 <= elapsed < 3.38:
                pulse = -146. if self.profile == "forest" else -118.
            data.xfrc_applied[self.base, 1] = pulse * (1 if self.seed % 2 else -1)
            local = (support_targets - data.qpos[:3]) @ matrix
            leg = local - np.column_stack((HIPS, SIDES * .072, np.zeros(4)))
            radius = np.maximum(.125, np.linalg.norm(leg[:, 1:], axis=1))
            abduction = np.clip(np.arctan2(leg[:, 2], leg[:, 1]) + np.arccos(SIDES * .11973 / radius), -.41, .41)
            depth = leg[:, 1] * np.sin(abduction) - leg[:, 2] * np.cos(abduction)
            q = self.leg_angles(np.clip(leg[:, 0], -.35, .35), np.clip(depth, .27, .649), abduction)
            target_speed = np.clip((q - previous_target) / (DT * CONTROL_STEPS), -2.4, 2.4)
            previous_target = q
            velocity = data.qvel[self.qvel]
            root_error = reference - data.qpos[:3]
            normal = np.clip(self.weight + root_error[2] * vertical - vertical_damping * data.qvel[2],
                             self.weight * .45, self.weight * 1.7)
            for index, foot in enumerate(self.feet):
                mujoco.mj_jac(model, data, jacobians[index], None, data.geom_xpos[foot], model.geom_bodyid[foot])
            support = jacobians.reshape(-1, model.nv)
            contact = support[:, :6].T
            roll = math.atan2(matrix[2, 1], matrix[2, 2])
            pitch = -math.asin(np.clip(matrix[2, 0], -1, 1))
            planar = horizontal * np.clip(root_error[:2], -.20, .20) - planar_damping * data.qvel[:2]
            wrench = np.array([*planar, normal, -roll_gain * roll - 47 * data.qvel[3],
                               -pitch_gain * pitch - 63 * data.qvel[4], -200 * yaw - 32 * data.qvel[5]])
            nominal = np.tile([0., 0., normal / 4], (4, 1))
            foot_error = data.geom_xpos[self.feet, :2] - anchors
            nominal[:, :2] = np.clip(1950 * foot_error, -95, 95)
            match = np.linalg.solve(contact @ contact.T + regularization, wrench - contact @ nominal.ravel())
            loads = nominal + (contact.T @ match).reshape(-1, 3)
            loads[:, 2] = np.clip(loads[:, 2], 0, self.weight * .9)
            limits = loads[:, 2:3] * .53
            loads[:, :2] = np.clip(loads[:, :2], -limits, limits)
            compensation = data.qfrc_bias[self.qvel] - support[:, self.qvel].T @ loads.ravel()
            u = np.clip(kp * (q - data.qpos[self.qpos]) + kd * (target_speed * .72 - velocity) + compensation, -220., 220.)
            data.ctrl[self.actuators] = u
            mujoco.mj_step(model, data, nstep=CONTROL_STEPS)
            elapsed = (frame + 1) * DT * CONTROL_STEPS
            tilt = math.acos(np.clip(matrix[2, 2], -1, 1))
            max_tilt = max(max_tilt, tilt)
            tilt_energy += tilt * tilt * DT * CONTROL_STEPS
            energy += np.abs(u * velocity).sum() * DT * CONTROL_STEPS
            if elapsed >= 1.85:
                position_error += float(np.dot(root_error, root_error))
                measured_frames += 1
                support_frames += int(np.max(np.linalg.norm(data.geom_xpos[self.feet, :2] - anchors, axis=1)) < .07)
            if z < deck + .26 or tilt > .67 or not np.isfinite(data.qpos).all():
                failed = True
                break
        rms = math.sqrt(position_error / max(1, measured_frames)) if measured_frames else .25
        planted = support_frames / max(1, measured_frames)
        tilt_rms = math.sqrt(tilt_energy / elapsed)
        recovered = float(np.linalg.norm(data.qpos[:3] - np.array([start_x, 0, rest]))) < .10
        reached = not failed and rms < .067 and max_tilt < .32 and planted > .90 and recovered
        score = 1.4 * planted - 19 * rms - 3.0 * tilt_rms - 1.0 * max_tilt - energy * .00022 - (3.5 if failed else 0.)
        return {"seed": self.seed, "errorCm": round(rms * 100, 3), "planted": round(planted, 3),
                "seconds": round(elapsed, 3), "handedOff": reached,
                "fell": failed, "tiltRms": round(math.degrees(tilt_rms), 2), "maxTilt": round(math.degrees(max_tilt), 2),
                "joules": round(float(energy), 2), "score": float(score)}


def summarize(rows):
    return {"runs": rows, "handedOff": sum(item["handedOff"] for item in rows),
            "errorCm": round(sum(item["errorCm"] for item in rows) / len(rows), 2),
            "tiltRms": round(sum(item["tiltRms"] for item in rows) / len(rows), 2)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", choices=PROFILE_SEEDS, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--rounds", type=int, default=8, choices=range(1, 21))
    parser.add_argument("--population", type=int, default=12, choices=range(4, 41))
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    started = time.perf_counter()
    train, held_out = PROFILE_SEEDS[args.profile][:-3], PROFILE_SEEDS[args.profile][-3:]
    courses = [Course(args.profile, seed) for seed in train]
    rng = np.random.default_rng(20261208)
    center = BASELINE.copy()
    spread = (UPPER - LOWER) * .20
    best, best_score = center, -math.inf
    history = []
    for step in range(1, args.rounds + 1):
        scored = []
        candidates = np.clip(rng.normal(center, spread, size=(args.population - 1, len(center))), LOWER, UPPER)
        for vector in [best, *candidates]:
            if (args.output / "stop").is_file():
                return
            score = sum(course.rollout(vector)["score"] for course in courses) / len(courses)
            scored.append((score, vector))
        scored.sort(key=lambda row: row[0], reverse=True)
        if scored[0][0] > best_score:
            best_score, best = scored[0]
        elite = np.stack([row[1] for row in scored[:max(2, len(scored) // 4)]])
        center = .28 * center + .72 * elite.mean(axis=0)
        spread = np.maximum((UPPER - LOWER) * .045, .48 * spread + .52 * elite.std(axis=0))
        history.append(round(best_score, 4))
        progress = {"profile": args.profile, "round": step, "total": args.rounds, "scores": history,
                    "rollouts": step * args.population * len(courses), "seconds": round(time.perf_counter() - started, 1)}
        atomic_json(args.output / "progress.json", progress)
        print(json.dumps(progress), flush=True)
    evaluation = [Course(args.profile, seed) for seed in held_out]
    report = {"version": 1, "method": "cross-entropy policy search", "physics": f"MuJoCo {mujoco.__version__}", "robot": "Unitree B2",
              "profile": args.profile, "payloadKg": LOAD_KG, "shiftMeters": SHIFT, "trainingSeeds": train,
              "policy": dict(zip(("jointKp", "jointKd", "planarKp", "planarKd", "verticalKp", "verticalKd", "rollKp", "pitchKp"), best.tolist())),
              "progress": progress, "baseline": summarize([course.rollout(BASELINE) for course in evaluation]),
              "trained": summarize([course.rollout(best) for course in evaluation])}
    atomic_json(args.output / "policy.json", report)
    print(json.dumps(report), flush=True)


if __name__ == "__main__":
    main()
