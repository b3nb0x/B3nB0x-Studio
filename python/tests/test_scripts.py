"""Audit: Verzeichnispruefung und Timeout im Express-ScriptRunner."""
import os
import stat

from b3nbox.express.scripts import ScriptRunner


def _skript(pfad, inhalt="#!/bin/sh\necho ok\n"):
    pfad.parent.mkdir(parents=True, exist_ok=True)
    pfad.write_text(inhalt)
    pfad.chmod(pfad.stat().st_mode | stat.S_IXUSR)
    return str(pfad)


def test_traversal_und_praefix_werden_blockiert(tmp_path):
    erlaubt = tmp_path / "scripts"
    r = ScriptRunner(client=None, allowed_dirs=[str(erlaubt)])
    r.register("gut", _skript(erlaubt / "gut.sh"))
    r.register("evil", _skript(tmp_path / "scripts-evil" / "x.sh"))
    r.register("hoch", str(erlaubt / ".." / "scripts-evil" / "x.sh"))
    assert r.run("gut", approval=True)["status"] == "completed"
    assert r.run("evil", approval=True)["status"] == "blocked"
    assert r.run("hoch", approval=True)["status"] == "blocked"


def test_timeout_und_startfehler(tmp_path):
    erlaubt = tmp_path / "scripts"
    r = ScriptRunner(client=None, allowed_dirs=[str(erlaubt)])
    r.register("lang", _skript(erlaubt / "lang.sh", "#!/bin/sh\nsleep 5\n"))
    assert r.run("lang", approval=True, timeout=0.5)["status"] == "timeout"
    kaputt = erlaubt / "kaputt.sh"
    kaputt.write_text("kein shebang")
    os.chmod(kaputt, 0o644)
    r.register("kaputt", str(kaputt))
    assert r.run("kaputt", approval=True)["status"] == "error"
