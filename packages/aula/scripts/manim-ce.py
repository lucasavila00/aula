"""Lists the public names of Manim CE (the modules that manim/__init__.py star-imports, and the
colour modules), with their CE signatures, as JSON."""
import ast, json, pathlib, re, subprocess, sys

root = pathlib.Path(sys.argv[1])
commit = subprocess.run(["git", "-C", str(root), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()

def camel(n):
    if n.isupper() or not "_" in n.strip("_"):
        return n
    head, *rest = n.split("_")
    return head + "".join(p[:1].upper() + p[1:] for p in rest)

def modpath(mod):
    p = root / "manim" / (mod.replace(".", "/") + ".py")
    return p if p.exists() else root / "manim" / mod.replace(".", "/") / "__init__.py"

def all_of(tree):
    for n in tree.body:
        tg = n.targets[0] if isinstance(n, ast.Assign) else n.target if isinstance(n, ast.AnnAssign) else None
        if isinstance(tg, ast.Name) and tg.id == "__all__":
            return ast.literal_eval(n.value)
    return None

def deprecated(node):
    return any("deprecated" in ast.unparse(d) for d in node.decorator_list)

def params(fn, skip_self):
    a = fn.args
    pos = a.posonlyargs + a.args
    defaults = [None] * (len(pos) - len(a.defaults)) + list(a.defaults)
    out = []
    for arg, d in zip(pos, defaults):
        out.append((arg.arg, d, "positional"))
    if a.vararg: out.append(("*" + a.vararg.arg, None, "varargs"))
    for arg, d in zip(a.kwonlyargs, a.kw_defaults):
        out.append((arg.arg, d, "keyword"))
    if a.kwarg: out.append(("**" + a.kwarg.arg, None, "kwargs"))
    if skip_self and out and out[0][0] in ("self", "cls"): out = out[1:]
    return out

def sig(name, ps):
    parts = []
    for n, d, _ in ps:
        parts.append(n if d is None else f"{n}={ast.unparse(d)}")
    return f"{name}({', '.join(parts)})"

def options(ps):
    return [camel(n) for n, _, k in ps if k in ("positional", "keyword") and not n.startswith("_")]

def klass(node, mod, tree):
    init = next((b for b in node.body if isinstance(b, ast.FunctionDef) and b.name == "__init__"), None)
    ps = params(init, True) if init else []
    methods = []
    for b in node.body:
        if isinstance(b, (ast.FunctionDef, ast.AsyncFunctionDef)) and not b.name.startswith("_") and not deprecated(b):
            decos = [ast.unparse(d) for d in b.decorator_list]
            if any(d.endswith(".setter") or d.endswith(".deleter") for d in decos):
                continue
            prop = "property" in decos
            ps2 = params(b, not any(d == "staticmethod" for d in decos))
            methods.append({"name": camel(b.name), "ce": b.name, "kind": "property" if prop else "method",
                            "signature": b.name if prop else sig(b.name, ps2), "options": [] if prop else options(ps2)})
    seen = set(); uniq = []
    for m_ in methods:
        if m_["name"] not in seen: seen.add(m_["name"]); uniq.append(m_)
    return {"kind": "class", "bases": [ast.unparse(b) for b in node.bases],
            "signature": sig(node.name, ps), "options": options(ps), "members": uniq,
            "attributes": attributes(node, {m_["name"] for m_ in uniq}, tree)}

def attributes(node, members, tree, out=None):
    """The other public names of an instance: the names that the class body assigns, the
    `self.<name>` that its methods assign, and the names of its base classes in the same
    module that the module does not export (Graph has the methods of GenericGraph)."""
    out = [] if out is None else out
    exported = all_of(tree) or []
    def add(n):
        c = camel(n)
        if not n.startswith("_") and c not in members and c not in out:
            out.append(c)
    for b in node.body:
        tg = [b.target] if isinstance(b, ast.AnnAssign) else b.targets if isinstance(b, ast.Assign) else []
        for t in tg:
            if isinstance(t, ast.Name):
                add(t.id)
    for f in node.body:
        if not isinstance(f, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        for n in ast.walk(f):
            tg = [n.target] if isinstance(n, (ast.AnnAssign, ast.AugAssign)) else n.targets if isinstance(n, ast.Assign) else []
            for t in tg:
                for e in (t.elts if isinstance(t, ast.Tuple) else [t]):
                    if isinstance(e, ast.Attribute) and isinstance(e.value, ast.Name) and e.value.id == "self":
                        add(e.attr)
    for b in node.bases:
        base = next((n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == ast.unparse(b)), None)
        if base is None or base.name in exported:
            continue
        for f in base.body:
            if isinstance(f, (ast.FunctionDef, ast.AsyncFunctionDef)) and not deprecated(f):
                add(f.name)
        attributes(base, members, tree, out)
    return out

def entry(name, tree, mod):
    for n in tree.body:
        if isinstance(n, ast.ClassDef) and n.name == name:
            return klass(n, mod, tree)
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name == name:
            ps = params(n, False)
            return {"kind": "function", "signature": sig(name, ps), "options": options(ps)}
        tg = [n.target] if isinstance(n, ast.AnnAssign) else n.targets if isinstance(n, ast.Assign) else []
        for t in tg:
            if isinstance(t, ast.Name) and t.id == name and n.value is not None:
                return {"kind": "constant", "signature": f"{name} = {ast.unparse(n.value)}"}
            if isinstance(t, ast.Tuple) and any(isinstance(e, ast.Name) and e.id == name for e in t.elts):
                return {"kind": "constant", "signature": f"{name} = {ast.unparse(n.value)}"}
    return {"kind": "constant", "signature": name}

init = (root / "manim/__init__.py").read_text()
mods = [l.split()[1][1:] for l in init.splitlines() if re.match(r"from \.\S+ import \*", l)]
names = []
for mod in mods:
    tree = ast.parse(modpath(mod).read_text())
    alls = all_of(tree)
    if mod == "utils.color":
        for sub in ("core", "manim_colors"):
            t2 = ast.parse(modpath("utils.color." + sub).read_text())
            a2 = all_of(t2)
            if a2 is None:
                a2 = [n.targets[0].id for n in t2.body if isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Name) and n.targets[0].id.isupper()]
            for nm in a2:
                names.append({"name": camel(nm), "ce": nm, "module": "manim.utils.color." + sub, **entry(nm, t2, sub)})
        for sub in ("AS2700", "BS381", "DVIPSNAMES", "SVGNAMES", "X11", "XKCD"):
            t2 = ast.parse(modpath("utils.color." + sub).read_text())
            members = [(n.targets[0].id, f"{n.targets[0].id} = {ast.unparse(n.value)}") for n in t2.body
                       if isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Name) and n.targets[0].id.isupper()]
            names.append({"name": sub, "ce": sub, "module": "manim.utils.color." + sub, "kind": "namespace",
                          "signature": sub, "members": [{"name": x, "ce": x, "kind": "constant", "signature": s} for x, s in members]})
        continue
    if alls is None:
        continue
    for nm in alls:
        names.append({"name": camel(nm), "ce": nm, "module": "manim." + mod, **entry(nm, tree, mod)})
print(json.dumps({"source": f"https://github.com/ManimCommunity/manim/tree/{commit}", "names": names}, indent=1))
