import * as fs from "node:fs";
import * as path from "node:path";
import type {
  Workspace,
  LoadedCompound,
  UnitDeclaration,
  AssayDeclaration,
} from "./types.js";

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface ScaffoldResult {
  created: string[];
  skipped: string[];
}

export function scaffoldWorkspace(
  workspace: Workspace,
  compounds: LoadedCompound[],
  dryRun: boolean,
): ScaffoldResult {
  const created: string[] = [];
  const skipped: string[] = [];

  const compoundMap = new Map<string, LoadedCompound>();
  for (const c of compounds) compoundMap.set(c.manifest.compound, c);

  // Identify implicit solvents
  const implicitNames = new Set<string>();
  for (const c of compounds) {
    const typeDef =
      workspace.compound_types?.[c.manifest.type ?? "compound"];
    if (typeDef?.implicit) implicitNames.add(c.manifest.compound);
  }

  for (const c of compounds) {
    // Skip catalyst — it gets a hand-written main.ts, not stubs
    if ((c.manifest.type ?? "compound") === "catalyst") continue;

    // Units
    for (const unit of c.manifest.units ?? []) {
      const abs = path.resolve(c.dir, unit.file);
      if (fs.existsSync(abs)) {
        skipped.push(abs);
        continue;
      }

      const imports = resolveImports(
        unit,
        c,
        compoundMap,
        implicitNames,
        workspace,
      );
      const content = generateUnitStub(unit, imports);
      writeFile(abs, content, dryRun);
      created.push(abs);
    }

    // Public surface
    const surface = workspace.rules?.public_surface ?? "public.ts";
    const surfacePath = path.resolve(c.dir, surface);
    if (
      c.manifest.exports &&
      Object.keys(c.manifest.exports).length > 0 &&
      !fs.existsSync(surfacePath)
    ) {
      const content = generatePublicSurface(c, workspace);
      writeFile(surfacePath, content, dryRun);
      created.push(surfacePath);
    } else if (fs.existsSync(surfacePath)) {
      skipped.push(surfacePath);
    }

    // Assays
    for (const assay of c.manifest.assays ?? []) {
      const abs = path.resolve(c.dir, assay.file);
      if (fs.existsSync(abs)) {
        skipped.push(abs);
        continue;
      }

      const content = generateAssayStub(assay, c);
      writeFile(abs, content, dryRun);
      created.push(abs);
    }
  }

  return { created, skipped };
}

// ---------------------------------------------------------------------------
// Import resolution
// ---------------------------------------------------------------------------

interface ImportLine {
  names: string[];
  from: string;
  typeOnly: boolean;
}

function resolveImports(
  unit: UnitDeclaration,
  compound: LoadedCompound,
  compoundMap: Map<string, LoadedCompound>,
  implicitNames: Set<string>,
  workspace: Workspace,
): ImportLine[] {
  const unitAbs = path.resolve(compound.dir, unit.file);
  const unitDir = path.dirname(unitAbs);

  // Local unit lookup
  const localUnits = new Map<string, UnitDeclaration>();
  for (const u of compound.manifest.units ?? []) {
    localUnits.set(u.name, u);
  }

  // Compound names reachable via imports + implicit solvents
  const reachable = new Set<string>([
    ...(compound.manifest.imports ?? []).map((i) => i.compound),
    ...implicitNames,
  ]);

  const deps = [...(unit.depends_on ?? []), ...(unit.implements ?? [])];
  const seen = new Set<string>();
  const imports: ImportLine[] = [];

  for (const depName of deps) {
    if (seen.has(depName)) continue;
    seen.add(depName);

    // Local?
    const local = localUnits.get(depName);
    if (local && local.name !== unit.name) {
      const depAbs = path.resolve(compound.dir, local.file);
      const rel = relImport(unitDir, depAbs);
      imports.push({
        names: [depName],
        from: rel,
        typeOnly: local.role === "interface",
      });
      continue;
    }

    // Cross-compound?
    for (const cName of reachable) {
      const target = compoundMap.get(cName);
      if (!target) continue;

      const exported = allExportedNames(target);
      if (!exported.has(depName)) continue;

      const surface = workspace.rules?.public_surface ?? "public.ts";
      const surfaceAbs = path.resolve(target.dir, surface);
      const rel = relImport(unitDir, surfaceAbs);

      const depUnit = (target.manifest.units ?? []).find(
        (u) => u.name === depName,
      );
      imports.push({
        names: [depName],
        from: rel,
        typeOnly: depUnit?.role === "interface",
      });
      break;
    }
  }

  // Merge imports from the same path
  return mergeImports(imports);
}

