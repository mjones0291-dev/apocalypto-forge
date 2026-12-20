"""Import the Apocalypto reference's weapon and armor tables into the house layer.

    python -I tools/extract/apoc_import.py [path-to-md2-folder]

Reads the v2.0 reference's markdown chapters (default: the Dropbox _work/v2_0/md2 folder),
parses the weapon and armor tables of Sections 7 and 8, and rewrites
packages/data/layers/apoc-2046-v2.0/weapons.generated.yaml and armor.generated.yaml.
Run it after each revision of the reference; `git diff` on those two files is the change report.

These tables are the campaign's own house rules, so their numbers are reproduced; the
reference's prose is not. Anything the tables cannot say lives in the hand-written files.
"""

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "packages" / "data" / "layers" / "apoc-2046-v2.0"
DEFAULT_MD2 = Path(
    r"C:\Users\mjone\Dropbox\Books - RPG\5 - Apocalypto\Apocalypto 2026\_work\v2_0\md2"
)

PISTOLS = {"FN Five-seveN", "Beretta 92F", "Glock 17", "M1911A1", "Glock 23"}
SUPPORT = {"M2HB", "M249 SAW", "PK", "RPK", "MG-42", "M203 GL HEDP"}
MANUAL = {"Mossberg 590"}
AVAIL = {"C", "U", "S", "R", "VR"}
SPEC_LABEL = {
    "shooting/pistol/self-loading": "Pistol (Self-loading)",
    "shooting/pistol/manual": "Pistol (Manual)",
    "shooting/long-gun/self-loading": "Long Gun (Self-loading)",
    "shooting/long-gun/manual": "Long Gun (Manual)",
    "shooting/support": "Support Weapons",
}


def kebab(name: str) -> str:
    s = name.lower().replace("'", "").replace("’", "").replace(".", "")
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def tables(md: str, heading: str) -> list[list[str]]:
    """Rows of the first pipe table after a heading line that starts with `heading`."""
    lines = md.splitlines()
    start = next(i for i, ln in enumerate(lines) if ln.startswith(heading))
    rows, seen = [], False
    for ln in lines[start + 1 :]:
        if ln.startswith("|"):
            seen = True
            cells = [c.strip() for c in ln.strip().strip("|").split("|")]
            if not all(re.fullmatch(r":?-+:?", c) for c in cells):
                rows.append(cells)
        elif seen:
            break
    return rows[1:]  # drop the header row


def money(s: str):
    m = re.search(r"\$([\d,]+)", s)
    return int(m.group(1).replace(",", "")) if m else None


def num(s: str):
    try:
        return float(s) if "." in s else int(s)
    except ValueError:
        return s or None


def damage(s: str):
    hw = bool(re.search(r"\bHW\b", s))
    return re.sub(r"\s*\bHW\b\**", "", s).strip(), hw


def apoc_weapon(cells: list[str]) -> dict:
    name, rng, dmg, ap, rof, shots, minstr, wt, cost, mv, notes = cells
    parts = [p.strip() for p in notes.split(";") if p.strip()]
    caliber = parts.pop(0) if parts and re.match(r"[\d.]", parts[0]) else None
    w: dict = {"id": kebab(name.replace(" GL HEDP", "")), "name": name, "kind": "weapon"}
    w["weaponType"] = "ranged"
    if name in SUPPORT:
        w["spec"] = "shooting/support"
    elif name in MANUAL:
        w["spec"] = "shooting/long-gun/manual"
    elif name in PISTOLS:
        w["spec"] = "shooting/pistol/self-loading"
    else:
        w["spec"] = "shooting/long-gun/self-loading"
    d, hw = damage(dmg)
    w["damage"] = "by target" if d == "By target" else ("by ammunition" if not d or d.startswith("By") else d)
    if rng and not rng.startswith("By"):
        w["range"] = rng
    if ap and ap not in ("—", "BA"):
        w["ap"] = num(ap)
    for key, val in (("rof", rof), ("shots", shots)):
        if val:
            w[key] = val
    if minstr and minstr.startswith("d"):
        w["minStr"] = minstr
    if wt:
        w["weight"] = num(wt)
    w["cost"] = money(cost)
    if w["cost"] is None:
        deal = money(notes)
        if deal:
            w["dealValue"] = deal
    if mv:
        w["mv"] = num(mv)
    rest = []
    for p in parts:
        token = p.split(" ")[0]
        if p in AVAIL:
            w["availability"] = p
        elif token in ("HV", "LV") and "velocity" not in w:
            w["velocity"] = token
            if p != token:
                rest.append(p)
        elif p == "Heavy Weapon":
            hw = True
        else:
            rest.append(p)
    if hw:
        w["heavyWeapon"] = True
    if caliber:
        w["caliber"] = caliber
    if rest:
        w["notes"] = "; ".join(rest)
    return w


