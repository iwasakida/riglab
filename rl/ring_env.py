"""Gymnasium environment wrapping the Node.js Rapier3D claw-machine physics engine."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

import gymnasium as gym
import numpy as np
from gymnasium import spaces

BRIDGE_SCRIPT = Path(__file__).resolve().parent / "env-bridge.js"


class RingClawEnv(gym.Env):
    """Real-time ring-hook claw machine Gymnasium environment.

    Observation (21 floats):
      0..2   carrier pos (x, y, z) normalized
      3..5   carrier vel (vx, vy, vz) / 3
      6..8   ring pos relative to closest hook apex (dx, dy, dz)
      9..11  ring vel (vx, vy, vz) / 5
      12     ring plane normal Y (tilt)
      13     chain swing angle / 90 deg
      14..15 closest hook opening dir (sin yaw, cos yaw)
      16     closest hook opening width
      17     board lift height (dm)
      18     board tilt / 90 deg
      19     winch cable payout normalized
      20     phase progress [0..1]

    Action space:
      - discrete: Discrete(6) -> 0:wait, 1:right, 2:left, 3:back, 4:front, 5:drop
      - continuous: Box([-1, -1, -1], [1, 1, 1]) -> [x, z, drop > 0]
    """

    metadata = {"render_modes": []}

    def __init__(
        self,
        preset: str = "single",
        presets: list[str] | str | None = None,
        config: dict[str, Any] | None = None,
        action_mode: str = "discrete",
        action_repeat: int = 12,
        max_steps: int = 120,
        randomize: bool = False,
        domain_randomization: dict[str, Any] | None = None,
        fast_forward_drop: bool = True,
        seed: int = 1,
    ) -> None:
        super().__init__()
        self.preset = preset
        self.presets = presets
        self.config_overrides = config or {}
        self.action_mode = action_mode
        self.action_repeat = action_repeat
        self.max_steps = max_steps
        self.randomize = randomize
        self.domain_randomization = domain_randomization
        self.fast_forward_drop = fast_forward_drop
        self._seed = seed

        self.observation_space = spaces.Box(
            low=-np.inf, high=np.inf, shape=(30,), dtype=np.float32
        )
        if action_mode == "discrete":
            self.action_space = spaces.Discrete(6)
        elif action_mode == "continuous":
            self.action_space = spaces.Box(
                low=np.array([-1.0, -1.0, -1.0], dtype=np.float32),
                high=np.array([1.0, 1.0, 1.0], dtype=np.float32),
                dtype=np.float32,
            )
        else:
            raise ValueError(f"Unsupported action_mode: {action_mode}")

        self._proc: subprocess.Popen[str] | None = None
        self._start_bridge()

    def _start_bridge(self) -> None:
        self._proc = subprocess.Popen(
            ["node", str(BRIDGE_SCRIPT)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
        )
        init_msg: dict[str, Any] = {
            "cmd": "init",
            "preset": self.preset,
            "presets": self.presets,
            "config": self.config_overrides,
            "actionRepeat": self.action_repeat,
            "maxSteps": self.max_steps,
            "randomize": self.randomize,
            "fastForwardDrop": self.fast_forward_drop,
            "seed": self._seed,
        }
        if self.domain_randomization is not None:
            init_msg["domainRandomization"] = self.domain_randomization
        res = self._rpc(init_msg)
        if not res.get("ok"):
            raise RuntimeError(f"Bridge init failed: {res}")

    def _rpc(self, payload: dict[str, Any]) -> dict[str, Any]:
        assert self._proc is not None and self._proc.stdin and self._proc.stdout
        self._proc.stdin.write(json.dumps(payload) + "\n")
        self._proc.stdin.flush()
        line = self._proc.stdout.readline()
        if not line:
            err = self._proc.stderr.read() if self._proc.stderr else ""
            raise RuntimeError(f"Node RL bridge terminated unexpectedly: {err}")
        return json.loads(line)

    def reset(
        self,
        *,
        seed: int | None = None,
        options: dict[str, Any] | None = None,
    ) -> tuple[np.ndarray, dict[str, Any]]:
        super().reset(seed=seed)
        msg: dict[str, Any] = {"cmd": "reset"}
        if seed is not None:
            msg["seed"] = int(seed)
        if options and "config" in options:
            msg["preset"] = self.preset
            msg["config"] = options["config"]
        res = self._rpc(msg)
        if not res.get("ok"):
            raise RuntimeError(f"Bridge reset failed: {res}")
        return np.asarray(res["obs"], dtype=np.float32), res.get("info", {})

    def step(
        self, action: Any
    ) -> tuple[np.ndarray, float, bool, bool, dict[str, Any]]:
        if self.action_mode == "discrete":
            encoded: Any = int(action)
        else:
            arr = np.asarray(action, dtype=np.float32)
            encoded = {
                "x": float(np.clip(arr[0], -1.0, 1.0)),
                "z": float(np.clip(arr[1], -1.0, 1.0)),
                "drop": bool(arr[2] > 0.0),
            }
        res = self._rpc({"cmd": "step", "action": encoded})
        if not res.get("ok"):
            raise RuntimeError(f"Bridge step failed: {res}")
        obs = np.asarray(res["obs"], dtype=np.float32)
        reward = float(res["reward"])
        terminated = bool(res["terminated"])
        truncated = bool(res["truncated"])
        info = res.get("info", {})
        info["is_success"] = info.get("phase") == "won"
        return obs, reward, terminated, truncated, info

    def close(self) -> None:
        if self._proc is not None:
            try:
                if self._proc.poll() is None and self._proc.stdin:
                    self._proc.stdin.write(json.dumps({"cmd": "close"}) + "\n")
                    self._proc.stdin.flush()
                    self._proc.wait(timeout=2)
            except Exception:
                self._proc.kill()
            finally:
                self._proc = None

    def __del__(self) -> None:
        self.close()