function mergeImports(imports: ImportLine[]): ImportLine[] {
  const byPath = new Map<string, { names: Set<string>; typeOnly: boolean }>();

  for (const imp of imports) {
    const existing = byPath.get(imp.from);
    if (existing) {
      for (const n of imp.names) existing.names.add(n);
      // If any import from this path is value-level, keep it value-level
      if (!imp.typeOnly) existing.typeOnly = false;
    } else {
      byPath.set(imp.from, {
        names: new Set(imp.names),
        typeOnly: imp.typeOnly,
      });
    }
  }

  return [...byPath.entries()].map(([from, { names, typeOnly }]) => ({
    names: [...names],
    from,
    typeOnly,
  }));
}

function allExportedNames(c: LoadedCompound): Set<string> {
  const names = new Set<string>();
  if (c.manifest.exports) {
    for (const list of Object.values(c.manifest.exports)) {
      for (const n of list) names.add(n);
    }
  }
  return names;
}

function relImport(fromDir: string, toFile: string): string {
  let rel = path
    .relative(fromDir, toFile)
    .replace(/\\/g, "/")
    .replace(/\.ts$/, "");
  if (!rel.startsWith(".")) rel = "./" + rel;
  return rel;
}

// ---------------------------------------------------------------------------
// Stub generators
// ---------------------------------------------------------------------------

function renderImports(imports: ImportLine[]): string {
  if (imports.length === 0) return "";
  const lines = imports.map((i) => {
    const kw = i.typeOnly ? "import type" : "import";
    return `${kw} { ${i.names.join(", ")} } from "${i.from}";`;
  });
  return lines.join("\n") + "\n\n";
}

function generateUnitStub(unit: UnitDeclaration, imports: ImportLine[]): string {
  const head = renderImports(imports);

  switch (unit.role) {
    case "element":
      return (
        `${head}export class ${unit.name} {\n` +
        `  constructor(readonly value: string) {}\n` +
        `}\n`
      );

    case "molecule":
      return (
        `${head}export class ${unit.name} {\n` +
        `  constructor() {\n` +
        `    // TODO: implement\n` +
        `  }\n` +
        `}\n`
      );

    case "reaction":
      return (
        `${head}export async function ${unit.name}(): Promise<void> {\n` +
        `  // TODO: implement\n` +
        `}\n`
      );

    case "interface":
      return (
        `${head}export interface ${unit.name} {\n` +
        `  // TODO: define methods\n` +
        `}\n`
      );

    case "adapter": {
      const impl = (unit.implements ?? []).join(", ");
      const clause = impl ? ` implements ${impl}` : "";
      return (
        `${head}export class ${unit.name}${clause} {\n` +
        `  // TODO: implement\n` +
        `}\n`
      );
    }

    case "buffer":
      return (
        `${head}export function ${unit.name}(\n` +
        `  next: () => Promise<void>,\n` +
        `): Promise<void> {\n` +
        `  // TODO: implement\n` +
        `  return next();\n` +
        `}\n`
      );

    default:
      return `// TODO: implement ${unit.name} (${unit.role})\n`;
  }
}

function generatePublicSurface(
  compound: LoadedCompound,
  workspace: Workspace,
): string {
  if (!compound.manifest.exports) return "";

  const lines: string[] = [];

  for (const [roleKey, names] of Object.entries(compound.manifest.exports)) {
    const role = roleKey.replace(/s$/, "");

    for (const name of names) {
      const unit = (compound.manifest.units ?? []).find(
        (u) => u.name === name,
      );
      if (!unit) continue;

      let rel = unit.file.replace(/\.ts$/, "").replace(/\\/g, "/");
      if (!rel.startsWith(".")) rel = "./" + rel;

      const kw = role === "interface" ? "export type" : "export";
      lines.push(`${kw} { ${name} } from "${rel}";`);
    }
  }

  return lines.join("\n") + "\n";
}

function generateAssayStub(
  assay: AssayDeclaration,
  compound: LoadedCompound,
): string {
  const assayAbs = path.resolve(compound.dir, assay.file);
  const assayDir = path.dirname(assayAbs);

  const imports: string[] = [];
  for (const subject of assay.subjects ?? []) {
    const unit = (compound.manifest.units ?? []).find(
      (u) => u.name === subject,
    );
    if (!unit) continue;

    const unitAbs = path.resolve(compound.dir, unit.file);
    const rel = relImport(assayDir, unitAbs);
    imports.push(`import { ${subject} } from "${rel}";`);
  }

  const head = imports.length > 0 ? imports.join("\n") + "\n\n" : "";
  const label = (assay.subjects ?? []).join(", ") || assay.name;

  return (
    `${head}describe("${label}", () => {\n` +
    `  it.todo("should work");\n` +
    `});\n`
  );
}

// ---------------------------------------------------------------------------
// File I/O
// ---------------------------------------------------------------------------

function writeFile(absPath: string, content: string, dryRun: boolean): void {
  if (dryRun) return;
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, content, "utf-8");
}