def mode(cells: list[str], fields: list[str]) -> dict:
    row = dict(zip(fields, cells))
    m: dict = {"name": row["name"].lstrip("– ").strip()}
    if row.get("range"):
        m["range"] = row["range"]
    d, hw = damage(row["damage"])
    m["damage"] = d
    if row.get("ap") and row["ap"] != "—":
        m["ap"] = num(row["ap"])
    if hw:
        m["heavyWeapon"] = True
    note = row.get("notes", "")
    if note.startswith(("HV", "LV")):
        m["velocity"] = note[:2]
    return m


def weapons(md: str) -> list[dict]:
    out: list[dict] = []
    apoc_fields = ["name", "range", "damage", "ap", "rof", "shots", "minstr", "wt", "cost", "mv", "notes"]
    shotgun_modes: list[dict] = []
    for cells in tables(md, "### Firearms: the Apocalypto table"):
        if cells[0].startswith("–"):
            m = mode(cells, apoc_fields)
            out[-1].setdefault("modes", []).append(m)
            if out[-1]["id"] == "aa-12-auto-shotgun":
                shotgun_modes.append(m)
            continue
        out.append(apoc_weapon(cells))
    for w in out:
        if w["id"] == "mossberg-590":
            w["modes"] = shotgun_modes

    cp_fields = ["name", "range", "damage", "ap", "rof", "shots", "minstr", "wt", "cost", "mv"]
    # Footnotes under the table ("\* Negates cover…") explain marks in the damage column.
    cp_notes = " ".join(m.replace("\\*", "*") for m in re.findall(r"^(\\\*.+)$", md, re.M))
    for cells in tables(md, "#### Coral Phoenix small arms"):
        if cells[0].startswith("–"):
            m = mode(cells, cp_fields)
            if "*" in m["damage"]:
                m["damage"] = m["damage"].replace("*", "").strip()
                out[-1]["notes"] = f"Coral Phoenix; integral optic; {cp_notes}"
            out[-1].setdefault("modes", []).append(m)
            continue
        name, rng, dmg, ap, rof, shots, minstr, wt, _cost, mv = cells
        spec = {
            "M2022 Handgun": "shooting/pistol/self-loading",
            "M2022 GL": "shooting/support",
        }.get(name, "shooting/long-gun/self-loading")
        w = {"id": kebab(name), "name": name, "kind": "weapon", "weaponType": "ranged", "spec": spec}
        d, _ = damage(dmg)
        w["damage"] = "by target" if d == "By target" else d
        w["range"] = rng
        if ap != "—":
            w["ap"] = num(ap)
        w.update({"rof": rof, "shots": shots, "minStr": minstr, "weight": num(wt), "cost": None})
        w.update({"mv": num(mv), "velocity": "HV", "notes": "Coral Phoenix; integral optic"})
        out.append(w)

    rep_fields = ["name", "range", "damage", "ap", "rof", "shots", "minstr", "wt", "mv", "notes"]
    for cells in tables(md, "#### Sixth Republic weapons"):
        if cells[0].startswith("–"):
            m = mode(cells, rep_fields)
            if "Heavy Weapon" in cells[-1]:
                m["heavyWeapon"] = True
            out[-1].setdefault("modes", []).append(m)
            continue
        name, rng, dmg, ap, rof, shots, minstr, wt, mv, notes = cells
        form = re.search(r"(Long Gun|Pistol) \((Self-loading|Manual)\)", notes)
        spec = f"shooting/{kebab(form.group(1))}/{kebab(form.group(2))}" if form else "shooting/support"
        rest = re.sub(r"(Long Gun|Pistol) \((Self-loading|Manual)\);?\s*", "", notes).strip()
        lv = "flechette" in name or "shotgun" in name
        w = {"id": kebab(name.split(",")[0]), "name": name, "kind": "weapon", "weaponType": "ranged"}
        w.update({"spec": spec, "range": rng, "damage": dmg, "ap": num(ap), "rof": rof, "shots": shots})
        w.update({"minStr": minstr, "weight": num(wt), "cost": None, "mv": num(mv)})
        w["velocity"] = "LV" if lv else "HV"
        w["notes"] = "; ".join(x for x in ["Sixth Republic; integral optic", rest] if x)
        out.append(w)

    for w in out:
        w["source"] = {"book": "APOC", "section": "8"}
        w["provenance"] = "NEW" if "Sixth Republic" in w.get("notes", "") else "APOC"
        bits = [w.get("caliber"), SPEC_LABEL[w["spec"]]]
        w["summary"] = f"{w['name']}: " + ", ".join(b for b in bits if b) + "."
    return out


PIECE_COVERS = {
    "jacket": ["torso", "arms"],
    "shirt": ["torso", "arms"],
    "leggings": ["legs"],
    "greaves": ["legs"],
    "cap": ["head"],
    "helmet": ["head"],
    "breastplate": ["torso"],
    "vambraces": ["arms"],
}


