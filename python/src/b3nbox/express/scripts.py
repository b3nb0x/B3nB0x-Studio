import subprocess
from pathlib import Path

from ..client import B3nBoxClient


class ScriptRunner:
    def __init__(self, client: B3nBoxClient, allowed_dirs: list[str] | None = None):
        self.client = client
        self.allowed_dirs = allowed_dirs or ["scripts"]
        self.scripts: dict[str, str] = {}

    def register(self, name: str, path: str) -> None:
        self.scripts[name] = path

    def list_scripts(self) -> list[str]:
        return sorted(self.scripts.keys())

    def _erlaubt(self, path: str) -> bool:
        """resolve() + is_relative_to statt startswith: sonst gehen "scripts/../x" und
        "scripts-evil/x" durch."""
        ziel = Path(path).resolve()
        return any(ziel.is_relative_to(Path(d).resolve()) for d in self.allowed_dirs)

    def run(self, name: str, args: list[str] | None = None, approval: bool = False,
            timeout: float = 300) -> dict:
        path = self.scripts.get(name)
        if path is None:
            return {"status": "error", "error": f"Skript '{name}' nicht registriert"}
        if not self._erlaubt(path):
            return {"status": "blocked", "error": f"Skript liegt außerhalb der erlaubten Verzeichnisse: {path}"}
        if not approval:
            return {"status": "awaiting-approval", "script": path, "args": args or [], "note": "Erneut mit approval=True aufrufen"}
        try:
            result = subprocess.run([str(Path(path).resolve()), *(args or [])], capture_output=True,
                                    text=True, timeout=timeout)
        except subprocess.TimeoutExpired:
            return {"status": "timeout", "error": f"Skript nach {timeout} s abgebrochen"}
        except OSError as e:
            return {"status": "error", "error": f"Skript nicht startbar: {e}"}
        return {
            "status": "completed",
            "returncode": result.returncode,
            "stdout": result.stdout,
            "stderr": result.stderr,
        }