def armor(md8: str, md7: str) -> list[dict]:
    out: list[dict] = []
    section = None
    # Section 7: the ballistic table follows "**Ballistic armor in 2046".
    lines = md7.splitlines()
    start = next(i for i, ln in enumerate(lines) if ln.startswith("**Ballistic armor in 2046"))
    for ln in lines[start:]:
        if not ln.startswith("|"):
            if out:
                break
            continue
        cells = [c.strip() for c in ln.strip().strip("|").split("|")]
        if cells[0] in ("Armor",) or set(cells[0]) <= set("-:"):
            continue
        if cells[0].startswith("**"):
            section = "soft" if "Soft" in cells[0] else "plate"
            continue
        name, value, minstr, wt, cost, notes = cells
        m = re.match(r"(.+?) \((torso|head)\)$", name)
        covers = [m.group(2)] if m else ["torso"]
        clean = m.group(1) if m else name
        parts = [p.strip() for p in notes.split(";")]
        a = {"id": kebab(clean), "name": clean, "kind": "armor", "armor": int(value.lstrip("+"))}
        a.update({"covers": covers, "ballistic": section, "minStr": minstr, "weight": num(wt)})
        a["cost"] = money(cost)
        if parts and parts[0] in AVAIL:
            a["availability"] = parts.pop(0)
        if parts:
            a["notes"] = "; ".join(parts)
        a["source"] = {"book": "APOC", "section": "7"}
        a["provenance"] = "NEW"
        kind = "soft ballistic" if section == "soft" else "ballistic plate"
        a["summary"] = f"{clean}: {kind}, +{a['armor']} {'/'.join(covers)}."
        out.append(a)

    # Section 8: improvised and pre-industrial armor, one item per piece. Shields are hand-written.
    for name, coverage, minstr, wt, notes in tables(md8, "### Armor"):
        if name.startswith("Shields"):
            continue
        tier = re.sub(r"\s*\(SWADE p\. \d+\)", "", name.split(":")[0]).strip()
        weights = [num(w.strip()) for w in wt.split("/")]
        pieces = [p.strip() for p in coverage.split(";")]
        for i, piece in enumerate(pieces):
            pm = re.match(r"(.+?)(?: \(([^)]+)\))? \+(\d+)", piece)
            pname, pcov, val = pm.group(1), pm.group(2), int(pm.group(3))
            key = pname.split()[-1].lower()
            covers = [c.strip() for c in pcov.split(",")] if pcov else PIECE_COVERS.get(key, ["torso"])
            full = pname if " " in pname or tier.lower() in pname.lower() else f"{tier} {pname.lower()}"
            full = full[0].upper() + full[1:]
            a = {"id": kebab(full), "name": full, "kind": "armor", "armor": val, "covers": covers}
            a.update({"ballistic": "none", "minStr": minstr})
            if i < len(weights) and isinstance(weights[i], (int, float)):
                a["weight"] = weights[i]
            a["source"] = {"book": "APOC", "section": "8"}
            a["provenance"] = "NEW"
            a["summary"] = f"{full}: +{val} {'/'.join(covers)}, not ballistic."
            out.append(a)

    for name, coverage, minstr, wt, notes in tables(md8, "#### Sixth Republic armor"):
        loc, val = re.match(r"(\w+) \+(\d+)", coverage).groups()
        a = {"id": kebab(name), "name": name, "kind": "armor", "armor": int(val)}
        a.update({"covers": [loc.lower()], "ballistic": "plate", "minStr": minstr, "weight": num(wt)})
        a.update({"cost": None, "source": {"book": "APOC", "section": "8"}, "provenance": "NEW"})
        a["summary"] = f"{name}: Sixth Republic issue, +{val} {loc.lower()}."
        out.append(a)
    return out


def emit(path: Path, layer: str, items: list[dict]) -> None:
    head = (
        "# Generated by tools/extract/apoc_import.py from the Apocalypto reference's tables.\n"
        "# Do not edit: change the reference and re-run the script.\n"
    )
    body = json.dumps({"layer": layer, "items": items}, ensure_ascii=False, indent=2)
    path.write_text(head + body + "\n", encoding="utf-8", newline="\n")


def main() -> None:
    md2 = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_MD2
    md8 = (md2 / "08_equipment.md").read_text(encoding="utf-8")
    md7 = (md2 / "07_combat.md").read_text(encoding="utf-8")
    layer = OUT.name
    OUT.mkdir(parents=True, exist_ok=True)
    w, a = weapons(md8), armor(md8, md7)
    emit(OUT / "weapons.generated.yaml", layer, w)
    emit(OUT / "armor.generated.yaml", layer, a)
    subprocess.run(
        "npx prettier --write weapons.generated.yaml armor.generated.yaml",
        cwd=OUT,
        shell=True,
        check=True,
        capture_output=True,
    )
    print(f"{len(w)} weapons, {len(a)} armor pieces -> {OUT}")


if __name__ == "__main__":
    main()
